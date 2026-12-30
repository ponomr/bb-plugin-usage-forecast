// UF-50: whether a period's cost at API prices is whole, from the counter
// through storage and the `tokenDays` answer to the payback line.

import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { Storage } from "../src/server/storage";
import { TokenCounter } from "../src/server/token-counter";
import { dayBounds, payback, periodCost, type TokenPeriod } from "../src/app/tokens-model";
import { usageForecastContract } from "../src/shared/contract";
import type { Price } from "../src/shared/costs";
import { DAY_MS, HOUR_MS } from "../src/shared/windows";
import { FakeThreads } from "./helpers";

// Noon, local time, so a day's events stay on their local date.
const NOW = new Date(2026, 11, 29, 12).getTime();
const day = (back: number) => NOW - back * DAY_MS;
/** $2 per million of any token. */
const PRICE: Price = { input: 2e-6, output: 2e-6, cacheRead: 2e-6 };
const MILLION = 1_000_000;

function install(kv = createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv) {
  const threads = new FakeThreads();
  const storage = new Storage(kv);
  const prices: Record<string, Price> = { known: PRICE };
  let clock = NOW;
  let enabled = true;
  const start = () =>
    new TokenCounter({
      threads,
      projects: { list: async () => [] },
      storage,
      invalidate: () => {},
      log: { info: () => {}, warn: () => {} },
      now: () => clock,
      sleep: async () => undefined,
      costs: { enabled: async () => enabled, priceOf: async (model) => prices[model] ?? null },
    });
  let counter = start();
  const installed = {
    threads,
    storage,
    kv,
    prices,
    at: (ms: number) => (clock = ms),
    enable: (on: boolean) => (enabled = on),
    /** The first collection of an install with no threads, then a first turn four weeks ago: the history begins with the plugin. */
    begin: async () => {
      await counter.backfill();
      await installed.spend("thr_0", day(28), MILLION / 2, "known");
    },
    restart: () => (counter = start()),
    counter: () => counter,
    /** A thread of its own that spends `tokens` on `model` at `at`; no model when null. */
    spend: async (id: string, at: number, tokens: number, model: string | null, providerId = "claude-code") => {
      clock = at;
      threads.thread(id, providerId, null).tokenEvent(id, at, { totalTokens: tokens });
      if (model !== null) threads.turnModel.set(id, model);
      await counter.onIdle(id);
      clock = NOW;
    },
    /** The widget's figures for a period, over the answer as the app receives it. */
    show: async (period: TokenPeriod, hidden: string[] = []) => {
      const bounds = dayBounds(NOW);
      const data = usageForecastContract.tokenDays.output.parse(await counter.days(bounds));
      return {
        data,
        bounds,
        cost: periodCost(data, bounds, period, hidden),
        ratios: Object.fromEntries(payback(data, bounds, period, { "claude-code": 20, codex: 20 }, NOW, hidden).map((r) => [r.providerId, Number(r.ratio.toFixed(1))])),
      };
    },
  };
  return installed;
}

