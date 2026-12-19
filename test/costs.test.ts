// Cost at API prices: LiteLLM entries, model keys, pricing a growth, the ledger and its sums.

import { describe, expect, it } from "vitest";
import { addCost, costByBounds, costOf, emptyCostState, formatUsd, modelKeys, priceOfEntry, threadPeriodCost } from "../src/shared/costs";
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
  it("books by provider hour and thread, keeps only live threads, folds old hours into days and remembers since", () => {
    let state = addCost(emptyCostState(), { providerId: "codex", threadId: "a", at: DAY + 2 * HOUR_MS + 5, usd: 1 }, new Set(["a"]), NOW);
    state = addCost(state, { providerId: "codex", threadId: "a", at: DAY + 2 * HOUR_MS + 50, usd: 0.5 }, new Set(["a"]), NOW);
    state = addCost(state, { providerId: "claude-code", threadId: "b", at: DAY + 3 * HOUR_MS, usd: 2 }, new Set(["b"]), NOW + 1);
    expect(state.since).toBe(NOW);
    expect(state.hours).toEqual({ codex: [[DAY + 2 * HOUR_MS, 1.5]], "claude-code": [[DAY + 3 * HOUR_MS, 2]] });
    expect(state.threads).toEqual({ b: 2 });
    const later = DAY + 2 * HOUR_MS + TOKEN_RETENTION_MS + HOUR_MS;
    const folded = addCost(state, { providerId: "codex", threadId: "c", at: later, usd: 1 }, new Set(["b", "c"]), later);
    expect(folded.days.codex).toEqual([[DAY, 1.5]]);
    expect(folded.hours.codex).toEqual([[Math.floor(later / HOUR_MS) * HOUR_MS, 1]]);
  });

  it("sums by bounds: hours by start, days by noon, earlier ones before, later ones dropped", () => {
    const state = { hours: { codex: [[DAY + HOUR_MS, 1], [DAY + DAY_MS + HOUR_MS, 2], [DAY + 3 * DAY_MS, 9]] as Array<[number, number]> }, days: { codex: [[DAY - 5 * DAY_MS, 4]] as Array<[number, number]> } };
    expect(costByBounds(state, [DAY, DAY + DAY_MS, DAY + 2 * DAY_MS])).toEqual([{ providerId: "codex", sums: [1, 2], before: 4 }]);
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
