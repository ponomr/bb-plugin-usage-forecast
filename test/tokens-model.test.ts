import { describe, expect, it } from "vitest";
import {
  cachedPercent,
  dayBounds,
  HEAT_WEEKS,
  heatMonths,
  heatShown,
  payback,
  perPercent,
  periodFrom,
  periodSums,
  plansByProvider,
  subscriptionPrices,
  tokensModel,
  currentWindows,
} from "../src/app/tokens-model";
import type { TokenDays } from "../src/shared/contract";
import { DAY_MS, HOUR_MS } from "../src/shared/windows";
import { host, provider, snapshot, win } from "./app-fixtures";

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
    ...(over.costs === undefined ? {} : { costCoverage: [], costReliableFrom: 0 }),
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

  it("a day's output and cost only when the whole day was counted, hidden providers left out", () => {
    const n = bounds.length - 1;
    const sums = (today: number) => Array.from({ length: n }, (_, i) => (i === n - 1 ? today : i === n - 2 ? 1 : 0));
    const costs = [{ providerId: "claude-code", sums: sums(3), before: 0 }, { providerId: "codex", sums: sums(2), before: 0 }];
    const last = (over: Partial<TokenDays>, hidden: string[] = []) => tokensModel(data(over), bounds, "d30", undefined, hidden).cells.at(-1)!;
    const outs = data().providers.map((p) => p.days.at(-1)![2]);
    expect(last({ outSince: 0, costs, costSince: 0 })).toMatchObject({ out: outs[0]! + outs[1]!, usd: 5 });
    expect(last({ outSince: 0, costs, costSince: 0 }, ["codex"])).toMatchObject({ out: outs[0], usd: 3 });
    // Counting began during the day: a part of it would read as the whole.
    expect(last({ outSince: bounds.at(-2)! + 1, costs, costSince: bounds.at(-2)! + 1 })).toMatchObject({ out: null, usd: null });
    expect(last({ outSince: null, costSince: null })).toMatchObject({ out: null, usd: null });
    // Prices are on, but the day's models have none.
    expect(last({ costs: [], costSince: 0 }).usd).toBeNull();
  });
});

describe("the heatmap's columns", () => {
  const bounds = dayBounds(NOW);
  const cells = (since: number | null) => tokensModel(data({ since, providers: [] }), bounds, "d30").cells;
  const from = (since: number | null, fit: number) => {
    const shown = heatShown(cells(since), fit);
    return [new Date(shown[0]!.start).toDateString(), Math.ceil(shown.length / 7)];
  };

  it("start with the Monday of the first week with data", () => {
    // Sunday 25 Oct.
    expect(from(new Date(2026, 9, 25, 9).getTime(), 52)).toEqual(["Mon Oct 19 2026", 9]);
    expect(from(new Date(2026, 9, 26).getTime(), 52)).toEqual(["Mon Oct 26 2026", 8]);
    expect(from(new Date(2020, 0, 1).getTime(), 52)[1]).toBe(HEAT_WEEKS);
  });

  it("are the last weeks where fewer fit, and never less than four", () => {
    expect(from(new Date(2026, 9, 25).getTime(), 5)).toEqual(["Mon Nov 16 2026", 5]);
    expect(from(NOW, 52)).toEqual(["Mon Nov 23 2026", 4]);
    expect(from(null, 52)[1]).toBe(4);
    expect(from(NOW, -2)[1]).toBe(4);
  });

  it("carry each month's name over the week with its 1st, without a first one that has no room", () => {
    const months = (since: number) => heatMonths(heatShown(cells(since), 52)).map((m) => [m.week, new Date(m.day).getMonth() + 1]);
    // The week of 19 Oct is October's only one: the next holds Sunday 1 Nov.
    expect(months(new Date(2026, 9, 25).getTime())).toEqual([[1, 11], [6, 12]]);
    expect(months(new Date(2026, 9, 12).getTime())).toEqual([[0, 10], [2, 11], [7, 12]]);
    expect(months(NOW)).toEqual([[1, 12]]);
  });
});

