// Codex rate-limit reset credits: the host-entry contract the server calls on
// each host, and the parsers for the local `codex app-server` answers.
//
// bb's own usage probe asks Codex with `excludeResetCreditDetails: true` and
// passes no credits on, so the plugin asks the host's `codex app-server`
// itself (JSON-RPC over stdio, the same client bb's Codex provider uses).
// Nothing here carries an account identifier: `accountId`, credit ids and
// descriptions are dropped by the parsers.

import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

/** The outcomes `account/rateLimitResetCredit/consume` documents; another string passes through. */
export const RESET_OUTCOMES = ["reset", "nothingToReset", "noCredit", "alreadyRedeemed"] as const;
export type ResetOutcome = (typeof RESET_OUTCOMES)[number];

const creditSchema = z.object({
  /** The credit's title from Codex, e.g. "Full reset (Weekly + 5 hr)". */
  title: z.string().nullable(),
  /** Epoch ms, or null when the credit does not expire. */
  expiresAt: z.number().nullable(),
});
/** @public One listed credit; kept as the named type of the host answer. */
export type ResetCredit = z.infer<typeof creditSchema>;

/** Why the host could not answer: no `codex` on PATH, a Codex without reset credits, or another failure. */
const failureSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("not_installed") }),
  z.object({ status: z.literal("unsupported") }),
  z.object({ status: z.literal("error"), message: z.string() }),
]);

export const resetCreditsOutputSchema = z.union([
  z.object({
    status: z.literal("ok"),
    /** Codex's `availableCount`. */
    available: z.number().int().min(0),
    /** The available credits, soonest expiry first. */
    credits: z.array(creditSchema),
  }),
  failureSchema,
]);
export type ResetCreditsAnswer = z.infer<typeof resetCreditsOutputSchema>;

export const resetConsumeOutputSchema = z.union([z.object({ status: z.literal("ok"), outcome: z.string() }), failureSchema]);
export type ResetConsumeAnswer = z.infer<typeof resetConsumeOutputSchema>;

/** The host entry's contract (`host.ts`); the server calls it per host through `bb.hosts.experimental_client`. */
export const codexHostContract = defineRpcContract({
  codexResetCredits: {
    experimental_description: "Read this host's Codex rate-limit reset credits through `codex app-server`.",
    // A read: safe to send twice when the first answer is late.
    experimental_retryable: true,
    input: z.object({}),
    output: resetCreditsOutputSchema,
  },
  codexResetConsume: {
    experimental_description: "Redeem one Codex rate-limit reset credit on this host.",
    input: z.object({ idempotencyKey: z.string().min(1).max(128) }),
    output: resetConsumeOutputSchema,
  },
});

// --- Codex app-server answers ------------------------------------------------

const unixSeconds = z.number().finite();

const rawCreditSchema = z.object({
  status: z.string(),
  grantedAt: unixSeconds.nullish(),
  expiresAt: unixSeconds.nullish(),
  title: z.string().nullish(),
});

/** `account/rateLimits/read`, only the part the plugin reads. */
const rateLimitsReadSchema = z.object({
  rateLimitResetCredits: z
    .object({
      availableCount: z.number().int().min(0),
      credits: z.array(rawCreditSchema).nullish(),
    })
    .nullish(),
});

/** A title longer than this is cut; Codex's are about 30 characters. */
const TITLE_MAX = 80;

/**
 * The credits from an `account/rateLimits/read` result, or `unsupported` when
 * Codex sent none (an older Codex or a backend without reset credits).
 */
export function parseResetCredits(result: unknown): ResetCreditsAnswer {
  const parsed = rateLimitsReadSchema.safeParse(result);
  if (!parsed.success) return { status: "error", message: "Codex answered in an unknown format." };
  const raw = parsed.data.rateLimitResetCredits;
  if (raw == null) return { status: "unsupported" };
  const credits = (raw.credits ?? [])
    .filter((c) => c.status === "available")
    .map((c) => ({
      title: c.title == null || c.title.trim() === "" ? null : c.title.trim().slice(0, TITLE_MAX),
      expiresAt: c.expiresAt == null ? null : c.expiresAt * 1000,
    }))
    .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
  return { status: "ok", available: raw.availableCount, credits };
}

const consumeSchema = z.object({ outcome: z.string().min(1).max(64) });

/** The outcome of an `account/rateLimitResetCredit/consume` result. */
export function parseResetConsume(result: unknown): ResetConsumeAnswer {
  const parsed = consumeSchema.safeParse(result);
  if (!parsed.success) return { status: "error", message: "Codex answered in an unknown format." };
  return { status: "ok", outcome: parsed.data.outcome };
}

/** @public True for an outcome the Codex docs list; unknown strings pass through elsewhere. */
export function isKnownOutcome(outcome: string): outcome is ResetOutcome {
  return (RESET_OUTCOMES as readonly string[]).includes(outcome);
}

/** Error text safe to log and show: one line, no e-mail addresses, at most 200 characters. */
export function safeMessage(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  const clean = line.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "<redacted>");
  return clean.length > 200 ? `${clean.slice(0, 199)}…` : clean || "Unknown error.";
}

// --- The server's view --------------------------------------------------------

/** A host's credits as the snapshot carries them on its `codex` provider. */
export const resetCreditsSummarySchema = z.object({
  available: z.number().int().min(0),
  /** The soonest expiry among the available credits, epoch ms, or null. */
  nextExpiresAt: z.number().nullable(),
  /** The title of the credit that expires first, or null. */
  title: z.string().nullable(),
  /** The available credits, soonest expiry first, at most CREDITS_LISTED. */
  credits: z.array(creditSchema),
  /** Epoch ms of the read. */
  checkedAt: z.number(),
});
export type ResetCreditsSummary = z.infer<typeof resetCreditsSummarySchema>;

/** The card lists at most this many credits. */
export const CREDITS_LISTED = 10;

export function summarize(answer: ResetCreditsAnswer & { status: "ok" }, checkedAt: number): ResetCreditsSummary {
  const first = answer.credits[0];
  return {
    available: answer.available,
    nextExpiresAt: first?.expiresAt ?? null,
    title: first?.title ?? null,
    credits: answer.credits.slice(0, CREDITS_LISTED),
    checkedAt,
  };
}
