// Cost at API prices: LiteLLM entries, model keys, pricing a growth, the ledger and its sums.

import { describe, expect, it } from "vitest";
import { addCost, costByBounds, costOf, costSince, emptyCostState, formatUsd, modelKeys, priceOfEntry, threadCost, threadPeriodCost, withUnpriced } from "../src/shared/costs";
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
    expect(costSince({ ...state, gaps: { codex: from } }, "codex", from)).toBeNull();
    expect(costSince({ ...state, gaps: { codex: from - 1, pi: NOW } }, "codex", from)).toBe(2);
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
