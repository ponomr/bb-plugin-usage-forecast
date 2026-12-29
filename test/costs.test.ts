// Cost at API prices: LiteLLM entries, model keys, pricing a growth, the ledger and its sums.

import { describe, expect, it } from "vitest";
import { addCost, costByBounds, costOf, costSince, coverageByBounds, emptyCostState, fitCost, formatUsd, modelKeys, priceOfEntry, reconciled, threadCost, threadPeriodCost, withCounted, withGap, withUnpriced } from "../src/shared/costs";
import { TOKEN_RETENTION_MS } from "../src/shared/tokens";
import { DAY_MS, HOUR_MS } from "../src/shared/windows";

const DAY = Date.UTC(2026, 11, 19);
const NOW = DAY + 15 * HOUR_MS;
const price = { input: 4e-6, output: 2e-5, cacheRead: 2e-7 };

describe("prices", () => {
  it("reads a LiteLLM entry; cache reads fall back to the input price; no input or output price is null", () => {
    expect(priceOfEntry({ input_cost_per_token: 4e-6, output_cost_per_token: 2e-5, cache_read_input_token_cost: 2e-7 })).toEqual(price);
    expect(priceOfEntry({ input_cost_per_token: 1e-6, output_cost_per_token: 2e-6 })).toEqual({ input: 1e-6, output: 2e-6, cacheRead: 1e-6 });
    expect(priceOfEntry({ output_cost_per_token: 2e-6 })).toBeNull();
    expect(priceOfEntry("x")).toBeNull();
  });

  it("looks bb's model ids up without their route prefix", () => {
    expect(modelKeys("claude-opus-5-5")).toEqual(["claude-opus-5-5"]);
    expect(modelKeys("openai-codex:gpt-6.1-sol")).toEqual(["openai-codex:gpt-6.1-sol", "gpt-6.1-sol"]);
    expect(modelKeys("openrouter:openai/gpt-6.1-sol")).toEqual(["openrouter:openai/gpt-6.1-sol", "openai/gpt-6.1-sol", "gpt-6.1-sol"]);
  });

  it("prices input as work less output, cache reads as all less work, and output", () => {
    // 1M all: 100k work of which 10k output, 900k cache reads.
    expect(costOf({ work: 100_000, all: 1_000_000, out: 10_000 }, price)).toBeCloseTo(90_000 * 4e-6 + 900_000 * 2e-7 + 10_000 * 2e-5);
  });
});