describe("weekly limit: tokens per percent", () => {
  const WEEK = 7 * DAY_MS;
  const resetsAt = NOW + 2 * DAY_MS;
  const weekly = (used: number, over = {}) => win("Weekly limit", used, { durationMs: WEEK, resetsAt, ...over });
  const session = win("Current session", 50, { resetsAt: NOW + HOUR_MS });
  const fable = win("Fable", 80, { durationMs: WEEK, resetsAt, model: "fable" });

  it("takes each provider's weekly window without a model; a second account, a failed answer or a hidden provider gives none", () => {
    const snap = snapshot([], {
      hosts: [
        host("server", [provider("claude-code", [session, fable, weekly(40)]), provider("codex", [weekly(20)])]),
        // The laptop's Codex is another account: Codex is left out. Its Claude Code shares the server's account.
        host("mac", [provider("codex", [weekly(70)]), provider("claude-code", [weekly(40)], { sharedWith: ["server"] })]),
      ],
    });
    expect(currentWindows(snap, [], NOW, WEEK)).toEqual([{ providerId: "claude-code", start: resetsAt - WEEK, usedPercent: 40 }]);
    expect(currentWindows(snap, ["claude-code"], NOW, WEEK)).toEqual([]);
    // The laptop's Codex not answering ok leaves the server's.
    const failed = snapshot([], {
      hosts: [host("server", [provider("codex", [weekly(20)])]), host("mac", [provider("codex", [], { status: "error" })])],
    });
    expect(currentWindows(failed, [], NOW, WEEK)).toEqual([{ providerId: "codex", start: resetsAt - WEEK, usedPercent: 20 }]);
    // A window already past its reset is stale.
    expect(currentWindows(snapshot([provider("codex", [weekly(20, { resetsAt: NOW - 1 })])]), [], NOW, WEEK)).toEqual([]);
    expect(currentWindows(undefined, [], NOW, WEEK)).toEqual([]);
  });

  it("divides the window's tokens by its used share; skips a window older than the counts, under 3 % or without tokens", () => {
    const start = NOW - 5 * DAY_MS;
    const windows = [
      { providerId: "claude-code", start, usedPercent: 40 },
      { providerId: "codex", start, usedPercent: 2 },
      { providerId: "omp", start, usedPercent: 10 },
      { providerId: "grok", start: NOW - 9 * DAY_MS, usedPercent: 50 },
    ];
    const marks = {
      providers: [
        { providerId: "claude-code", sums: [1_000_000_000, 0, 0, 0], work: [60_000_000, 0, 0, 0], usd: [200, null, null, null] },
        { providerId: "codex", sums: [0, 5_000, 0, 0], work: [0, 3_000, 0, 0], usd: [null, 1, null, null] },
      ],
      since: NOW - 8 * DAY_MS,
      backfillDone: true,
    };
    expect(perPercent(windows, marks)).toEqual([
      { providerId: "claude-code", tokens: 1_000_000_000, work: 60_000_000, usedPercent: 40, leftPercent: 60, workPerPercent: 1_500_000, usdPerPercent: 5, rough: false, start },
    ]);
    // Not priced in full: no dollars. Under 10 % used: rough.
    const early = perPercent([{ providerId: "codex", start, usedPercent: 6 }], { ...marks, providers: [{ providerId: "codex", sums: [5_000], work: [3_000], usd: [null] }] });
    expect(early).toEqual([expect.objectContaining({ workPerPercent: 500, usdPerPercent: null, rough: true })]);
    expect(perPercent(windows, { ...marks, backfillDone: false })).toEqual([]);
    expect(perPercent(windows, undefined)).toEqual([]);
  });
});

describe("periodFrom", () => {
  it("a period starts at its first local midnight; all has no start", () => {
    const bounds = dayBounds(NOW);
    expect(periodFrom(bounds, "all")).toBeNull();
    expect(periodFrom(bounds, "today")).toBe(new Date(2026, 11, 16).getTime());
    expect(periodFrom(bounds, "d7")).toBe(new Date(2026, 11, 10).getTime());
  });
});

