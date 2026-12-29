// What the band says auto-compact does next.

import { describe, expect, it } from "vitest";
import { autoCompactNext } from "../src/app/auto-compact-next";
import { threadState } from "./app-fixtures";

const NOW = 1_800_000_000_000;
const on = (over: Parameters<typeof threadState>[0] = {}) => {
  const base = threadState(over);
  return { ...base, autoCompact: { ...base.autoCompact, effectiveThresholdPercent: 50, ...over.autoCompact } };
};

describe("autoCompactNext", () => {
  it("is null while off, and names an agent that cannot compact first", () => {
    expect(autoCompactNext(on(), false, NOW)).toBeNull();
    expect(autoCompactNext(on({ compactSupported: false, summaryClear: false, cooldownUntil: NOW + 1 }), true, NOW)).toEqual({ kind: "unsupported" });
    expect(autoCompactNext(on({ compactSupported: false, summaryClear: true }), true, NOW)?.kind).not.toBe("unsupported");
  });

  it("a plan before a cooldown, a cooldown before the fill; past plans and cooldowns are ignored", () => {
    const planned = on({ cooldownUntil: NOW + 5 });
    planned.autoCompact.plannedAt = NOW + 60_000;
    expect(autoCompactNext(planned, true, NOW)).toEqual({ kind: "planned", at: NOW + 60_000 });
    expect(autoCompactNext(on({ cooldownUntil: NOW + 5 }), true, NOW)).toEqual({ kind: "cooldown", until: NOW + 5 });
    expect(autoCompactNext({ ...planned, active: true }, true, NOW)?.kind).not.toBe("planned");
    const stale = on({ cooldownUntil: NOW - 1 });
    stale.autoCompact.plannedAt = NOW - 1;
    expect(autoCompactNext(stale, true, NOW)?.kind).toBe("nextTurn");
  });

  it("below the threshold gives the fill; at it, after this turn or the next", () => {
    expect(autoCompactNext(on({ context: null }), true, NOW)).toEqual({ kind: "unknown" });
    const base = on();
    expect(autoCompactNext({ ...base, autoCompact: { ...base.autoCompact, effectiveThresholdPercent: 70 } }, true, NOW)).toEqual({ kind: "below", percent: 60 });
    expect(autoCompactNext(on({ active: true }), true, NOW)).toEqual({ kind: "afterTurn" });
    expect(autoCompactNext(on({ active: false }), true, NOW)).toEqual({ kind: "nextTurn" });
  });

  it("ignores the previous plan once the next turn starts", () => {
    const state = on({ active: true });
    state.autoCompact.plannedAt = NOW + 60_000;
    expect(autoCompactNext(state, true, NOW)).toEqual({ kind: "afterTurn" });
  });
});
