// Puts the multiplier of a host's Claude plan (Max 5× or 20×) into the host's
// `usageLimits` answer, where bb leaves it null. It comes from the host entry
// (`src/host/claude-plan.ts`), is read next to the limits at most once an hour
// per host and kept in memory. A failed read never fails the poll.

import type { ClaudePlanAnswer } from "../shared/claude-plan";
import { cleanMessage, isRecord } from "../shared/messages";
import { planMultiplier } from "../shared/plan";
import { withTimeout } from "./poller";
import { newsByKey } from "./warn-once";

const CLAUDE_PROVIDER_ID = "claude-code";
/** A host's plan is read again after this long. */
export const PLAN_TTL_MS = 60 * 60_000;
/** The host-entry call's budget; the limits poll waits no longer for it. */
export const PLAN_TIMEOUT_MS = 12_000;

type Plan = Extract<ClaudePlanAnswer, { status: "ok" }>;

interface Deps {
  read: (hostId: string) => Promise<ClaudePlanAnswer>;
  now?: () => number;
  timeoutMs?: number;
  log?: { warn(message: string): void };
}

export class ClaudePlans {
  private readonly entries = new Map<string, { plan: Plan | null; readAt: number }>();
  private readonly isNews = newsByKey();
  private readonly now: () => number;

  constructor(private readonly deps: Deps) {
    this.now = deps.now ?? Date.now;
  }

  /** The limits answer with the multiplier added; as it is when bb sent one or the plan is another. `hostId` undefined asks no host. */
  async complete(limits: Promise<unknown>, hostId: string | undefined): Promise<unknown> {
    const [answer, plan] = await Promise.all([limits, hostId === undefined ? null : this.plan(hostId)]);
    if (plan === null || !isRecord(answer)) return answer;
    const claude = answer[CLAUDE_PROVIDER_ID];
    if (!isRecord(claude) || planMultiplier(claude.plan) !== null) return answer;
    if (typeof claude.planLabel !== "string" || claude.planLabel.toLowerCase() !== plan.plan) return answer;
    const known = isRecord(claude.plan) ? claude.plan : {};
    return { ...answer, [CLAUDE_PROVIDER_ID]: { ...claude, plan: { ...known, multiplier: plan.multiplier } } };
  }

  private async plan(hostId: string): Promise<Plan | null> {
    const held = this.entries.get(hostId);
    if (held !== undefined && this.now() - held.readAt < PLAN_TTL_MS) return held.plan;
    let answer: ClaudePlanAnswer;
    try {
      answer = await withTimeout(this.deps.read(hostId), this.deps.timeoutMs ?? PLAN_TIMEOUT_MS);
    } catch (error) {
      answer = { status: "error", message: cleanMessage(error) };
    }
    const failure = answer.status === "error" ? answer.message : null;
    if (this.isNews(hostId, failure)) this.deps.log?.warn(`claude plan on host ${hostId}: ${failure}`);
    const plan = answer.status === "ok" ? answer : answer.status === "error" ? (held?.plan ?? null) : null;
    this.entries.set(hostId, { plan, readAt: this.now() });
    return plan;
  }
}
