import { describe, expect, it } from "vitest";
import { cachedPercent, dayBounds, HEAT_WEEKS, periodSums, plansByProvider, tokensModel } from "../src/app/tokens-model";
import type { TokenDays } from "../src/shared/contract";
import { host, provider, snapshot } from "./app-fixtures";

// Wednesday 16 Dec 2026, 15:00 local.
const NOW = new Date(2026, 11, 16, 15).getTime();

function data(over: Partial<TokenDays> = {}, n = dayBounds(NOW).length - 1): TokenDays {
  const days = (fill: (i: number) => [number, number, number]) => Array.from({ length: n }, (_, i) => fill(i));
  return {
    providers: [
      { providerId: "claude-code", days: days((i) => (i === n - 1 ? [10, 100, 5] : i === n - 10 ? [20, 400, 8] : [0, 0, 0])), before: { work: 1, all: 50, out: 2 } },
      { providerId: "codex", days: days((i) => (i === n - 1 ? [30, 60, 3] : [0, 0, 0])), before: { work: 0, all: 0, out: 0 } },
    ],
    outSince: 0,
    since: new Date(2026, 9, 1).getTime(),
    backfillDone: true,
    ...over,
  };
}

describe("dayBounds", () => {
  it("starts on a Monday 25 weeks back and ends at tomorrow's midnight", () => {
    const bounds = dayBounds(NOW);
    const first = new Date(bounds[0]!);
    expect(first.getDay()).toBe(1);
    expect(first.getHours()).toBe(0);
    expect(bounds.at(-1)).toBe(new Date(2026, 11, 17).getTime());
    // 25 whole weeks plus Monday to Wednesday.
    expect(bounds.length - 1).toBe(7 * (HEAT_WEEKS - 1) + 3);
    for (let i = 1; i < bounds.length; i++) expect(new Date(bounds[i]!).getHours()).toBe(0);
  });
});

describe("periods", () => {
  it("sums the last days of each period, and everything for all", () => {
    const p = data().providers[0]!;
    expect(periodSums(p, "today")).toEqual({ work: 10, all: 100, out: 5 });
    expect(periodSums(p, "d7")).toEqual({ work: 10, all: 100, out: 5 });
    expect(periodSums(p, "d30")).toEqual({ work: 30, all: 500, out: 13 });
    expect(periodSums(p, "all")).toEqual({ work: 31, all: 550, out: 15 });
  });

  it("cache share is the part that is not work", () => {
    expect(cachedPercent({ work: 4, all: 100, out: 0 })).toBe(96);
    expect(cachedPercent({ work: 0, all: 0, out: 0 })).toBeNull();
  });
});

describe("tokensModel", () => {
  const bounds = dayBounds(NOW);

  it("totals, rows by tokens with plans, hidden providers left out", () => {
    const plans = plansByProvider(
      snapshot([], { hosts: [host("server", [provider("claude-code", [], { planLabel: "Max" })]), host("mac", [provider("claude-code", [], { planLabel: "Pro" })])] }),
    );
    const m = tokensModel(data(), bounds, "d30", plans);
    expect(m.total).toEqual({ work: 60, all: 560, out: 16 });
    expect(m.rows.map((r) => [r.providerId, r.sums.all, r.plans])).toEqual([
      ["claude-code", 500, ["Max", "Pro"]],
      ["codex", 60, []],
    ]);
    expect(tokensModel(data(), bounds, "d30", plans, ["codex"]).rows.map((r) => r.providerId)).toEqual(["claude-code"]);
  });

  it("in and out only when output was counted from the period's start on", () => {
    const outSince = bounds.at(-8)!;
    expect(tokensModel(data({ outSince }), bounds, "d7", undefined).inOutKnown).toBe(true);
    expect(tokensModel(data({ outSince }), bounds, "d30", undefined).inOutKnown).toBe(false);
    expect(tokensModel(data({ outSince: 0 }), bounds, "all", undefined).inOutKnown).toBe(true);
    expect(tokensModel(data({ outSince: null }), bounds, "today", undefined).inOutKnown).toBe(false);
  });

  it("heat cells: the leader, its share, levels by the square root, days before the data marked", () => {
    const m = tokensModel(data(), bounds, "d30");
    const today = m.cells.at(-1)!;
    expect(today).toMatchObject({ all: 160, top: "claude-code", level: 3 });
    expect(today.topShare).toBeCloseTo(100 / 160);
    expect(m.cells.at(-10)).toMatchObject({ all: 400, level: 4 });
    expect(m.cells[0]).toMatchObject({ all: 0, level: 0, noData: true });
    expect(m.cells.at(-2)).toMatchObject({ all: 0, level: 0, noData: false });
    expect(m.legend).toEqual(["claude-code"]);
  });
});
