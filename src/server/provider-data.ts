// The answer of `system.usageLimits` is parsed field by field: account
// identifiers (`accountEmail`, `accountKey`) are never copied, and error
// texts have e-mail addresses masked before they are stored. `accountKey` is
// compared in memory to find hosts that share an account; only the host ids
// of such a group are stored.

import { z } from "zod";
import { EARLY_RESET_MARGIN_MS, forecastWindow, isNewWindow, type ClosedWindow } from "../shared/forecast";
import { nextPace, rawPaceState } from "../shared/pace";
import { planMultiplier } from "../shared/plan";
import { windowDurationMs, windowKey } from "../shared/windows";
import { PROVIDER_STATUSES, type LimitWindow, type ProviderStatus } from "../shared/contract";
import { cleanMessage } from "../shared/messages";
import type { HostScope, Storage, StoredLatest, StoredProvider, StoredWindow } from "./storage";

const windowInput = z.object({
  label: z.string(),
  usedPercent: z.number().finite(),
  resetsAt: z.string().nullish(),
  cost: z.object({ limitUsdCents: z.number(), usedUsdCents: z.number() }).nullish(),
  kind: z.unknown().optional(),
  model: z.unknown().optional(),
});

const providerInput = z.object({
  status: z.enum(PROVIDER_STATUSES),
  planLabel: z.string().nullish(),
  /** Undocumented `{id, multiplier}`; only the multiplier is read (`planMultiplier`). */
  plan: z.unknown().optional(),
  message: z.string().nullish(),
  /**
   * Set by the pool and by other plugins' sources (`withObservedAt`): when the
   * usage was taken, null when they do not tell. bb's own answer has none: it
   * is asked to read the provider now.
   */
  observedAt: z.number().finite().nullish().catch(null),
  windows: z.array(windowInput).optional(),
});

function parseResetsAt(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Each provider's `accountKey`, read from the raw answer for grouping only.
 * The result stays in the poller's memory (`rememberAccounts`).
 */
export function accountKeys(answer: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof answer !== "object" || answer === null) return out;
  for (const [providerId, raw] of Object.entries(answer)) {
    const key = (raw as { accountKey?: unknown } | null)?.accountKey;
    if (typeof key === "string" && key !== "") out.set(providerId, key);
  }
  return out;
}

export interface Fetched {
  latest: StoredLatest;
  error: string | null;
  answered: boolean;
  /** False when plugin storage failed and nothing is to be written. */
  writable: boolean;
  accounts: Map<string, string>;
}

/**
 * Turns one `usageLimits`-shaped answer (`{[providerId]: {status, windows, …}}`)
 * into a stored record: forecasts and pace from the previous record, and the
 * windows that closed appended to `scope`'s history. Copies no account field.
 * Throws on an answer that is not an object.
 */
export async function applyAnswer(
  storage: Pick<Storage, "closedWindows" | "appendClosedWindow">,
  previous: StoredLatest,
  answer: unknown,
  now: number,
  scope: HostScope,
): Promise<StoredLatest> {
  if (typeof answer !== "object" || answer === null || Array.isArray(answer)) {
    throw new Error("usageLimits returned an unexpected answer");
  }
  const providers: StoredProvider[] = [];
  for (const [providerId, raw] of Object.entries(answer)) {
    const before = previous.providers.find((p) => p.providerId === providerId);
    const parsed = providerInput.safeParse(raw);
    if (!parsed.success) {
      providers.push(notOk(providerId, before, "error", "Unexpected answer for this provider", null, now));
    } else if (parsed.data.status !== "ok") {
      const { status, message, planLabel, plan } = parsed.data;
      providers.push(notOk(providerId, before, status, message ?? null, planLabel ?? null, now, planMultiplier(plan)));
    } else {
      providers.push(await ok(storage, providerId, before, parsed.data, now, scope));
    }
  }
  return { polledAt: now, pollError: null, providers };
}

function notOk(
  providerId: string,
  before: StoredProvider | undefined,
  status: Exclude<ProviderStatus, "ok">,
  message: string | null,
  planLabel: string | null,
  now: number,
  multiplier: number | null = null,
): StoredProvider {
  return {
    providerId,
    status,
    message: status === "error" ? cleanMessage(message ?? "Unknown error") : null,
    planLabel: planLabel ?? before?.planLabel ?? null,
    // Records stored before the multiplier have no such key.
    planMultiplier: multiplier ?? before?.planMultiplier ?? null,
    checkedAt: now,
    measuredAt: before?.measuredAt ?? null,
    observedAt: before?.observedAt ?? null,
    windows: before?.windows ?? [],
    open: before?.open ?? {},
    // A failed read says nothing about the account: keep its link (see groupAccounts).
    ...(status === "error" && before?.sharedWith ? { sharedWith: before.sharedWith } : {}),
  };
}

