// LiteLLM prices: one download a day, a retry an hour after a failure, only seen models stored.

import { describe, expect, it } from "vitest";
import { LITELLM_PRICES_URL, Prices } from "../src/server/prices";
import type { StoredPrices } from "../src/server/storage";

const HOUR = 60 * 60_000;
const TABLE = JSON.stringify({
  sample_spec: { note: "no prices" },
  "claude-opus-5-5": { input_cost_per_token: 4e-6, output_cost_per_token: 2e-5, cache_read_input_token_cost: 2e-7 },
  "gpt-6.1-sol": { input_cost_per_token: 2e-6, output_cost_per_token: 1e-5, cache_read_input_token_cost: 1e-7 },
});

function setup(answers: Array<string | Error>, stored: StoredPrices | null = null) {
  let now = 1_800_000_000_000;
  const urls: string[] = [];
  const logs: string[] = [];
  const saved: StoredPrices[] = [];
  const storage = {
    prices: async () => stored,
    setPrices: async (p: StoredPrices) => {
      saved.push(p);
    },
  };
  const prices = new Prices({
    download: async (url) => {
      urls.push(url);
      const next = answers.shift();
      if (next === undefined || next instanceof Error) throw next ?? new Error("none");
      return next;
    },
    storage,
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
    now: () => now,
  });
  return { prices, urls, logs, saved, advance: (ms: number) => (now += ms), now: () => now };
}

describe("Prices", () => {
  it("downloads once, stores only the models asked, and prices routed ids by their bare model", async () => {
    const t = setup([TABLE]);
    expect(await t.prices.priceOf("claude-opus-5-5")).toEqual({ input: 4e-6, output: 2e-5, cacheRead: 2e-7 });
    expect(await t.prices.priceOf("openai-codex:gpt-6.1-sol")).toEqual({ input: 2e-6, output: 1e-5, cacheRead: 1e-7 });
    expect(await t.prices.priceOf("unknown-model")).toBeNull();
    expect(t.urls).toEqual([LITELLM_PRICES_URL]);
    expect(Object.keys(t.saved.at(-1)!.models)).toEqual(["claude-opus-5-5", "openai-codex:gpt-6.1-sol", "unknown-model"]);
    expect(t.logs).toEqual(["price table downloaded: 2 models"]);
  });

  it("after a restart prices stored models without downloading; a new model or a day-old table downloads again", async () => {
    const t = setup([TABLE, TABLE], { fetchedAt: 1_800_000_000_000 - HOUR, models: { "claude-opus-5-5": { input: 1, output: 1, cacheRead: 1 } } });
    expect(await t.prices.priceOf("claude-opus-5-5")).toEqual({ input: 1, output: 1, cacheRead: 1 });
    expect(t.urls).toHaveLength(0);
    expect(await t.prices.priceOf("gpt-6.1-sol")).toEqual({ input: 2e-6, output: 1e-5, cacheRead: 1e-7 });
    expect(t.urls).toHaveLength(1);
    // The fresh table re-priced the stored model.
    expect(await t.prices.priceOf("claude-opus-5-5")).toEqual({ input: 4e-6, output: 2e-5, cacheRead: 2e-7 });
    t.advance(24 * HOUR);
    await t.prices.priceOf("claude-opus-5-5");
    expect(t.urls).toHaveLength(2);
  });

  it("a failed download waits an hour, and logs no message text", async () => {
    const t = setup([new Error("secret url detail"), TABLE]);
    expect(await t.prices.priceOf("claude-opus-5-5")).toBeNull();
    t.advance(HOUR - 1);
    expect(await t.prices.priceOf("claude-opus-5-5")).toBeNull();
    expect(t.urls).toHaveLength(1);
    t.advance(1);
    expect(await t.prices.priceOf("claude-opus-5-5")).not.toBeNull();
    expect(t.logs.join("\n")).not.toContain("secret");
  });
});