describe("ledger", () => {
  it("costSince: a window's cost by the hour, null where the ledger holds only a part of it (#142)", () => {
    const state = { ...emptyCostState(), since: DAY, hours: { codex: [[DAY, 1], [DAY + 5 * HOUR_MS, 2]] as [number, number][] } };
    const from = DAY + HOUR_MS;
    expect(costSince(state, "codex", DAY)).toBe(3);
    expect(costSince(state, "codex", from)).toBe(2);
    expect(costSince(state, "codex", DAY - 1)).toBeNull();
    expect(costSince({ ...state, gaps: { codex: [from] } }, "codex", from)).toBeNull();
    expect(costSince({ ...state, gaps: { codex: [from - HOUR_MS], pi: [NOW] } }, "codex", from)).toBe(2);
    expect(costSince({ ...state, days: { codex: [[DAY, 4]] } }, "codex", from)).toBeNull();
    expect(costSince({ ...state, days: { codex: [[DAY - DAY_MS, 4]] } }, "codex", from)).toBe(2);
  });

  const live = { updatedAt: 0 };
  const sized = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

  it("fits the byte bound: folds old hours into days first, keeping the totals", () => {
    let state = emptyCostState();
    const hours = 30 * 24;
    for (let i = 0; i < hours; i++) state = addCost(state, { providerId: "codex", threadId: "a", at: NOW - i * HOUR_MS, usd: 0.1234567 }, { a: live }, NOW, 3_000);
    expect(sized(state)).toBeLessThanOrEqual(3_000);
    expect(state.days.codex?.length).toBeGreaterThan(0);
    expect(state.hours.codex!.filter(([hour]) => hour >= NOW - 2 * DAY_MS)).toHaveLength(49);
    const total = [...state.hours.codex!, ...(state.days.codex ?? [])].reduce((sum, [, usd]) => sum + usd, 0);
    expect(total).toBeCloseTo(hours * 0.1234567);
    expect(state.threads.a).toBeCloseTo(hours * 0.1234567);
  });

  it("then drops the least recently updated threads' costs, then the oldest days and moves since past them", () => {
    const threads: Record<string, { updatedAt: number }> = {};
    let state = emptyCostState();
    for (let i = 0; i < 200; i++) {
      const id = `thr_${String(i).padStart(10, "0")}`;
      threads[id] = { updatedAt: i };
      state = addCost(state, { providerId: "codex", threadId: id, at: NOW, usd: 1 }, threads, NOW, 3_000);
    }
    expect(sized(state)).toBeLessThanOrEqual(3_000);
    const kept = Object.keys(state.threads);
    expect(kept.length).toBeLessThan(200);
    expect(kept).toContain("thr_0000000199");
    expect(kept).not.toContain("thr_0000000000");
    expect(state.hours.codex).toEqual([[Math.floor(NOW / HOUR_MS) * HOUR_MS, 200]]);

    const days = Array.from({ length: 300 }, (_, i): [number, number] => [DAY - i * DAY_MS, 1]).reverse();
    const cut = addCost({ since: DAY - 400 * DAY_MS, hours: {}, days: { codex: days }, threads: {} }, { providerId: "codex", threadId: "x", at: NOW, usd: 1 }, { x: live }, NOW, 2_000);
    expect(sized(cut)).toBeLessThanOrEqual(2_000);
    expect(cut.threads).toEqual({});
    const first = cut.days.codex![0]![0];
    expect(cut.since).toBe(first);
    expect(cut.days.codex!.at(-1)).toEqual([DAY, 1]);
  });

  it("books by provider hour and thread, keeps only live threads, folds old hours into days and remembers since", () => {
    let state = addCost(emptyCostState(), { providerId: "codex", threadId: "a", at: DAY + 2 * HOUR_MS + 5, usd: 1 }, { a: live }, NOW);
    state = addCost(state, { providerId: "codex", threadId: "a", at: DAY + 2 * HOUR_MS + 50, usd: 0.5 }, { a: live }, NOW);
    state = addCost(state, { providerId: "claude-code", threadId: "b", at: DAY + 3 * HOUR_MS, usd: 2 }, { b: live }, NOW + 1);
    // The first booking is for growth 13 hours back: costs begin there, not with the booking.
    expect(state.since).toBe(DAY + 2 * HOUR_MS);
    expect(state.hours).toEqual({ codex: [[DAY + 2 * HOUR_MS, 1.5]], "claude-code": [[DAY + 3 * HOUR_MS, 2]] });
    expect(state.threads).toEqual({ b: 2 });
    const later = DAY + 2 * HOUR_MS + TOKEN_RETENTION_MS + HOUR_MS;
    const folded = addCost(state, { providerId: "codex", threadId: "c", at: later, usd: 1 }, { b: live, c: live }, later);
    expect(folded.days.codex).toEqual([[DAY, 1.5]]);
    expect(folded.hours.codex).toEqual([[Math.floor(later / HOUR_MS) * HOUR_MS, 1]]);
  });

  it("sums by bounds: hours by start, days by noon, earlier ones before, later ones dropped", () => {
    const state = { hours: { codex: [[DAY + HOUR_MS, 1], [DAY + DAY_MS + HOUR_MS, 2], [DAY + 3 * DAY_MS, 9]] as Array<[number, number]> }, days: { codex: [[DAY - 5 * DAY_MS, 4]] as Array<[number, number]> } };
    expect(costByBounds(state, [DAY, DAY + DAY_MS, DAY + 2 * DAY_MS])).toEqual([{ providerId: "codex", sums: [1, 2], before: 4 }]);
  });

  it("a thread's whole cost is partial when some of its tokens came before costs were counted", () => {
    const state = { since: 5 * DAY_MS, threads: { a: 3 } };
    const full = { sumAll: 30, days: [[5 * DAY_MS, 10], [6 * DAY_MS, 20]] as Array<[number, number]> };
    expect(threadCost(state, "a", full)).toEqual({ usd: 3, since: null });
    expect(threadCost(state, "a", { ...full, sumAll: 31 })).toEqual({ usd: 3, since: 5 * DAY_MS });
    expect(threadCost({ ...state, since: 5 * DAY_MS + 1 }, "a", full)!.since).toBe(5 * DAY_MS + 1);
    expect(threadCost(state, "b", full)).toBeUndefined();
    // Days that dropped out of the list do not make it partial: the first day says when it began (UF-40).
    expect(threadCost(state, "a", { ...full, sumAll: 99, firstDay: 5 * DAY_MS })).toEqual({ usd: 3, since: null });
    expect(threadCost(state, "a", { ...full, sumAll: 99, firstDay: 4 * DAY_MS })).toEqual({ usd: 3, since: 5 * DAY_MS });
  });

  it("a thread with growth that waits for a price has no cost: the sum would be too low", () => {
    const waiting = { model: "new", providerId: "codex", threadId: "a", at: 6 * DAY_MS, work: 1, all: 1, out: 0 };
    const full = { sumAll: 30, days: [[5 * DAY_MS, 30]] as Array<[number, number]> };
    expect(threadCost({ since: 5 * DAY_MS, threads: { a: 3, b: 1 }, unpriced: [waiting] }, "a", full)).toBeUndefined();
    expect(threadCost({ since: 5 * DAY_MS, threads: { a: 3, b: 1 }, unpriced: [waiting] }, "b", full)).toEqual({ usd: 1, since: null });
  });

  it("unpriced growth merges by model, thread and hour, and is bounded by age and count", () => {
    const g = { model: "new", providerId: "codex", threadId: "a", at: NOW, work: 1, all: 10, out: 1 };
    const merged = withUnpriced(emptyCostState(), [g, { ...g, at: NOW + 1 }, { ...g, model: "other" }, { ...g, at: NOW - 15 * DAY_MS }], NOW).unpriced!;
    expect(merged).toEqual([{ ...g, at: DAY + 15 * HOUR_MS, work: 2, all: 20, out: 2 }, { ...g, model: "other", at: DAY + 15 * HOUR_MS }]);
    const many = Array.from({ length: 400 }, (_, i) => ({ ...g, threadId: `t${i}`, at: NOW - (i % 200) * HOUR_MS }));
    const kept = withUnpriced(emptyCostState(), many, NOW).unpriced!;
    expect(kept).toHaveLength(300);
    expect(Math.min(...kept.map((k) => k.at))).toBe(NOW - 149 * HOUR_MS);
    // A booking keeps what waits.
    expect(addCost({ ...emptyCostState(), unpriced: merged }, { providerId: "codex", threadId: "b", at: NOW, usd: 1 }, { b: live }, NOW).unpriced).toEqual(merged);
  });

  it("a thread's period cost is its booked cost in its share of tokens", () => {
    expect(threadPeriodCost(10, 250, 1_000)).toBe(2.5);
    expect(threadPeriodCost(10, 2_000, 1_000)).toBe(10);
    expect(threadPeriodCost(undefined, 1, 1)).toBeUndefined();
    expect(threadPeriodCost(1, 1, 0)).toBeUndefined();
  });

  it("formats dollars", () => {
    expect([0.001, 0.42, 9.999, 12.4, 999, 1_234, 12_345].map(formatUsd)).toEqual(["<$0.01", "$0.42", "$10.00", "$12", "$999", "$1.2k", "$12k"]);
  });
});

