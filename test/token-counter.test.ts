import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { Storage } from "../src/server/storage";
import { groupAutomationRuns, TokenCounter } from "../src/server/token-counter";
import { usageForecastContract } from "../src/shared/contract";
import { DAY_MS, HOUR_MS, MIN_MS } from "../src/shared/windows";
import { FakeThreads, NOW } from "./helpers";

const DAY_START = NOW - 12 * HOUR_MS;

/** `projects.list` with an AI hub project and the personal one. */
function fakeProjects() {
  const calls: unknown[] = [];
  let answer: unknown = [
    { id: "proj_hub", kind: "standard", name: "ai-hub" },
    { id: "proj_personal", kind: "personal", name: "Personal" },
  ];
  return {
    calls,
    set: (next: unknown) => (answer = next),
    list: async (args: { includePersonal: boolean }) => {
      calls.push(args);
      return answer;
    },
  };
}

function setup(threads = new FakeThreads(), kv = createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv, projects = fakeProjects(), sleep = async (): Promise<void> => {}) {
  const storage = new Storage(kv);
  const logs: string[] = [];
  let invalidations = 0;
  let clock = NOW;
  const counter = new TokenCounter({
    threads,
    projects,
    storage,
    invalidate: () => invalidations++,
    log: { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`) },
    now: () => clock,
    sleep,
  });
  return {
    threads,
    projects,
    kv,
    storage,
    counter,
    logs,
    invalidations: () => invalidations,
    advance: (ms: number) => (clock += ms),
    view: (threadId: string | null = null) => counter.view(threadId, DAY_START, DAY_START),
  };
}

const total = (totalTokens: number, cacheReadInputTokens = 0) => ({ totalTokens, cacheReadInputTokens });

/** Three threads: Claude Code, Codex and a Hermes agent with no token events. */
function threeThreads() {
  const threads = new FakeThreads();
  threads.thread("thr_a", "claude-code", null).thread("thr_b", "codex", null).thread("thr_c", "acp-hera", null);
  threads.tokenEvent("thr_a", NOW - 2 * HOUR_MS, total(10_000, 9_000)).tokenEvent("thr_a", NOW - HOUR_MS, total(30_000, 27_000));
  threads.tokenEvent("thr_b", NOW - 30 * MIN_MS, total(5_000, 4_000));
  return threads;
}

describe("TokenCounter", () => {
  it("stores the progress of the first collection after every thread", async () => {
    const seen: number[] = [];
    const t = setup(threeThreads(), undefined, undefined, async () => {
      seen.push((await t.storage.tokenState()).backfill.threadsRead);
    });
    await t.counter.backfill();
    expect(seen).toEqual([1, 2, 3]);
  });

  it("counts a thread on idle: a new one is paged in full, a known one reads its newest event", async () => {
    const threads = new FakeThreads().thread("thr_a", "codex", null);
    for (let i = 0; i < 150; i++) threads.tokenEvent("thr_a", NOW - (150 - i) * MIN_MS, total((i + 1) * 100));
    const { counter, view, invalidations } = setup(threads);
    await counter.onIdle("thr_a");
    expect(threads.eventCalls).toEqual([
      { threadId: "thr_a", order: "asc", limit: "100" },
      { threadId: "thr_a", order: "asc", limit: "100", afterSeq: "199" },
    ]);
    expect((await view("thr_a")).thread).toEqual({ work: 15_000, all: 15_000 });
    expect(invalidations()).toBe(1);

    threads.eventCalls.length = 0;
    threads.tokenEvent("thr_a", NOW, total(16_000));
    await counter.onIdle("thr_a");
    expect(threads.eventCalls).toEqual([{ threadId: "thr_a", order: "desc", limit: "1" }]);
    const v = await view("thr_a");
    expect(v.thread).toEqual({ work: 16_000, all: 16_000 });
    expect(v.providers).toEqual([{ providerId: "codex", today: { work: 16_000, all: 16_000 }, month: { work: 16_000, all: 16_000 } }]);
  });

  it("AE4: the first collection skips a thread that fails, counts the rest and records completion", async () => {
    const threads = threeThreads();
    threads.eventErrors.add("thr_b");
    const { counter, view, logs, storage } = setup(threads);
    await counter.backfill();
    const v = await view();
    expect(v.providers.map((p) => p.providerId)).toEqual(["claude-code"]);
    expect((await storage.tokenState()).backfill).toMatchObject({ done: true, threadsRead: 2, threadsFailed: 1 });
    expect(threads.listCalls[0]).toMatchObject({ includeHidden: true });
    const warn = logs.find((l) => l.startsWith("warn"));
    expect(warn).toBe("warn token collection skipped thr_b: Error");
    expect(logs.join("\n")).not.toContain("secret message text");
  });

  it("AE5: a thread counted on idle before the collection reaches it adds nothing later", async () => {
    const threads = threeThreads();
    const { counter, view } = setup(threads);
    await counter.onIdle("thr_a");
    const after = await view();
    await counter.backfill();
    const done = await view();
    expect(done.providers.find((p) => p.providerId === "claude-code")).toEqual(after.providers.find((p) => p.providerId === "claude-code"));
    expect(done.providers.find((p) => p.providerId === "codex")?.month.all).toBe(5_000);
    expect(done.backfillDone).toBe(true);
  });

  it("idle and the collection running together give the same buckets as either order alone", async () => {
    const together = setup(threeThreads());
    await Promise.all([together.counter.backfill(), together.counter.onIdle("thr_a"), together.counter.onIdle("thr_b")]);
    const idleFirst = setup(threeThreads());
    await idleFirst.counter.onIdle("thr_a");
    await idleFirst.counter.onIdle("thr_b");
    await idleFirst.counter.backfill();
    const collectFirst = setup(threeThreads());
    await collectFirst.counter.backfill();
    await collectFirst.counter.onIdle("thr_a");
    await collectFirst.counter.onIdle("thr_b");
    const hours = async (s: ReturnType<typeof setup>) => (await s.storage.tokenState()).hours;
    expect(await hours(together)).toEqual(await hours(idleFirst));
    expect(await hours(together)).toEqual(await hours(collectFirst));
  });

  it("the collection does not start when storage says done, and never runs twice at once", async () => {
    const threads = threeThreads();
    const { counter, kv } = setup(threads);
    await Promise.all([counter.backfill(), counter.backfill()]);
    expect(threads.listCalls).toHaveLength(1);
    const again = setup(threads, kv);
    await again.counter.backfill();
    expect(threads.listCalls).toHaveLength(1);
  });

  it("a reload mid-collection ends with the same buckets", async () => {
    const threads = threeThreads();
    const first = setup(threads);
    // The first load reads one thread, then the plugin reloads.
    await first.counter.onIdle("thr_a");
    first.counter.dispose();
    const second = setup(threads, first.kv);
    await second.counter.backfill();
    const clean = setup(threeThreads());
    await clean.counter.backfill();
    expect((await second.storage.tokenState()).hours).toEqual((await clean.storage.tokenState()).hours);
  });

  it("a failing get, events read or KV write is caught, logged by class, and leaves the state intact", async () => {
    const threads = threeThreads();
    const { counter, view, logs, kv } = setup(threads);
    await counter.onIdle("thr_b");
    const before = await view("thr_b");

    threads.tokenEvent("thr_b", NOW, total(9_000, 4_000));
    threads.eventErrors.add("thr_b");
    await expect(counter.onIdle("thr_b")).resolves.toBeUndefined();
    threads.eventErrors.clear();

    const get = threads.get.bind(threads);
    threads.get = async () => {
      throw new TypeError("thread text");
    };
    await counter.onIdle("thr_b");
    threads.get = get;

    const set = kv.set.bind(kv);
    kv.set = async () => {
      throw new RangeError("kv full");
    };
    await counter.onIdle("thr_b");
    kv.set = set;

    expect(await view("thr_b")).toEqual(before);
    expect(logs.filter((l) => l.startsWith("warn"))).toEqual([
      "warn token count failed for thr_b: Error",
      "warn token count failed for thr_b: TypeError",
      "warn token count failed for thr_b: RangeError",
    ]);
    // The next idle counts the growth once.
    await counter.onIdle("thr_b");
    expect((await view("thr_b")).thread).toEqual({ work: 5_000, all: 9_000 });
  });

  it("a failing listing stops the collection without recording completion", async () => {
    const threads = threeThreads();
    threads.listError = new Error("down");
    const { counter, storage, logs } = setup(threads);
    await counter.backfill();
    expect((await storage.tokenState()).backfill.done).toBe(false);
    expect(logs).toContain("warn token collection stopped: Error");
  });

  it("a thread without a provider or without events is skipped quietly", async () => {
    const threads = new FakeThreads();
    threads.thread("thr_c", "acp-hera", null);
    const { counter, view, logs } = setup(threads);
    await counter.onIdle("thr_c");
    await counter.onIdle("thr_unknown");
    expect(await view("thr_c")).toEqual({ thread: null, providers: [], backfillDone: false });
    expect(logs).toEqual([]);
  });

  it("invalidates at most once per 10 seconds during the collection, and once at the end", async () => {
    const threads = new FakeThreads();
    for (let i = 0; i < 5; i++) {
      threads.thread(`thr_${i}`, "codex", null).tokenEvent(`thr_${i}`, NOW - HOUR_MS, total(100));
    }
    const { counter, invalidations } = setup(threads);
    await counter.backfill();
    // One at the first counted thread (clock fixed), one at completion.
    expect(invalidations()).toBe(2);
  });

  it("stores thread ids, provider ids and numbers only", async () => {
    const { counter, kv } = setup(threeThreads());
    await counter.backfill();
    const stored = JSON.stringify([await kv.get("tokens:hours"), await kv.get("tokens:threads")]);
    expect(stored).not.toMatch(/secret|text|@/);
    expect(Object.keys(JSON.parse(stored)[1].threads.thr_a).sort()).toEqual(["all", "days", "hours", "out", "providerId", "seq", "sumAll", "sumWork", "updatedAt", "work"]);
  });

  it("collectOld: after the first collection, counts each thread that ended before the buckets into its day, once", async () => {
    const old = NOW - 90 * DAY_MS;
    const threads = threeThreads();
    threads.thread("thr_old", "claude-code", null).tokenEvent("thr_old", old, { totalTokens: 50_000, cacheReadInputTokens: 40_000, outputTokens: 900 });
    const { counter, storage, logs, invalidations } = setup(threads);
    // Not before the first collection.
    await counter.collectOld();
    expect((await storage.tokenState()).oldThreadsDone).toBe(false);
    await counter.backfill();
    const before = invalidations();
    await counter.collectOld();
    const state = await storage.tokenState();
    expect(state.oldThreadsDone).toBe(true);
    expect(state.days["claude-code"]).toEqual([[Math.floor(old / DAY_MS) * DAY_MS, 10_000, 50_000, 900]]);
    // The recent threads stay in the hours only.
    expect(state.days.codex).toBeUndefined();
    expect(state.evictedBefore).toBe(old);
    expect(invalidations()).toBe(before + 1);
    expect(logs).toContain("info old token count done: 1 threads counted, 0 failed");

    threads.tokenEvent("thr_another", old, { totalTokens: 1 });
    threads.thread("thr_another", "codex", null);
    await counter.collectOld();
    expect((await storage.tokenState()).days.codex).toBeUndefined();
  });

  it("days: sums every bucket into the given local days, with outSince and the earliest bucket", async () => {
    const { counter } = setup(threeThreads());
    await counter.backfill();
    const bounds = [NOW - DAY_MS, NOW - 3 * HOUR_MS, NOW + HOUR_MS];
    const view = await counter.days(bounds);
    expect(view.outSince).toBe(0);
    expect(view.backfillDone).toBe(true);
    expect(view.since).toBe(Math.floor((NOW - 2 * HOUR_MS) / HOUR_MS) * HOUR_MS);
    expect(view.providers).toEqual([
      { providerId: "claude-code", days: [[0, 0, 0], [3_000, 30_000, 0]], before: { work: 0, all: 0, out: 0 } },
      { providerId: "codex", days: [[0, 0, 0], [1_000, 5_000, 0]], before: { work: 0, all: 0, out: 0 } },
    ]);
  });

  it("an install from before output was counted reads its hours with out 0 and counts output from the next hour", async () => {
    const kv = createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv;
    await kv.set("tokens:hours", { codex: [[NOW - 5 * HOUR_MS, 10, 100]] });
    await kv.set("tokens:threads", {
      threads: { thr_b: { providerId: "codex", work: 10, all: 100, sumWork: 10, sumAll: 100, updatedAt: NOW - 5 * HOUR_MS, seq: 100 } },
      backfill: { done: true, threadsRead: 1, threadsFailed: 0, startedAt: NOW - DAY_MS },
      evictedBefore: null,
    });
    const threads = new FakeThreads().thread("thr_b", "codex", null);
    threads.tokenEvent("thr_b", NOW - 5 * HOUR_MS, { totalTokens: 100 }).tokenEvent("thr_b", NOW - 10 * MIN_MS, { totalTokens: 300, outputTokens: 12 });
    const { counter, storage } = setup(threads, kv);
    await counter.onIdle("thr_b");
    const state = await storage.tokenState();
    expect(state.outSince).toBe(Math.floor(NOW / HOUR_MS) * HOUR_MS + HOUR_MS);
    expect(state.hours.codex).toEqual([
      [NOW - 5 * HOUR_MS, 10, 100, 0],
      // The stored work was 10 of 100: the growth in work is 290.
      [Math.floor((NOW - 10 * MIN_MS) / HOUR_MS) * HOUR_MS, 290, 200, 0],
    ]);
    expect(state.threads.thr_b!.out).toBe(12);
    // Thread days too start with this growth.
    expect(state.threadDaysSince).toBe(state.outSince);
    expect(state.threads.thr_b!.days).toEqual([[Math.floor(NOW / DAY_MS) * DAY_MS, 200]]);
    // Its last turn before is kept for the top-threads estimate, through storage.
    expect(state.threads.thr_b!.lastBefore).toBe(NOW - 5 * HOUR_MS);
  });

  it("tokenThreads: most tokens first, with bb's title or its fallback, null when the read fails, read once", async () => {
    const threads = threeThreads();
    threads.extras.set("thr_a", { title: "  Fix the band  " });
    threads.extras.set("thr_b", { title: "", titleFallback: "Codex chat" });
    const { counter, logs } = setup(threads);
    await counter.backfill();
    const reads: string[] = [];
    threads.onGet = (id) => reads.push(id);
    const view = await counter.topThreads({ from: null, limit: 5 });
    expect(view.threads.map((t) => [t.threadId, t.providerId, t.title, t.all])).toEqual([
      ["thr_a", "claude-code", "Fix the band", 30_000],
      ["thr_b", "codex", "Codex chat", 5_000],
    ]);
    expect(view.daysSince).toBe(0);
    await counter.topThreads({ from: DAY_START, limit: 1 });
    expect(reads).toEqual(["thr_a", "thr_b"]);

    const failing = setup(threeThreads());
    await failing.counter.backfill();
    failing.threads.onGet = () => {
      throw new Error("gone: secret title");
    };
    expect((await failing.counter.topThreads({ from: null, limit: 1 })).threads[0]!.title).toBeNull();
    expect(failing.logs).toContain("warn token thread title skipped thr_a: Error");
    expect(logs.join("\n")).not.toContain("secret");
  });

  it("prices each thread's growth by its latest turn's model: the period's cost by provider and each thread's share (UF-26)", async () => {
    const threads = threeThreads();
    threads.turnModel.set("thr_a", "claude-opus-5-5");
    let enabled = true;
    const asked: string[] = [];
    const price = { input: 1e-6, output: 1e-5, cacheRead: 1e-7 };
    const kv = createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv;
    const storage = new Storage(kv);
    const counter = new TokenCounter({
      threads,
      projects: fakeProjects(),
      storage,
      invalidate: () => {},
      log: { info: () => {}, warn: () => {} },
      now: () => NOW,
      sleep: async () => undefined,
      costs: {
        enabled: async () => enabled,
        priceOf: async (model) => {
          asked.push(model);
          return price;
        },
      },
    });
    await counter.backfill();
    // thr_a: 30k all, 27k of them cache reads; thr_b (codex) has no turn model and stays unpriced.
    expect(asked).toEqual(["claude-opus-5-5"]);
    const usd = 3_000 * 1e-6 + 27_000 * 1e-7;
    const costs = await storage.costState();
    expect(costs.threads.thr_a).toBeCloseTo(usd);
    expect(costs.since).toBe(NOW);
    const days = await counter.days([DAY_START, DAY_START + 24 * HOUR_MS]);
    expect(days.costs).toEqual([{ providerId: "claude-code", sums: [expect.closeTo(usd)], before: 0 }]);
    expect(days.costSince).toBe(NOW);
    // The day costs began holds growth from before them: the thread's cost says from when it counts.
    expect((await counter.view("thr_a", DAY_START, DAY_START)).thread!.cost).toEqual({ usd: expect.closeTo(usd), since: NOW });
    expect((await counter.view("thr_b", DAY_START, DAY_START)).thread).not.toHaveProperty("cost");
    const top = await counter.topThreads({ from: null, limit: 5 });
    expect(top.threads.map((t) => [t.threadId, t.cost === undefined ? undefined : Math.round(t.cost * 1e6)])).toEqual([
      ["thr_a", Math.round(usd * 1e6)],
      ["thr_b", undefined],
    ]);
    // Off: nothing shown, nothing priced.
    enabled = false;
    expect((await counter.view("thr_a", DAY_START, DAY_START)).thread).not.toHaveProperty("cost");
    expect((await counter.days([DAY_START, DAY_START + 24 * HOUR_MS])).costs).toBeUndefined();
    expect((await counter.topThreads({ from: null, limit: 5 })).threads[0]!.cost).toBeUndefined();
  });

  describe("a model without a price yet", () => {
    const price = { input: 1e-6, output: 1e-5, cacheRead: 1e-7 };
    const priced = (threads: FakeThreads, prices: Record<string, typeof price>, kv = createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv) => {
      const storage = new Storage(kv);
      const costs = { enabled: async () => true, priceOf: async (model: string) => prices[model] ?? null };
      const counter = new TokenCounter({ threads, projects: fakeProjects(), storage, invalidate: () => {}, log: { info: () => {}, warn: () => {} }, now: () => NOW, sleep: async () => undefined, costs });
      return { counter, storage, kv, cost: async (id: string) => (await counter.view(id, DAY_START, DAY_START)).thread!.cost };
    };

    it("its growth waits, across a restart, and is booked once in its own hour when the price appears", async () => {
      const threads = threeThreads();
      threads.turnModel.set("thr_a", "new").set("thr_b", "known");
      const before = priced(threads, { known: price });
      await before.counter.onIdle("thr_a");
      await before.counter.onIdle("thr_b");
      expect(await before.cost("thr_a")).toBeUndefined();
      expect(await before.cost("thr_b")).toBeDefined();
      expect((await before.storage.costState()).unpriced).toHaveLength(1);

      // Another thread's turn is enough to book what waited.
      threads.tokenEvent("thr_b", NOW, total(6_000, 5_000));
      const after = priced(threads, { known: price, new: price }, before.kv);
      await after.counter.onIdle("thr_b");
      const usd = 3_000 * 1e-6 + 27_000 * 1e-7;
      expect((await after.cost("thr_a"))!.usd).toBeCloseTo(usd);
      const state = await after.storage.costState();
      expect(state.unpriced).toEqual([]);
      expect(state.hours["claude-code"]).toEqual([[Math.floor((NOW - HOUR_MS) / HOUR_MS) * HOUR_MS, expect.closeTo(usd)]]);
      threads.tokenEvent("thr_b", NOW + 1, total(7_000, 6_000));
      await after.counter.onIdle("thr_b");
      expect((await after.cost("thr_a"))!.usd).toBeCloseTo(usd);
    });
  });

  it("tokenThreads with windows: each provider's thread hours from its window start, the hours' start in the answer", async () => {
    const { counter } = setup(threeThreads());
    await counter.backfill();
    const all = await counter.topThreads({ from: null, limit: 5, windows: { "claude-code": 0, codex: 0 } });
    expect(all.threads.map((t) => [t.threadId, t.all])).toEqual([
      ["thr_a", 30_000],
      ["thr_b", 5_000],
    ]);
    expect(all.hoursSince).toBe(0);
    expect((await counter.topThreads({ from: null, limit: 5, windows: { codex: 0 } })).threads.map((t) => t.threadId)).toEqual(["thr_b"]);
    expect((await counter.topThreads({ from: null, limit: 5, windows: { "claude-code": NOW + HOUR_MS } })).threads).toEqual([]);
  });

  it("groupAutomationRuns: runs of one automation (same provider and title) merge into one row with the newest id and the run count", () => {
    const row = (threadId: string, all: number, updatedAt: number, providerId = "claude-code") => ({ threadId, providerId, all, updatedAt, estimated: false });
    const auto = (title: string | null) => ({ title, origin: "automations" });
    const rows = groupAutomationRuns([
      { row: row("thr_1", 500, 1), info: auto("Nightly digest") },
      { row: row("thr_2", 400, 5), info: { title: "Nightly digest", origin: null } },
      { row: row("thr_3", 300, 9), info: auto("Nightly digest") },
      { row: row("thr_4", 250, 7, "codex"), info: auto("Nightly digest") },
      { row: row("thr_5", 200, 3), info: auto(null) },
      { row: row("thr_6", 100, 2), info: auto(null) },
    ]);
    expect(rows.map((r) => [r.threadId, r.all, r.runs])).toEqual([
      ["thr_3", 800, 2],
      ["thr_2", 400, undefined],
      ["thr_4", 250, undefined],
      ["thr_5", 200, undefined],
      ["thr_6", 100, undefined],
    ]);
  });

  it("tokenProjects: thread sums by project with names, the personal project marked, unlisted threads under null; the index is cached", async () => {
    const threads = threeThreads();
    threads.projectOf.set("thr_a", "proj_hub").set("thr_b", "proj_personal");
    const { counter, projects, advance } = setup(threads);
    await counter.backfill();
    threads.listCalls.length = 0;
    const view = await counter.topProjects({ from: null });
    expect(view.projects).toEqual([
      { projectId: "proj_hub", name: "ai-hub", personal: false, providers: [{ providerId: "claude-code", all: 30_000, estimated: false, threads: 1 }], threads: 1 },
      { projectId: "proj_personal", name: "Personal", personal: true, providers: [{ providerId: "codex", all: 5_000, estimated: false, threads: 1 }], threads: 1 },
    ]);
    expect(projects.calls).toEqual([{ includePersonal: true }]);
    expect(threads.listCalls[0]).toMatchObject({ includeHidden: true });

    // A thread counted after the index was read waits for it under null for a minute, then the index is read again.
    threads.thread("thr_d", "claude-code", null).tokenEvent("thr_d", NOW, total(2_000));
    threads.projectOf.set("thr_d", "proj_hub");
    await counter.onIdle("thr_d");
    advance(30_000);
    expect((await counter.topProjects({ from: null })).projects.at(-1)).toMatchObject({ projectId: null, threads: 1 });
    expect(projects.calls).toHaveLength(1);
    advance(31_000);
    expect((await counter.topProjects({ from: null })).projects[0]).toMatchObject({ projectId: "proj_hub", threads: 2 });
    expect(projects.calls).toHaveLength(2);

    // After ten minutes it is read again anyway: bb no longer lists thr_b.
    threads.listed = ["thr_a", "thr_d"];
    advance(10 * 60_000);
    const later = await counter.topProjects({ from: null });
    expect(projects.calls).toHaveLength(3);
    expect(later.projects.map((p) => [p.projectId, p.name, p.threads])).toEqual([
      ["proj_hub", "ai-hub", 2],
      [null, null, 1],
    ]);
  });

  it("tokenProjects: an index that has every counted thread is not read again within ten minutes", async () => {
    const { counter, projects, advance } = setup(threeThreads());
    await counter.backfill();
    await counter.topProjects({ from: null });
    advance(9 * 60_000);
    await counter.topProjects({ from: null });
    expect(projects.calls).toHaveLength(1);
  });

  it("tokenProjectThreads: one project's threads before any cut, less hidden providers, each run by itself; titles come with the list (UF-46)", async () => {
    const threads = new FakeThreads();
    // 62 runs under the 60 leading rows of `tokenThreads`, then a bigger thread of another project.
    for (let i = 0; i < 62; i++) {
      threads.thread(`run_${i}`, "claude-code", null).tokenEvent(`run_${i}`, NOW, { totalTokens: 9_000 });
      threads.projectOf.set(`run_${i}`, "proj_hub");
      threads.extras.set(`run_${i}`, { title: "Daily report", originPluginId: "automations" });
    }
    for (let i = 0; i < 80; i++) threads.thread(`big_${i}`, "claude-code", null).tokenEvent(`big_${i}`, NOW, { totalTokens: 50_000 });
    threads.thread("cx", "codex", null).tokenEvent("cx", NOW, { totalTokens: 100_000 });
    threads.projectOf.set("cx", "proj_hub");
    threads.extras.set("cx", { title: null, titleFallback: "Export" });
    const { counter } = setup(threads);
    await counter.backfill();
    let gets = 0;
    threads.onGet = () => gets++;
    const all = await counter.projectThreads({ projectId: "proj_hub", from: null, limit: 5 });
    expect(all).toMatchObject({ count: 63, all: 658_000 });
    expect(all.threads.slice(0, 2)).toEqual([
      { threadId: "cx", providerId: "codex", title: "Export", all: 100_000, estimated: false, automated: false, listed: true },
      { threadId: "run_0", providerId: "claude-code", title: "Daily report", all: 9_000, estimated: false, automated: true, listed: true },
    ]);
    expect(all.threads).toHaveLength(5);
    const shown = await counter.projectThreads({ projectId: "proj_hub", from: null, limit: 200, hidden: ["codex"] });
    expect(shown).toMatchObject({ count: 62, all: 558_000 });
    expect(shown.threads).toHaveLength(62);
    // The row and its threads agree, also in a window and with a provider hidden.
    const row = (await counter.topProjects({ from: null, hidden: ["codex"] })).projects.find((p) => p.projectId === "proj_hub")!;
    expect(row).toMatchObject({ threads: 62, providers: [{ providerId: "claude-code", all: 558_000, threads: 62 }] });
    const windows = { codex: NOW - HOUR_MS };
    expect(await counter.projectThreads({ projectId: "proj_hub", from: null, limit: 5, windows })).toMatchObject({ count: 1, all: 100_000 });
    expect(await counter.topProjects({ from: null, windows })).toMatchObject({ projects: [{ projectId: "proj_hub", threads: 1 }], hoursSince: 0 });
    expect((await counter.projectThreads({ projectId: "proj_hub", from: NOW + DAY_MS, limit: 5 })).threads).toEqual([]);
    expect(gets).toBe(0);
  });

  it("tokenProjectThreads: threads bb no longer lists are under null, without a title", async () => {
    const threads = threeThreads();
    const { counter } = setup(threads);
    await counter.backfill();
    threads.listed = ["thr_b"];
    const gone = await counter.projectThreads({ projectId: null, from: null, limit: 5 });
    expect(gone.threads.filter((t) => !t.listed).map((t) => [t.threadId, t.title])).toEqual([["thr_a", null]]);
  });

  it("tokenProjects: a project bb does not list keeps its id with no name; a malformed answer lists none", async () => {
    const threads = threeThreads();
    threads.projectOf.set("thr_a", "proj_gone");
    const { counter, projects } = setup(threads);
    projects.set({ not: "a list" });
    await counter.backfill();
    const view = await counter.topProjects({ from: null });
    expect(view.projects.map((p) => [p.projectId, p.name, p.personal])).toEqual([
      ["proj_gone", null, false],
      [null, null, false],
    ]);
  });

  it("a new install's costs begin with the earlier threads it priced, and marks give dollars only for what is priced in full (#142)", async () => {
    const threads = new FakeThreads().thread("thr_old", "claude-code", null).thread("thr_new", "codex", null);
    threads.tokenEvent("thr_old", NOW - 3 * 24 * HOUR_MS, total(30_000, 27_000)).tokenEvent("thr_new", NOW - 5 * MIN_MS, total(5_000, 4_000));
    threads.turnModel.set("thr_old", "known").set("thr_new", "unlisted");
    const price = { input: 1e-6, output: 1e-5, cacheRead: 1e-7 };
    const storage = new Storage(createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv);
    let enabled = true;
    const deps = {
      threads,
      projects: fakeProjects(),
      storage,
      invalidate: () => {},
      log: { info: () => {}, warn: () => {} },
      now: () => NOW,
      sleep: async () => undefined,
      costs: { enabled: async () => enabled, priceOf: async (model: string) => {
        if (model === "broken") throw new Error("no table");
        return model === "known" ? price : null;
      } },
    };
    const counter = new TokenCounter(deps);
    await counter.backfill();
    const began = Math.floor((NOW - 3 * 24 * HOUR_MS) / HOUR_MS) * HOUR_MS;
    expect((await counter.days([began, NOW])).costSince).toBe(began);
    const usd = expect.closeTo(3_000 * 1e-6 + 27_000 * 1e-7);
    const marks = await counter.marks([NOW - 3 * 24 * HOUR_MS, began - HOUR_MS]);
    // Codex waits for a price; the second mark is from before costs began.
    expect(marks.providers.map((p) => [p.providerId, p.usd])).toEqual([
      ["claude-code", [usd, null]],
      ["codex", [null, null]],
    ]);
    // Growth while costs are off is never priced: once on again, its window has no dollars, after a restart too.
    threads.tokenEvent("thr_old", NOW - HOUR_MS, total(40_000, 30_000));
    enabled = false;
    await counter.onIdle("thr_old");
    enabled = true;
    for (const c of [counter, new TokenCounter(deps)]) {
      expect((await c.marks([NOW - 3 * 24 * HOUR_MS])).providers[0]).toMatchObject({ providerId: "claude-code", usd: [null] });
    }
    // The same after a failed price lookup.
    threads.thread("thr_pi", "pi", null).tokenEvent("thr_pi", NOW - 2 * HOUR_MS, total(1_000));
    threads.turnModel.set("thr_pi", "known");
    await counter.onIdle("thr_pi");
    const pi = async () => (await counter.marks([NOW - 24 * HOUR_MS])).providers.find((p) => p.providerId === "pi")!.usd;
    expect(await pi()).toEqual([expect.closeTo(1_000 * 1e-6)]);
    threads.turnModel.set("thr_pi", "broken");
    threads.tokenEvent("thr_pi", NOW - HOUR_MS, total(2_000));
    await counter.onIdle("thr_pi");
    expect(await pi()).toEqual([null]);
    // A ledger stored before the fix says costs began with the install; it is repaired when read.
    await storage.setCostState({ ...(await storage.costState()), since: NOW });
    expect((await new TokenCounter(deps).days([began, NOW])).costSince).toBe(began);
  });

  it("takes a window of every provider of a large install (UF-44)", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `acp-${i}`);
    const windows = Object.fromEntries(ids.map((id) => [id, NOW]));
    expect(usageForecastContract.tokenMarks.input.safeParse({ marks: ids.map(() => NOW) }).success).toBe(true);
    expect(usageForecastContract.tokenThreads.input.safeParse({ from: null, limit: 10, windows }).success).toBe(true);
    expect(usageForecastContract.tokenProjects.input.safeParse({ from: null, windows }).success).toBe(true);
  });

  it("tokenMarks: per provider the tokens from the hour of each mark, in mark order", async () => {
    const { counter } = setup(threeThreads());
    await counter.backfill();
    const view = await counter.marks([NOW - 3 * HOUR_MS, NOW - 50 * MIN_MS, NOW + HOUR_MS]);
    expect(view.backfillDone).toBe(true);
    expect(view.since).toBe(Math.floor((NOW - 2 * HOUR_MS) / HOUR_MS) * HOUR_MS);
    expect(view.providers).toEqual([
      { providerId: "claude-code", sums: [30_000, 20_000, 0], work: [3_000, 2_000, 0], usd: [null, null, null] },
      { providerId: "codex", sums: [5_000, 5_000, 0], work: [1_000, 1_000, 0], usd: [null, null, null] },
    ]);
  });
});
