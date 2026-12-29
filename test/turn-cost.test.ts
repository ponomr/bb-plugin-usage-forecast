// UF-52: what the last turn cost, from the turn events of bb's log through the
// counter and storage to the `tokens` answer.

import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { Storage } from "../src/server/storage";
import { TokenCounter } from "../src/server/token-counter";
import { usageForecastContract } from "../src/shared/contract";
import type { Price } from "../src/shared/costs";
import { HOUR_MS } from "../src/shared/windows";
import { FakeThreads, NOW } from "./helpers";

/** Dollars per token: $10 in, $20 out, $2 cache read, per million. */
const A: Price = { input: 10e-6, output: 20e-6, cacheRead: 2e-6 };
/** `[fresh input, cache reads, output]` of a turn. */
type Used = [number, number, number];
const totals = ([input, cached, out]: Used) => ({ inputTokens: input, cacheReadInputTokens: cached, cacheWriteInputTokens: 0, outputTokens: out, totalTokens: input + cached + out });
const plus = (a: Used, b: Used): Used => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const TURN: Used = [18_000, 10_000, 5_000];
const TURN_USD = 0.3;

interface TurnOptions {
  model?: string | null;
  status?: string;
  /** The turn reports no usage. */
  silent?: boolean;
  /** Codex's `last`: only its newest request. */
  last?: Used;
  /** So many nested turns inside. */
  children?: number;
  /** bb began it by itself: no request, nothing accepted. */
  unasked?: boolean;
  /** The counter reads the thread when the turn ends. */
  read?: boolean;
  /** Its request is not in the log. */
  unlinked?: boolean;
  /** Extra rows before the end. */
  inside?: (turnId: string) => void;
}

function setup(providerId = "claude-code", kv = createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv) {
  const threads = new FakeThreads();
  threads.thread("thr_a", providerId, null);
  threads.logRow("thr_a", "client/thread/start", null, { request: { method: "thread/start" } });
  const prices: Record<string, Price> = { a: A };
  const storage = new Storage(kv);
  let enabled = true;
  let invalidated = 0;
  const start = () =>
    new TokenCounter({
      threads,
      projects: { list: async () => [] },
      storage,
      invalidate: () => invalidated++,
      log: { info: () => {}, warn: () => {} },
      now: () => NOW,
      sleep: async () => undefined,
      costs: { enabled: async () => enabled, priceOf: async (model) => prices[model] ?? null },
    });
  let counter = start();
  let n = 0;
  let sum: Used = [0, 0, 0];
  let providerThread = "pt_1";
  const x = {
    threads,
    storage,
    prices,
    counter: () => counter,
    restart: () => (counter = start()),
    enable: (on: boolean) => (enabled = on),
    invalidated: () => invalidated,
    /** The provider starts its count again from zero, in a new thread of its own. */
    reset: () => {
      sum = [0, 0, 0];
      providerThread = "pt_2";
    },
    begin: (model: string | null = "a", asked = true) => {
      n++;
      const turnId = `turn_${n}`;
      counter.onActive("thr_a");
      if (asked) threads.logRow("thr_a", "client/turn/requested", null, { requestId: `req_${n}`, execution: { model } });
      threads.logRow("thr_a", "turn/started", turnId, { providerThreadId: providerThread });
      return turnId;
    },
    turn: async (used: Used, o: TurnOptions = {}) => {
      const turnId = x.begin(o.model, !o.unasked);
      if (!o.unasked) threads.logRow("thr_a", "turn/input/accepted", turnId, { clientRequestId: o.unlinked ? "req_lost" : `req_${n}` });
      for (let c = 0; c < (o.children ?? 0); c++) {
        threads.logRow("thr_a", "turn/started", `${turnId}_c${c}`, { parentToolCallId: `call_${c}` });
        threads.logRow("thr_a", "turn/completed", `${turnId}_c${c}`, { parentToolCallId: `call_${c}`, status: "completed" });
      }
      o.inside?.(turnId);
      if (!o.silent) {
        sum = plus(sum, used);
        threads.logRow("thr_a", "thread/tokenUsage/updated", turnId, { tokenUsage: { total: totals(sum), last: totals(o.last ?? used) } });
      }
      threads.logRow("thr_a", "turn/completed", turnId, { status: o.status ?? "completed", providerThreadId: providerThread });
      if (o.read !== false) await counter.onIdle("thr_a");
    },
    cost: async () => usageForecastContract.tokens.output.parse(await counter.view("thr_a", NOW - HOUR_MS, NOW - HOUR_MS)).thread?.cost,
    last: async () => (await x.cost())?.lastTurnUsd,
  };
  return x;
}