describe("payback", () => {
  const bounds = dayBounds(NOW);
  const n = bounds.length - 1;
  const costs = [
    { providerId: "claude-code", sums: Array.from({ length: n }, (_, i) => (i === n - 1 ? 30 : i === n - 3 ? 40 : 0)), before: 500 },
    { providerId: "codex", sums: Array.from({ length: n }, (_, i) => (i === n - 1 ? 1 : 0)), before: 0 },
  ];
  const prices = { "claude-code": 200, codex: 20 };
  const MONTH = (365.25 / 12) * DAY_MS;

  it("compares the period's cost with the subscription prorated from the first counted token", () => {
    const since = NOW - 3 * DAY_MS;
    const rows = payback(data({ costs, costSince: since, since }), bounds, "d7", prices, NOW);
    expect(rows.map((r) => r.providerId)).toEqual(["claude-code", "codex"]);
    const claude = rows[0]!;
    expect(claude.usd).toBe(70);
    expect(claude.planUsd).toBeCloseTo((200 * 3 * DAY_MS) / MONTH, 6);
    expect(claude.ratio).toBeCloseTo(70 / claude.planUsd, 6);
    // «All» adds what came before the bounds.
    expect(payback(data({ costs, costSince: since, since }), bounds, "all", prices, NOW)[0]!.usd).toBe(570);
  });

  it("starts at the period's start once counting began earlier", () => {
    const rows = payback(data({ costs, costSince: NOW - 40 * DAY_MS, since: NOW - 40 * DAY_MS }), bounds, "today", prices, NOW);
    expect(rows[0]!.planUsd).toBeCloseTo((200 * (NOW - bounds[n - 1]!)) / MONTH, 6);
  });

  it("leaves out providers without a price, hidden ones, and spans under an hour", () => {
    const d = data({ costs, costSince: NOW - 2 * DAY_MS, since: NOW - 2 * DAY_MS });
    expect(payback(d, bounds, "d7", { codex: 20 }, NOW).map((r) => r.providerId)).toEqual(["codex"]);
    expect(payback(d, bounds, "d7", prices, NOW, ["codex"]).map((r) => r.providerId)).toEqual(["claude-code"]);
    expect(payback(data({ costs, costSince: NOW - 30 * 60_000, since: NOW - 30 * 60_000 }), bounds, "d7", prices, NOW)).toEqual([]);
    expect(payback(data({ costs, costSince: null, since: null }), bounds, "d7", prices, NOW)).toEqual([]);
    expect(payback(data(), bounds, "d7", prices, NOW)).toEqual([]);
  });
});

describe("subscriptionPrices", () => {
  it("fills providers the setting does not name with their plan's price, once per account", () => {
    const shared = snapshot([], {
      hosts: [
        host("server", [provider("claude-code", [], { planLabel: "Max", sharedWith: ["mac"] }), provider("codex", [], { planLabel: "Plus" })]),
        host("mac", [provider("claude-code", [], { planLabel: "Max", sharedWith: ["server"] }), provider("codex", [], { planLabel: "Plus" })]),
      ],
    });
    // Codex is two accounts here (no sharedWith): two Plus subscriptions.
    expect(subscriptionPrices({}, shared)).toEqual({ prices: { "claude-code": 100, codex: 40 }, plans: { "claude-code": "Max", codex: "Plus" } });
    expect(subscriptionPrices({ codex: 25 }, shared)).toEqual({ prices: { codex: 25, "claude-code": 100 }, plans: { "claude-code": "Max" } });
  });

  it("prices Claude Max by its multiplier, from whichever host of the account tells it (UF-44)", () => {
    const max = (hostId: string, planMultiplier: number | null, sharedWith: string[]) =>
      host(hostId, [provider("claude-code", [], { planLabel: "Max", planMultiplier, sharedWith })]);
    expect(subscriptionPrices({}, snapshot([], { hosts: [max("server", null, ["mac"]), max("mac", 20, ["server"])] }))).toEqual({
      prices: { "claude-code": 200 },
      plans: { "claude-code": "Max 20×" },
    });
    expect(subscriptionPrices({}, snapshot([], { hosts: [max("server", 5, [])] })).prices).toEqual({ "claude-code": 100 });
  });

  it("leaves out a host where the provider is not installed or signed out (UF-44)", () => {
    const plus = host("server", [provider("codex", [], { planLabel: "Plus" })]);
    for (const status of ["not_installed", "unauthenticated"] as const) {
      const s = snapshot([], { hosts: [plus, host("mac", [provider("codex", [], { status })])] });
      expect(subscriptionPrices({}, s)).toEqual({ prices: { codex: 20 }, plans: { codex: "Plus" } });
    }
  });

  it("does not count a shared account twice after one host signed out (UF-44)", () => {
    // The poller keeps the signed-out host's plan and drops its link.
    const max = host("server", [provider("claude-code", [], { planLabel: "Max" })]);
    const out = (status: "unauthenticated" | "expired") => host("mac", [provider("claude-code", [], { planLabel: "Max", status })]);
    for (const status of ["unauthenticated", "expired"] as const) {
      expect(subscriptionPrices({}, snapshot([], { hosts: [max, out(status)] })).prices).toEqual({ "claude-code": 100 });
      expect(subscriptionPrices({}, snapshot([], { hosts: [out(status), max] })).prices).toEqual({ "claude-code": 100 });
    }
    // Signed out everywhere: the last known plan still prices the period, once.
    expect(subscriptionPrices({}, snapshot([], { hosts: [out("expired"), out("expired")] })).prices).toEqual({ "claude-code": 100 });
  });

  it("gives a provider none when one of its accounts has no known price", () => {
    const mixed = snapshot([], { hosts: [host("server", [provider("codex", [], { planLabel: "Plus" })]), host("mac", [provider("codex", [], { planLabel: "Pro" })])] });
    expect(subscriptionPrices({}, mixed)).toEqual({ prices: {}, plans: {} });
  });
});
