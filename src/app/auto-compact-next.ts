// What auto-compact does next for a thread, for the band: why it has not
// compacted yet, or when it will.

import type { ThreadState } from "../shared/contract";

export type AutoCompactNext =
  | { kind: "unsupported" }
  | { kind: "planned"; at: number }
  | { kind: "cooldown"; until: number }
  /** At or past the threshold: checks again when this turn ends. */
  | { kind: "afterTurn" }
  /** At or past the threshold while idle: the next turn's end checks it again. */
  | { kind: "nextTurn" };

/** Null while auto-compact is off for the thread, and while its context is not measured or below the threshold. */
export function autoCompactNext(state: ThreadState, enabled: boolean, now: number): AutoCompactNext | null {
  if (!enabled) return null;
  if (!state.compactSupported && !state.summaryClear) return { kind: "unsupported" };
  const plannedAt = state.autoCompact.plannedAt;
  if (!state.active && plannedAt !== undefined && plannedAt > now) return { kind: "planned", at: plannedAt };
  if (state.cooldownUntil !== null && state.cooldownUntil > now) return { kind: "cooldown", until: state.cooldownUntil };
  if (state.context === null || state.context.percent < state.autoCompact.effectiveThresholdPercent) return null;
  return state.active ? { kind: "afterTurn" } : { kind: "nextTurn" };
}