describe("the last turn's cost (UF-52)", () => {
  it("Claude Code: is shown from the first turn on, as a part of the whole", async () => {
    const x = setup();
    await x.turn(TURN);
    expect(await x.cost()).toEqual({ usd: expect.closeTo(TURN_USD), since: null, lastTurnUsd: expect.closeTo(TURN_USD) });
    await x.turn([1_000, 100_000, 1_000]);
    expect(await x.cost()).toEqual({ usd: expect.closeTo(TURN_USD + 0.23), since: null, lastTurnUsd: expect.closeTo(0.23) });
  });

  it("Codex: is what the total grew by, never the newest request's `last`", async () => {
    const x = setup("codex");
    await x.turn(TURN, { last: [100, 0, 10] });
    expect(await x.last()).toBeCloseTo(TURN_USD);
    await x.turn([1_000, 100_000, 1_000], { last: [500, 50_000, 10] });
    expect(await x.last()).toBeCloseTo(0.23);
  });

  it("goes away as the next turn begins, and stays away when that one ends without a reading, fails or is stopped", async () => {
    for (const o of [{ silent: true }, { status: "failed" }, { status: "interrupted" }]) {
      const x = setup();
      await x.turn(TURN);
      const before = x.invalidated();
      const turnId = x.begin();
      expect(await x.last()).toBeUndefined();
      expect(x.invalidated()).toBe(before + 1);
      x.threads.logRow("thr_a", "turn/completed", turnId, { status: "completed" });
      const y = setup();
      await y.turn(TURN);
      await y.turn(TURN, o);
      expect(await y.last(), JSON.stringify(o)).toBeUndefined();
      expect((await y.cost())!.usd).toBeGreaterThan(0.29);
    }
  });

  it("is not shown for a turn that ended while the one after it had begun", async () => {
    const x = setup();
    await x.turn(TURN, { read: false });
    const reading = x.counter().onIdle("thr_a");
    x.begin();
    await reading;
    expect(await x.last()).toBeUndefined();
    expect((await x.cost())!.usd).toBeCloseTo(TURN_USD);
  });

  it("is not shown after two turns were read as one, nor for any later turn of that thread", async () => {
    for (const provider of ["claude-code", "codex"]) {
      const x = setup(provider);
      await x.turn(TURN);
      await x.turn(TURN, { read: false });
      await x.turn(TURN);
      expect((await x.cost())!.usd, provider).toBeCloseTo(3 * TURN_USD);
      expect(await x.last(), provider).toBeUndefined();
      await x.turn(TURN);
      expect(await x.last(), provider).toBeUndefined();
    }
  });

  it("needs one finished turn of one known model with its request, and no nested turn or fallback model", async () => {
    const cases: Record<string, TurnOptions> = {
      failed: { status: "failed" },
      interrupted: { status: "interrupted" },
      nested: { children: 1 },
      unlinked: { unlinked: true },
    };
    for (const [name, o] of Object.entries(cases)) {
      const x = setup("codex");
      await x.turn(TURN, o);
      expect((await x.cost())?.usd, name).toBeCloseTo(TURN_USD);
      expect(await x.last(), name).toBeUndefined();
    }
    for (const type of ["provider/modelFallback", "turn/input/accepted"]) {
      const x = setup();
      x.prices.b = A;
      x.threads.logRow("thr_a", "client/turn/requested", null, { requestId: "req_b", execution: { model: "b" } });
      // A second request with another model joins the turn.
      await x.turn(TURN, { inside: (turnId) => x.threads.logRow("thr_a", type, turnId, { clientRequestId: "req_b" }) });
      expect(await x.last(), type).toBeUndefined();
    }
  });

  it("prices a turn by its own model though the next one asked for another", async () => {
    const x = setup();
    x.prices.b = { input: 1, output: 1, cacheRead: 1 };
    await x.turn(TURN, { read: false });
    x.threads.logRow("thr_a", "client/turn/requested", null, { requestId: "req_next", execution: { model: "b" } });
    await x.counter().onIdle("thr_a");
    expect(await x.last()).toBeCloseTo(TURN_USD);
    // The same for a thread whose turns are not proven.
    const y = setup();
    y.prices.b = x.prices.b;
    y.threads.extras.set("thr_a", { originKind: "fork", sourceThreadId: "thr_0" });
    await y.turn(TURN, { read: false });
    y.threads.logRow("thr_a", "client/turn/requested", null, { requestId: "req_next", execution: { model: "b" } });
    await y.counter().onIdle("thr_a");
    expect((await y.cost())!.usd).toBeCloseTo(TURN_USD);
  });

  it("is not shown for a fork, another provider, or a log that does not reach the thread's start", async () => {
    const fork = setup();
    fork.threads.extras.set("thr_a", { originKind: "fork", sourceThreadId: "thr_0" });
    await fork.turn(TURN);
    expect(await fork.last()).toBeUndefined();
    const other = setup("acp-opencode");
    await other.turn(TURN);
    expect((await other.cost())!.usd).toBeCloseTo(TURN_USD);
    expect(await other.last()).toBeUndefined();
    const cut = setup();
    cut.threads.turnLogs.set("thr_a", []);
    await cut.turn(TURN);
    expect(await cut.last()).toBeUndefined();
  });

  it("Codex: is not shown once its own thread changed, whose total starts again", async () => {
    const x = setup("codex");
    await x.turn([1_000, 0, 10]);
    x.reset();
    await x.turn(TURN);
    expect(await x.last()).toBeUndefined();
    // Claude Code tells each turn by itself.
    const y = setup();
    await y.turn(TURN);
    y.reset();
    await y.turn([1_000, 0, 1_000]);
    expect(await y.last()).toBeCloseTo(0.03);
  });

  it("while a price is missing there is no cost; once it is there, that turn's part is not shown, the next one's is", async () => {
    const x = setup();
    await x.turn(TURN, { model: "new" });
    expect(await x.cost()).toBeUndefined();
    x.prices.new = A;
    await x.turn(TURN);
    expect(await x.cost()).toEqual({ usd: expect.closeTo(2 * TURN_USD), since: null });
    await x.turn(TURN);
    expect(await x.last()).toBeCloseTo(TURN_USD);
  });

  it("is not shown when cache reads have no price of their own", async () => {
    const x = setup();
    x.prices.a = { ...A, cacheRead: A.input };
    await x.turn(TURN);
    expect((await x.cost())!.usd).toBeCloseTo(0.38);
    expect(await x.last()).toBeUndefined();
    await x.turn([18_000, 0, 5_000]);
    expect(await x.last()).toBeCloseTo(0.28);
  });

  it("a turn left out of the cost makes the thread's cost a part, for good and across a restart", async () => {
    for (const miss of ["off", "no model"]) {
      const x = setup();
      await x.turn(TURN);
      if (miss === "off") x.enable(false);
      await x.turn(TURN, miss === "off" ? {} : { model: null });
      x.enable(true);
      await x.turn(TURN);
      x.restart();
      expect(await x.cost(), miss).toMatchObject({ usd: expect.closeTo(2 * TURN_USD), partial: true });
      await x.turn(TURN);
      expect(await x.last(), miss).toBeUndefined();
    }
  });

  it("a restart keeps the proof but not the last turn's part; the same reading twice changes nothing", async () => {
    const x = setup();
    await x.turn(TURN);
    await x.counter().onIdle("thr_a");
    expect(await x.last()).toBeCloseTo(TURN_USD);
    x.restart();
    expect(await x.cost()).toEqual({ usd: expect.closeTo(TURN_USD), since: null });
    await x.turn(TURN);
    expect(await x.last()).toBeCloseTo(TURN_USD);
    const stored = await x.storage.costState();
    expect(Object.keys(stored.covered!)).toEqual(["thr_a"]);
    expect(JSON.stringify(stored)).not.toMatch(/req_|turn_|pt_/);
  });

  it("prices every turn of a run bb began by itself, and one with many nested turns, by the last request's model", async () => {
    const x = setup();
    await x.turn(TURN);
    for (let i = 0; i < 11; i++) await x.turn(TURN, { unasked: true });
    const run = (await x.cost())!;
    expect(run.usd).toBeCloseTo(12 * TURN_USD);
    expect(run.partial).toBeUndefined();
    for (const children of [8, 9, 30]) {
      const y = setup("codex");
      await y.turn(TURN, { children });
      expect((await y.cost())?.usd, String(children)).toBeCloseTo(TURN_USD);
      expect((await y.cost())?.partial, String(children)).toBeUndefined();
    }
  });

  it("is not shown once the context was compacted, in a turn or between two: that request is in no reading", async () => {
    const inside = setup();
    await inside.turn(TURN);
    await inside.turn(TURN, { inside: (turnId) => inside.threads.logRow("thr_a", "thread/compacted", turnId, {}) });
    expect(await inside.last()).toBeUndefined();
    const between = setup();
    await between.turn(TURN);
    await between.turn([0, 0, 0], { inside: (turnId) => between.threads.logRow("thr_a", "thread/compacted", turnId, {}) });
    between.reset();
    for (const x of [inside, between]) {
      const usd = (await x.cost())!.usd;
      await x.turn([1_000, 0, 1_000]);
      expect(await x.last()).toBeUndefined();
      expect((await x.cost())!.usd).toBeCloseTo(usd + 0.03);
    }
  });

  it("reads a turn log longer than a page to its end; an answer that is no list only takes the proof", async () => {
    const x = setup();
    for (let i = 0; i < 120; i++) x.threads.logRow("thr_a", "client/turn/requested", null, { requestId: `queued_${i}`, execution: { model: "a" } });
    await x.turn(TURN);
    expect(await x.last()).toBeCloseTo(TURN_USD);
    const events = x.threads.events.bind(x.threads);
    x.threads.events = async (input) => (input.order === "asc" && input.types?.includes("turn/completed") ? ({} as never) : events(input));
    await x.turn(TURN);
    const cost = (await x.cost())!;
    expect(cost.usd).toBeCloseTo(2 * TURN_USD);
    expect([cost.lastTurnUsd, cost.partial]).toEqual([undefined, undefined]);
  });

  it("a stored proof that is not two counts is dropped, the others stay", async () => {
    const { bb } = createFakePluginHost({ pluginId: "usage-forecast" });
    const x = setup("claude-code", bb.storage.kv);
    await x.turn(TURN);
    const stored = await x.storage.costState();
    const good = stored.covered!.thr_a!;
    await x.storage.setCostState({ ...stored, covered: { thr_a: good, short: [1] as never, long: [1, 2, 3] as never, text: ["1", 2] as never, none: null as never } });
    expect((await new Storage(bb.storage.kv).costState()).covered).toEqual({ thr_a: good });
  });

  it("a thread from before the update never shows it: its earlier turns are not proven", async () => {
    const x = setup();
    await x.turn(TURN);
    const { covered: _, ...old } = await x.storage.costState();
    await x.storage.setCostState(old);
    x.restart();
    await x.turn(TURN);
    expect((await x.cost())!.usd).toBeCloseTo(2 * TURN_USD);
    expect(await x.last()).toBeUndefined();
  });
});
