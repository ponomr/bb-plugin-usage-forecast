// The host-entry contract for the multiplier of a host's Claude plan (Max 5×
// or 20×), which bb does not report: `usageLimits` sends `multiplier: null`
// (docs/host-facts.md). Only the plan's name and the number leave the host.

import { z } from "zod";

const claudePlanSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), plan: z.string(), multiplier: z.number() }),
  /** No Claude Code, one too old to tell, not signed in, or a plan without a multiplier. */
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("error"), message: z.string() }),
]);
export type ClaudePlanAnswer = z.infer<typeof claudePlanSchema>;

/** The method the server calls per host; `host.ts` joins it with the Codex ones. */
export const claudePlanMethods = {
  claudePlan: {
    experimental_description: "Read the multiplier of this host's Claude plan from `claude auth status`.",
    // A read: safe to send twice when the first answer is late.
    experimental_retryable: true,
    input: z.object({}),
    output: claudePlanSchema,
  },
} as const;