async function ok(
  storage: Pick<Storage, "closedWindows" | "appendClosedWindow">,
  providerId: string,
  before: StoredProvider | undefined,
  data: z.infer<typeof providerInput>,
  now: number,
  scope: HostScope,
): Promise<StoredProvider> {
  const windows: LimitWindow[] = [];
  const open: Record<string, StoredWindow> = {};
  // A label seen twice in one answer keeps its first window.
  const seen = new Set<string>();

  for (const w of data.windows ?? []) {
    if (seen.has(w.label)) continue;
    seen.add(w.label);
    const resetsAt = parseResetsAt(w.resetsAt);
    const durationMs = windowDurationMs(w.label, w.kind);
    const key = windowKey(providerId, w.label);
    const prevWindow = before?.windows.find((x) => x.label === w.label);
    const prevOpen = before?.open[w.label];

    let closedWindows: ClosedWindow[] | null = null;
    const reset = prevWindow && prevOpen && isNewWindow(prevWindow.resetsAt, resetsAt);
    if (reset) {
      // A window that ended before its reset time (a redeemed reset credit)
      // is not a full window: its peak would drag the learned pace down.
      const early = prevWindow.resetsAt !== null && prevWindow.resetsAt > now + EARLY_RESET_MARGIN_MS;
      if (prevWindow.resetsAt !== null && !early) {
        closedWindows = await storage.appendClosedWindow(key, {
          startedAt: durationMs !== null ? prevWindow.resetsAt - durationMs : prevOpen.firstSeenAt,
          resetAt: prevWindow.resetsAt,
          peakUsedPercent: prevOpen.peakUsedPercent,
        }, scope);
      }
      open[w.label] = { peakUsedPercent: w.usedPercent, firstSeenAt: now };
    } else {
      open[w.label] = {
        peakUsedPercent: Math.max(prevOpen?.peakUsedPercent ?? w.usedPercent, w.usedPercent),
        firstSeenAt: prevOpen?.firstSeenAt ?? now,
      };
    }

    closedWindows ??= await storage.closedWindows(key, scope);
    const forecast = forecastWindow({ usedPercent: w.usedPercent, resetsAt, durationMs, now, closedWindows });
    // A new window starts without a held state.
    const pace = nextPace(reset ? null : prevOpen?.pace, rawPaceState({ usedPercent: w.usedPercent, durationMs, forecast }, now), now);
    if (pace !== null) open[w.label]!.pace = pace;
    windows.push({
      label: w.label,
      usedPercent: w.usedPercent,
      resetsAt,
      model: typeof w.model === "string" ? w.model : null,
      cost: w.cost ? { usedUsdCents: w.cost.usedUsdCents, limitUsdCents: w.cost.limitUsdCents } : null,
      durationMs,
      forecast,
      pace: pace?.state ?? null,
    });
  }

  return {
    providerId,
    status: "ok",
    message: null,
    planLabel: data.planLabel ?? null,
    planMultiplier: planMultiplier(data.plan),
    checkedAt: now,
    measuredAt: now,
    // A clock ahead of ours counts as now.
    observedAt: data.observedAt === undefined ? now : data.observedAt === null ? null : Math.min(data.observedAt, now),
    windows,
    open,
    // The poller's groupAccounts drops or updates it.
    ...(before?.sharedWith ? { sharedWith: before.sharedWith } : {}),
  };
}

/** Per host id, the `accountKey` of each provider as the host last answered. Kept in memory only. */
export type KnownAccounts = Map<string, ReadonlyMap<string, string>>;

/**
 * Takes the answering hosts' accounts into `known`. A provider answering
 * `error` keeps its earlier key: the read failed, the account did not change.
 */
export function rememberAccounts(known: KnownAccounts, fetched: ReadonlyMap<string, Fetched>): void {
  for (const [hostId, f] of fetched) {
    if (!f.answered) continue;
    const next = new Map(f.accounts);
    for (const { providerId, status } of f.latest.providers) {
      const before = known.get(hostId)?.get(providerId);
      if (status === "error" && before !== undefined && !next.has(providerId)) next.set(providerId, before);
    }
    known.set(hostId, next);
  }
}

/**
 * Sets `sharedWith` in the hosts' records: the other hosts whose last known
 * `accountKey` for that provider is the same, polled now or before, so a poll
 * of one host keeps the link (UF-39). Returns the hosts whose links changed. A
 * provider without a key is never grouped, except that a stored link stays
 * while nothing tells the account: either host has not answered since the
 * plugin started, or the read failed with no key known.
 */
export function groupAccounts(records: ReadonlyMap<string, StoredLatest>, known: KnownAccounts): Set<string> {
  const changed = new Set<string>();
  for (const [hostId, { providers }] of records) {
    const accounts = known.get(hostId);
    if (accounts === undefined) continue;
    for (const provider of providers) {
      const account = accounts.get(provider.providerId);
      if (account === undefined && provider.status === "error") continue;
      const before = provider.sharedWith ?? [];
      const same = (id: string) => (known.has(id) ? known.get(id)!.get(provider.providerId) === account : before.includes(id));
      const others = account === undefined ? [] : [...records.keys()].filter((id) => id !== hostId && same(id)).sort();
      if (others.join("\n") !== before.join("\n")) changed.add(hostId);
      if (others.length > 0) provider.sharedWith = others;
      else delete provider.sharedWith;
    }
  }
  return changed;
}
