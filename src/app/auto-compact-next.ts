// What auto-compact does next for a thread, for the band: why it has not
// compacted yet, or when it will.

import type { ThreadState } from "../shared/contract";

export type AutoCompactNext =
  | { kind: "unsupported" }
  | { kind: "planned"; at: number }
  | { kind: "cooldown"; until: number }
  /** Not measured yet. */
  | { kind: "unknown" }
  | { kind: "below"; percent: number }
  /** At or past the threshold: checks again when this turn ends. */
  | { kind: "afterTurn" }
  /** At or past the threshold while idle: the next turn's end checks it again. */
  | { kind: "nextTurn" };

/** Null while auto-compact is off for the thread. */
export function autoCompactNext(state: ThreadState, enabled: boolean, now: number): AutoCompactNext | null {
  if (!enabled) return null;
  if (!state.compactSupported && !state.summaryClear) return { kind: "unsupported" };
  const plannedAt = state.autoCompact.plannedAt;
  if (!state.active && plannedAt !== undefined && plannedAt > now) return { kind: "planned", at: plannedAt };
  if (state.cooldownUntil !== null && state.cooldownUntil > now) return { kind: "cooldown", until: state.cooldownUntil };
  if (state.context === null) return { kind: "unknown" };
  if (state.context.percent < state.autoCompact.effectiveThresholdPercent) return { kind: "below", percent: state.context.percent };
  return state.active ? { kind: "afterTurn" } : { kind: "nextTurn" };
}