describe("the payback of a period whose cost is not whole (UF-50)", () => {
  it("is not shown while half of the period's tokens wait for a price, and is right once they are booked", async () => {
    const x = install();
    await x.begin();
    await x.spend("thr_a", day(6), MILLION, "known");
    await x.spend("thr_b", day(2), 2 * MILLION, "new");
    await x.spend("thr_c", NOW - HOUR_MS, MILLION, "known");
    const waiting = await x.show("d7");
    expect(waiting.cost!.usd).toBeCloseTo(4);
    expect(waiting.ratios).toEqual({});
    // Today holds nothing that waits.
    expect((await x.show("today")).ratios).toEqual({ "claude-code": 6.1 });

    x.prices.new = PRICE;
    await x.spend("thr_d", NOW - HOUR_MS, 1, "known", "codex");
    const booked = await x.show("d7");
    expect(booked.cost!.usd).toBeCloseTo(8);
    expect(booked.ratios["claude-code"]).toBe(1.9);
  });

  it("is not shown when a turn named no model, or the estimate was off during one", async () => {
    for (const miss of ["no model", "off"]) {
      const x = install();
      await x.begin();
      await x.spend("thr_a", day(6), MILLION, "known");
      if (miss === "off") x.enable(false);
      await x.spend("thr_b", day(2), 2 * MILLION, miss === "off" ? "known" : null);
      x.enable(true);
      await x.spend("thr_c", NOW - HOUR_MS, MILLION, "known");
      x.restart();
      expect((await x.show("d7")).ratios, miss).toEqual({});
      expect((await x.show("today")).ratios, miss).toEqual({ "claude-code": 6.1 });
    }
  });

  it("stays hidden after a waiting entry leaves the queue by age, for the periods that hold it", async () => {
    const x = install();
    await x.begin();
    await x.spend("thr_a", day(20), 2 * MILLION, "never");
    await x.spend("thr_b", NOW - HOUR_MS, MILLION, "known");
    expect((await x.storage.costState()).unpriced).toEqual([]);
    expect((await x.show("d30")).ratios).toEqual({});
    // $2 against $4.27, the subscription's part for six and a half days.
    expect((await x.show("d7")).ratios).toEqual({ "claude-code": 0.5 });
  });

  it("stays hidden after the 301st waiting entry pushes the oldest out", async () => {
    const x = install();
    await x.begin();
    // 300 entries of Codex today, and one of Claude Code two days ago that they push out.
    await x.spend("thr_first", day(2), MILLION, "never");
    for (let i = 0; i < 300; i++) await x.spend(`thr_${i}`, NOW - HOUR_MS, 10, "never", "codex");
    await x.spend("thr_b", NOW - HOUR_MS, MILLION, "known");
    const queue = (await x.storage.costState()).unpriced!;
    expect(queue).toHaveLength(300);
    expect(queue.some((g) => g.providerId === "claude-code")).toBe(false);
    expect((await x.show("d7")).ratios).toEqual({});
    expect((await x.show("today")).ratios).toEqual({ "claude-code": 6.1 });
  });

  it("is not shown over the history of a ledger from before gaps were kept in full", async () => {
    const x = install();
    await x.begin();
    await x.spend("thr_a", day(6), MILLION, "known");
    const { since, hours, days, threads, unpriced } = await x.storage.costState();
    await x.kv.set("tokens:costs", { since, hours, days, threads, unpriced });
    x.restart();
    // The update reads the old ledger now.
    await x.spend("thr_b", NOW, MILLION, "known");
    for (const [period, usd] of [["all", 5], ["d30", 5], ["d7", 4]] as const) {
      const shown = await x.show(period);
      expect(shown.cost!.usd, period).toBeCloseTo(usd);
      expect(shown.ratios, period).toEqual({});
    }
  });

  it("is not shown after the plugin stopped between the write of the tokens and of their cost", async () => {
    const x = install();
    await x.begin();
    await x.spend("thr_a", day(6), MILLION, "known");
    const costs = await x.kv.get("tokens:costs");
    await x.spend("thr_b", day(2), MILLION, "known");
    await x.kv.set("tokens:costs", costs);
    x.restart();
    await x.spend("thr_c", NOW - HOUR_MS, MILLION, "known");
    expect((await x.show("d7")).ratios).toEqual({});
    expect((await x.show("today")).ratios).toEqual({ "claude-code": 6.1 });
  });

  it("is not shown over the days of threads from before the plugin, whose totals are never priced", async () => {
    const x = install();
    await x.counter().backfill();
    await x.spend("thr_a", NOW - HOUR_MS, MILLION, "known");
    x.threads.thread("thr_old", "claude-code", null).tokenEvent("thr_old", day(3), { totalTokens: MILLION });
    x.threads.turnModel.set("thr_old", "known");
    await x.counter().collectOld();
    const week = await x.show("d7");
    expect(week.data.backfillDone).toBe(true);
    expect(week.cost!.gaps).toMatchObject([{ providerId: "claude-code", missed: true, pending: null }]);
    expect(week.ratios).toEqual({});
    expect((await x.show("today")).ratios).toEqual({ "claude-code": 6.1 });
  });

  it("stays whole when a thread from before the plugin spent no tokens", async () => {
    const x = install();
    await x.counter().backfill();
    await x.spend("thr_a", NOW - HOUR_MS, MILLION, "known");
    x.threads.thread("thr_empty", "claude-code", null).tokenEvent("thr_empty", day(3), { totalTokens: 0 });
    await x.counter().collectOld();
    expect((await x.storage.tokenState()).oldThreadsDone).toBe(true);
    expect((await x.storage.costState()).gaps ?? {}).toEqual({});
  });

  it("over all time stays hidden after the tokens of a left out turn moved to the UTC day before its own", async () => {
    const x = install();
    // Midnights of UTC+4: a turn at 01:30 there is of the day before by UTC.
    const midnight = Math.floor(NOW / DAY_MS) * DAY_MS - 4 * HOUR_MS;
    const bounds = Array.from({ length: 61 }, (_, i) => midnight + (i - 59) * DAY_MS);
    const night = midnight - 38 * DAY_MS + 1.5 * HOUR_MS;
    const shown = async () => {
      const data = await x.counter().days(bounds);
      return { missed: data.costCoverage![0]!.missed, gaps: periodCost(data, bounds, "all")!.gaps.map((g) => g.missed), rows: payback(data, bounds, "all", { "claude-code": 20 }, NOW) };
    };
    await x.counter().backfill();
    await x.spend("thr_a", night - 5 * DAY_MS, MILLION, "known");
    await x.spend("thr_b", night, MILLION, null);
    const before = await shown();
    expect(before).toMatchObject({ gaps: [true], rows: [] });
    // Past the 40 days of hours.
    x.at(NOW + 5 * DAY_MS);
    x.threads.thread("thr_c", "claude-code", null).tokenEvent("thr_c", NOW, { totalTokens: MILLION });
    x.threads.turnModel.set("thr_c", "known");
    await x.counter().onIdle("thr_c");
    expect((await x.storage.tokenState()).hours["claude-code"]).toHaveLength(1);
    expect(await shown()).toEqual(before);
  });

  it("counts the waiting tokens only while they are all that is missing", async () => {
    const x = install();
    await x.begin();
    await x.spend("thr_a", day(2), 2 * MILLION, "new");
    const gap = { providerId: "claude-code", waits: true, pending: 2 * MILLION, none: true, missed: false, from: null };
    expect((await x.show("d7")).cost!.gaps).toEqual([gap]);
    await x.spend("thr_b", day(1), MILLION, "known");
    expect((await x.show("d7")).cost!.gaps).toEqual([{ ...gap, none: false }]);
    await x.spend("thr_c", day(1), MILLION, null);
    expect((await x.show("d7")).cost!.gaps).toEqual([{ ...gap, pending: null, none: false, missed: true }]);
    expect((await x.show("d7", ["claude-code"])).cost!.gaps).toEqual([]);
  });
});