describe("what the ledger knows to be missing (UF-50)", () => {
  const growth = (hour: number, all = 10) => ({ work: all, all, out: 0, at: DAY - hour * HOUR_MS, model: "new", providerId: "codex", threadId: "thr_a" });

  it("keeps the hours of gaps once each; past 200 the oldest go and the ledger is no longer reliable before the next", () => {
    let state = { ...emptyCostState(), reliableFrom: 0 };
    for (let i = 0; i < 201; i++) state = withGap(withGap(state, "codex", DAY + i * HOUR_MS + 1), "codex", DAY + i * HOUR_MS + 2) as typeof state;
    expect(state.gaps!.codex).toHaveLength(200);
    expect(state.gaps!.codex![0]).toBe(DAY + HOUR_MS);
    expect(state.reliableFrom).toBe(DAY + HOUR_MS);
    // An old ledger without the mark stays without it.
    expect(withGap(emptyCostState(), "codex", DAY).reliableFrom).toBeUndefined();
  });

  it("waiting growth that leaves by age or number becomes a gap in its hour", () => {
    const old = withUnpriced(emptyCostState(), [growth(24 * 30), growth(1)], NOW);
    expect(old.unpriced).toHaveLength(1);
    expect(old.gaps).toEqual({ codex: [DAY - 30 * DAY_MS] });
    const many = withUnpriced(emptyCostState(), Array.from({ length: 302 }, (_, i) => growth(1, 10 + i)).map((g, i) => ({ ...g, threadId: `thr_${i}`, at: DAY + (i % 2) * HOUR_MS })), NOW);
    expect(many.unpriced).toHaveLength(300);
    expect(many.gaps).toEqual({ codex: [DAY] });
  });

  it("a ledger cut to its size keeps the marks: dropped days move reliableFrom, dropped waiting growth becomes gaps", () => {
    const days = Array.from({ length: 300 }, (_, i): [number, number] => [DAY - (299 - i) * DAY_MS, 1.234]);
    const cut = fitCost({ ...emptyCostState(), since: days[0]![0], days: { codex: days }, reliableFrom: 0 }, {}, NOW, 3_000);
    expect(cut.days.codex!.length).toBeLessThan(300);
    expect(cut.reliableFrom).toBe(cut.days.codex![0]![0]);
    const waiting = Array.from({ length: 300 }, (_, i) => ({ ...growth(1), threadId: `thr_${i}`, at: DAY }));
    const small = fitCost({ ...emptyCostState(), unpriced: waiting, reliableFrom: 0 }, {}, NOW, 3_000);
    expect(sizeOf(small)).toBeLessThanOrEqual(3_000);
    expect(small.unpriced!.length).toBeLessThan(300);
    expect(small.gaps).toEqual({ codex: [DAY] });
  });

  it("tokens that never reached the ledger are a gap at the provider's newest hour", () => {
    const tokens = { hours: { codex: [[DAY, 5, 10, 1], [DAY + HOUR_MS, 5, 10, 1]] }, days: { codex: [[DAY - DAY_MS, 50, 100, 1]], pi: [[DAY, 1, 7, 0]] } } as Parameters<typeof reconciled>[1];
    const passed = withCounted(withCounted({ ...emptyCostState(), reliableFrom: 0 }, "codex", 120), "pi", 7);
    expect(reconciled(passed, tokens, NOW)).toEqual(passed);
    const lost = reconciled(withCounted({ ...emptyCostState(), reliableFrom: 0 }, "codex", 110), tokens, NOW);
    expect(lost.gaps).toEqual({ codex: [DAY + HOUR_MS], pi: [DAY] });
    expect(lost.counted).toEqual({ codex: 120, pi: 7 });
    // Before 0.4.102 nothing was held against the tokens: reliable from the update on, or from the start without tokens.
    expect(reconciled(emptyCostState(), tokens, NOW)).toMatchObject({ reliableFrom: NOW, counted: { codex: 120, pi: 7 } });
    expect(reconciled(emptyCostState(), tokens, NOW).gaps).toBeUndefined();
    expect(reconciled(emptyCostState(), { hours: {}, days: {} }, NOW).reliableFrom).toBe(0);
  });

  it("tells by interval what waits and what was left out; before the bounds is -1, after them nothing", () => {
    const state = { unpriced: [growth(1, 5), growth(2, 6), growth(30, 7), growth(24 * 9, 8), growth(-24, 9)], gaps: { codex: [DAY - 2 * HOUR_MS, DAY - HOUR_MS], pi: [DAY - 9 * DAY_MS], late: [DAY + DAY_MS] } };
    expect(coverageByBounds(state, [DAY - 2 * DAY_MS, DAY - DAY_MS, DAY])).toEqual([
      { providerId: "codex", pending: [[-1, 8], [0, 7], [1, 11]], missed: [1] },
      { providerId: "pi", pending: [], missed: [-1] },
    ]);
  });
});

const sizeOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
