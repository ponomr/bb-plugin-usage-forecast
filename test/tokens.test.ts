import { describe, expect, it } from "vitest";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import {
  addOldThread,
  applyEvents,
  byTokens,
  countedFrom,
  emptyTokenState,
  sumByBounds,
  withOutSince,
  formatTokenCount,
  projectSums,
  localPeriodStarts,
  sumSince,
  threadsValue,
  THREAD_DAYS,
  threadFirstDay,
  THREAD_HOURS_MS,
  threadWindowSums,
  threadSums,
  TOKEN_RETENTION_MS,
  tokenEventFromRow,
  tokenTotals,
  trimTokenState,
  type HourEntry,
  type ThreadEntry,
  type TokenEvent,
  type TokenState,
} from "../src/shared/tokens";
import { Storage } from "../src/server/storage";
import { DAY_MS, HOUR_MS, MIN_MS } from "../src/shared/windows";

const DAY = Date.UTC(2026, 10, 16);
const NOW = DAY + 13 * HOUR_MS;
const at = (h: number, m = 0) => DAY + h * HOUR_MS + m * MIN_MS;
const ref = (threadId = "thr_a", providerId = "claude-code", createdAt: number | null = DAY) => ({ threadId, providerId, createdAt });
/** An event whose `all` and `work` are the same (no cache reads). */
const ev = (seq: number, all: number, time: number, work = all, out = 0): TokenEvent => ({ seq, at: time, work, all, out });
const hoursOf = (state: TokenState, providerId = "claude-code") => state.hours[providerId] ?? [];

const topThreads = (state: Parameters<typeof threadSums>[0], from: number | null, limit: number) => byTokens(threadSums(state, from)).slice(0, limit);

describe("tokenTotals (R1)", () => {
  it("AE1: Claude Code leaves cache reads out of work", () => {
    expect(tokenTotals({ totalTokens: 144_636, cacheReadInputTokens: 144_015 })).toEqual({ work: 621, all: 144_636, out: 0 });
  });

  it("AE1: Codex uses cacheReadInputTokens over cachedInputTokens", () => {
    const total = { totalTokens: 130_671, inputTokens: 130_343, cachedInputTokens: 1, cacheReadInputTokens: 130_048, outputTokens: 328 };
    expect(tokenTotals(total)).toEqual({ work: 623, all: 130_671, out: 328 });
  });

  it("falls back to cachedInputTokens without cacheReadInputTokens", () => {
    expect(tokenTotals({ totalTokens: 1000, cachedInputTokens: 900 })).toEqual({ work: 100, all: 1000, out: 0 });
  });

  it("counts everything as work without any cache field, and never goes below 0", () => {
    expect(tokenTotals({ totalTokens: 500 })).toEqual({ work: 500, all: 500, out: 0 });
    expect(tokenTotals({ totalTokens: 500, cacheReadInputTokens: 900 })).toEqual({ work: 0, all: 500, out: 0 });
  });

  it("ignores a total with a missing or non-numeric totalTokens", () => {
    expect(tokenTotals(null)).toBeNull();
    expect(tokenTotals({})).toBeNull();
    expect(tokenTotals({ totalTokens: "12" })).toBeNull();
    expect(tokenTotals({ totalTokens: Number.NaN })).toBeNull();
    expect(tokenTotals({ totalTokens: -1 })).toBeNull();
    // A non-numeric cache field is treated as absent.
    expect(tokenTotals({ totalTokens: 10, cacheReadInputTokens: "x" })).toEqual({ work: 10, all: 10, out: 0 });
  });

  it("reads a thread event row", () => {
    const row = { seq: 7, createdAt: at(10), type: "thread/tokenUsage/updated", data: { tokenUsage: { total: { totalTokens: 50, cacheReadInputTokens: 20 } } } };
    expect(tokenEventFromRow(row)).toEqual({ seq: 7, at: at(10), work: 30, all: 50, out: 0 });
    const withLast = { ...row, data: { tokenUsage: { ...row.data.tokenUsage, last: { totalTokens: 15 } } } };
    expect(tokenEventFromRow(withLast)).toEqual({ seq: 7, at: at(10), work: 30, all: 50, out: 0, last: 15 });
    expect(tokenEventFromRow({ ...row, seq: "7" })).toBeNull();
    expect(tokenEventFromRow({ ...row, data: {} })).toBeNull();
  });
});

describe("applyEvents (R2–R4)", () => {
  it("AE2: growth lands in the hour of each event, and a second feed changes nothing", () => {
    const events = [ev(1, 100, at(10, 5)), ev(2, 250, at(10, 40)), ev(3, 250, at(10, 41)), ev(4, 400, at(12, 10))];
    const first = applyEvents(emptyTokenState(), ref(), events, NOW);
    expect(first.counted).toBe(true);
    expect(hoursOf(first.state)).toEqual([
      [at(10), 250, 250, 0],
      [at(12), 150, 150, 0],
    ]);
    const again = applyEvents(first.state, ref(), events, NOW);
    expect(again.counted).toBe(false);
    expect(again.state.hours).toEqual(first.state.hours);
    expect(again.state.threads).toEqual(first.state.threads);
  });

  it("sorts events by sequence before use", () => {
    const events = [ev(4, 400, at(12, 10)), ev(1, 100, at(10, 5)), ev(2, 250, at(10, 40))];
    expect(hoursOf(applyEvents(emptyTokenState(), ref(), events, NOW).state)).toEqual([
      [at(10), 250, 250, 0],
      [at(12), 150, 150, 0],
    ]);
  });

  it("an event at or below the remembered sequence is skipped", () => {
    const one = applyEvents(emptyTokenState(), ref(), [ev(5, 400, at(10))], NOW).state;
    const old = applyEvents(one, ref(), [ev(3, 100, at(9))], NOW);
    expect(old.counted).toBe(false);
    expect(old.state.threads.thr_a!.all).toBe(400);
  });

  it("an event equal to the remembered value changes no bucket", () => {
    const one = applyEvents(emptyTokenState(), ref(), [ev(1, 400, at(10))], NOW).state;
    const same = applyEvents(one, ref(), [ev(2, 400, at(11))], NOW);
    expect(same.counted).toBe(false);
    expect(same.state.hours).toEqual(one.hours);
    expect(same.state.threads.thr_a!.seq).toBe(2);
  });

  it("AE3 (adapted): a lower total is a restarted counter and counts in full", () => {
    // Claude Code's total restarts with each runtime run (docs/host-facts.md «Token usage»).
    const one = applyEvents(emptyTokenState(), ref(), [ev(1, 400, at(10))], NOW).state;
    const drop = applyEvents(one, ref(), [ev(2, 120, at(11))], NOW).state;
    expect(drop.threads.thr_a!.all).toBe(120);
    expect(hoursOf(drop)).toEqual([
      [at(10), 400, 400, 0],
      [at(11), 120, 120, 0],
    ]);
    const next = applyEvents(drop, ref(), [ev(3, 200, at(12))], NOW).state;
    expect(hoursOf(next).at(-1)).toEqual([at(12), 80, 80, 0]);
    // The thread's own total runs across the restart.
    expect(next.threads.thr_a).toMatchObject({ all: 200, sumAll: 600 });
  });

  it("a restarted counter already past the remembered total counts in full (UF-41)", () => {
    const one = applyEvents(emptyTokenState(), ref(), [{ ...ev(1, 400, at(10), 300, 20), last: 400 }], NOW).state;
    // One turn of a new run: the counter stood at 0 before it.
    const run = applyEvents(one, ref(), [{ ...ev(2, 1000, at(11), 700, 50), last: 1000 }], NOW);
    expect(run.growth).toEqual({ work: 700, all: 1000, out: 50, at: at(11) });
    expect(run.state.threads.thr_a).toMatchObject({ all: 1000, sumWork: 1000, sumAll: 1400 });
    // A run whose first turn was missed: the counter stood at 300, still below 1000.
    const missed = applyEvents(run.state, ref(), [{ ...ev(3, 1500, at(12)), last: 1200 }], NOW);
    expect(missed.growth?.all).toBe(1500);
  });

  it("a counter that went on counts only its growth, also with missed turns or a repeated reading", () => {
    const one = applyEvents(emptyTokenState(), ref(), [{ ...ev(1, 400, at(10)), last: 400 }], NOW).state;
    expect(applyEvents(one, ref(), [{ ...ev(2, 1000, at(11)), last: 600 }], NOW).growth?.all).toBe(600);
    expect(applyEvents(one, ref(), [{ ...ev(3, 1000, at(11)), last: 100 }], NOW).growth?.all).toBe(600);
    expect(applyEvents(one, ref(), [{ ...ev(2, 400, at(11)), last: 400 }], NOW).counted).toBe(false);
  });

  it("Codex's last does not mark a restart: its total never restarts", () => {
    const codex = ref("thr_a", "codex");
    const one = applyEvents(emptyTokenState(), codex, [{ ...ev(1, 400, at(10)), last: 400 }], NOW).state;
    expect(applyEvents(one, codex, [{ ...ev(2, 450, at(11)), last: 200 }], NOW).growth?.all).toBe(50);
  });

  it("keeps work and all apart", () => {
    const state = applyEvents(emptyTokenState(), ref(), [ev(1, 1000, at(10), 100), ev(2, 3000, at(11), 150)], NOW).state;
    expect(hoursOf(state)).toEqual([
      [at(10), 100, 1000, 0],
      [at(11), 50, 2000, 0],
    ]);
    expect(sumSince(state.hours, "claude-code", DAY)).toEqual({ work: 150, all: 3000 });
  });

  it("hours older than 40 days advance the remembered value and create no bucket", () => {
    const old = NOW - TOKEN_RETENTION_MS - HOUR_MS;
    const result = applyEvents(emptyTokenState(), ref("thr_a", "codex", old - DAY_MS), [ev(1, 500, old), ev(2, 700, at(10))], NOW);
    expect(hoursOf(result.state, "codex")).toEqual([[at(10), 200, 200, 0]]);
    expect(result.state.threads.thr_a).toMatchObject({ all: 700, updatedAt: at(10) });
  });

  it("a thread aged out of the table and met again adds nothing for its earlier total, and counts later events once", () => {
    const old = NOW - TOKEN_RETENTION_MS - DAY_MS;
    const aged = applyEvents(emptyTokenState(), ref("thr_old", "codex", old - DAY_MS), [ev(1, 5000, old)], NOW).state;
    expect(aged.threads.thr_old).toBeUndefined();
    expect(aged.evictedBefore).toBe(old);
    // bb keeps one event per thread: the newest one carries the old total too.
    const back = applyEvents(aged, ref("thr_old", "codex", old - DAY_MS), [ev(9, 5600, at(10))], NOW);
    expect(back.counted).toBe(false);
    const later = applyEvents(back.state, ref("thr_old", "codex", old - DAY_MS), [ev(10, 5900, at(11)), ev(10, 5900, at(11))], NOW).state;
    expect(hoursOf(later, "codex")).toEqual([[at(11), 300, 300, 0]]);
  });

  it("a thread created after the last drop counts in full", () => {
    const state: TokenState = { ...emptyTokenState(), evictedBefore: at(1) };
    const result = applyEvents(state, ref("thr_new", "codex", at(2)), [ev(1, 300, at(10))], NOW);
    expect(hoursOf(result.state, "codex")).toEqual([[at(10), 300, 300, 0]]);
  });

  it("with an unknown creation time and a past drop, the first event is a baseline", () => {
    const state: TokenState = { ...emptyTokenState(), evictedBefore: at(1) };
    const result = applyEvents(state, ref("thr_x", "codex", null), [ev(1, 300, at(10)), ev(2, 350, at(11))], NOW);
    expect(hoursOf(result.state, "codex")).toEqual([[at(11), 50, 50, 0]]);
  });

  it("reports the counted growth at the newest counted event, and none for a baseline", () => {
    const first = applyEvents(emptyTokenState(), ref(), [ev(1, 1_000, at(1), 800, 50)], NOW);
    expect(first.growth).toEqual({ work: 800, all: 1_000, out: 50, at: at(1) });
    const more = applyEvents(first.state, ref(), [ev(2, 1_500, at(2), 1_100, 80), ev(3, 1_600, at(3), 1_150, 90)], NOW);
    expect(more.growth).toEqual({ work: 350, all: 600, out: 40, at: at(3) });
    const dropped: TokenState = { ...emptyTokenState(), evictedBefore: at(5) };
    expect(applyEvents(dropped, ref("thr_b", "claude-code", null), [ev(1, 100, at(4))], NOW).growth).toBeNull();
  });

  it("returns the same state for no usable event", () => {
    const state = emptyTokenState();
    expect(applyEvents(state, ref(), [], NOW)).toEqual({ state, counted: false, growth: null });
  });
});

describe("trims (R6)", () => {
  it("AE8: 4 000 hours and 500 threads, 100 of them older than 40 days", () => {
    const hours: HourEntry[] = Array.from({ length: 4000 }, (_, i) => [hourOf(NOW - (3999 - i) * HOUR_MS), 10, 100, 0]);
    const threads: Record<string, ThreadEntry> = {};
    for (let i = 0; i < 500; i++) {
      const updatedAt = i < 100 ? NOW - TOKEN_RETENTION_MS - (i + 1) * HOUR_MS : NOW - i * MIN_MS;
      threads[`thr_${i}`] = { providerId: "claude-code", work: 1, all: 2, out: 0, sumWork: 1, sumAll: 2, updatedAt, seq: i, days: [] };
    }
    const state = trimTokenState({ ...emptyTokenState(), hours: { "claude-code": hours }, threads }, NOW);
    const kept = state.hours["claude-code"]!;
    // 40 days of whole hours plus the current one.
    expect(kept.length).toBeLessThanOrEqual(40 * 24 + 1);
    expect(kept[0]![0]).toBeGreaterThan(NOW - TOKEN_RETENTION_MS - HOUR_MS);
    expect(Object.keys(state.threads)).toHaveLength(400);
    expect(state.threads.thr_99).toBeUndefined();
    expect(state.threads.thr_100).toBeDefined();
    expect(state.evictedBefore).toBe(NOW - TOKEN_RETENTION_MS - HOUR_MS);
    expect(bytes(state.hours)).toBeLessThan(256 * 1024);
    expect(bytes(threadsValue(state))).toBeLessThan(256 * 1024);
  });

  it("AE8: a table over the byte limit drops the oldest threads and stores their latest updatedAt", () => {
    let state = emptyTokenState();
    for (let i = 0; i < 40; i++) {
      state = applyEvents(state, ref(`thr_${i}`, "codex", at(0)), [ev(1, 100, at(1) + i * MIN_MS)], NOW, 2000).state;
    }
    const kept = Object.keys(state.threads);
    expect(bytes(threadsValue(state))).toBeLessThanOrEqual(2000);
    expect(kept.length).toBeLessThan(40);
    expect(kept).toContain("thr_39");
    const dropped = Array.from({ length: 40 }, (_, i) => `thr_${i}`).filter((id) => !kept.includes(id));
    const latestDropped = Math.max(...dropped.map((id) => at(1) + Number(id.slice(4)) * MIN_MS));
    expect(state.evictedBefore).toBe(latestDropped);

    // A dropped thread that reports again adds only the growth after evictedBefore.
    const id = dropped[0]!;
    const before = sumSince(state.hours, "codex", DAY).all;
    const back = applyEvents(state, ref(id, "codex", at(0)), [ev(1, 100, at(1)), ev(2, 160, at(5))], NOW, 2000).state;
    expect(sumSince(back.hours, "codex", DAY).all).toBe(before + 60);
  });

  it("evictedBefore only moves forward", () => {
    const state: TokenState = {
      ...emptyTokenState(),
      evictedBefore: at(12),
      threads: { thr_a: { providerId: "codex", work: 1, all: 1, out: 0, sumWork: 1, sumAll: 1, updatedAt: NOW - TOKEN_RETENTION_MS - DAY_MS, seq: 1, days: [] } },
    };
    expect(trimTokenState(state, NOW).evictedBefore).toBe(at(12));
  });

  it("drops the oldest hours across providers when the hours value is too large", () => {
    const list = (n: number): HourEntry[] => Array.from({ length: n }, (_, i) => [NOW - (n - i) * HOUR_MS, 1, 1, 0]);
    const state = trimTokenState({ ...emptyTokenState(), hours: { a: list(300), b: list(300) } }, NOW, 4000);
    expect(bytes(state.hours)).toBeLessThanOrEqual(4000);
    expect(state.hours.a!.at(-1)).toEqual([NOW - HOUR_MS, 1, 1, 0]);
  });
});

describe("sums (R7)", () => {
  it("AE6: UTC+4 at 16 Nov 01:30 local sums from 15 Nov 20:00 UTC and from 31 Oct 20:00 UTC", () => {
    const hours = {
      codex: [
        [Date.UTC(2026, 9, 31, 19), 1, 1, 0],
        [Date.UTC(2026, 9, 31, 20), 10, 10, 0],
        [Date.UTC(2026, 10, 15, 19), 100, 100, 0],
        [Date.UTC(2026, 10, 15, 20), 1000, 1000, 0],
      ] as HourEntry[],
    };
    // Local midnights at UTC+4, as the app would send them.
    const dayStart = Date.UTC(2026, 10, 15, 20);
    const monthStart = Date.UTC(2026, 9, 31, 20);
    expect(sumSince(hours, "codex", dayStart)).toEqual({ work: 1000, all: 1000 });
    expect(sumSince(hours, "codex", monthStart)).toEqual({ work: 1110, all: 1110 });
    expect(sumSince(hours, "claude-code", monthStart)).toEqual({ work: 0, all: 0 });
  });

  it("a half-hour offset rounds down to the UTC hour bucket", () => {
    const hours = { codex: [[Date.UTC(2026, 10, 15, 20), 5, 5, 0]] as HourEntry[] };
    expect(sumSince(hours, "codex", Date.UTC(2026, 10, 15, 20, 30))).toEqual({ work: 5, all: 5 });
  });

  it("local period starts are local midnights", () => {
    const now = new Date(2026, 10, 16, 1, 30).getTime();
    expect(localPeriodStarts(now)).toEqual({
      dayStart: new Date(2026, 10, 16).getTime(),
      monthStart: new Date(2026, 10, 1).getTime(),
    });
  });
});

describe("output tokens", () => {
  it("reads outputTokens, capped at the total", () => {
    expect(tokenTotals({ totalTokens: 905_207, cacheReadInputTokens: 819_840, outputTokens: 3_645 })).toEqual({ work: 85_367, all: 905_207, out: 3_645 });
    expect(tokenTotals({ totalTokens: 10, outputTokens: 50 })).toEqual({ work: 10, all: 10, out: 10 });
  });

  it("adds output growth to the hour and remembers it per thread", () => {
    const state = applyEvents(emptyTokenState(), ref(), [ev(1, 1000, at(10), 1000, 40), ev(2, 3000, at(11), 3000, 100)], NOW).state;
    expect(hoursOf(state)).toEqual([
      [at(10), 1000, 1000, 40],
      [at(11), 2000, 2000, 60],
    ]);
    expect(state.threads.thr_a!.out).toBe(100);
  });

  it("a restarted counter counts its output in full", () => {
    const one = applyEvents(emptyTokenState(), ref(), [ev(1, 400, at(10), 400, 30)], NOW).state;
    expect(hoursOf(applyEvents(one, ref(), [ev(2, 120, at(11), 120, 9)], NOW).state).at(-1)).toEqual([at(11), 120, 120, 9]);
  });

  it("a thread stored before output was counted adds no output on its next growth, then counts it", () => {
    const old: TokenState = {
      ...emptyTokenState(),
      outSince: at(9),
      threads: { thr_a: { providerId: "claude-code", work: 100, all: 100, out: null, sumWork: 100, sumAll: 100, updatedAt: at(8), seq: 1, days: [] } },
    };
    const next = applyEvents(old, ref(), [ev(2, 300, at(10), 300, 20)], NOW).state;
    expect(hoursOf(next)).toEqual([[at(10), 200, 200, 0]]);
    expect(hoursOf(applyEvents(next, ref(), [ev(3, 400, at(11), 400, 35)], NOW).state).at(-1)).toEqual([at(11), 100, 100, 15]);
  });

  it("outSince: 0 for a state without buckets, else the next hour; kept once set", () => {
    expect(withOutSince(emptyTokenState(), at(10, 30)).outSince).toBe(0);
    const counted: TokenState = { ...emptyTokenState(), hours: { codex: [[at(9), 1, 1, 0]] } };
    expect(withOutSince(counted, at(10, 30)).outSince).toBe(at(11));
    expect(withOutSince({ ...counted, outSince: at(3) }, at(10, 30)).outSince).toBe(at(3));
    expect(applyEvents(counted, ref(), [ev(1, 5, at(10))], NOW).state.outSince).toBe(hourOf(NOW) + HOUR_MS);
  });
});

describe("thread days and top threads", () => {
  it("adds counted growth to the thread's UTC day and keeps the last 32 days", () => {
    const old = DAY - 40 * DAY_MS;
    let state = applyEvents(emptyTokenState(), ref("thr_a", "claude-code", null), [ev(1, 100, at(1))], NOW).state;
    state = applyEvents(state, ref("thr_a", "claude-code", null), [ev(2, 150, at(2)), ev(3, 400, at(26))], at(27)).state;
    expect(state.threads.thr_a!.days).toEqual([
      [DAY, 150],
      [DAY + DAY_MS, 250],
    ]);
    // A day older than the kept ones is dropped on the next growth.
    const stale: TokenState = { ...state, threads: { thr_a: { ...state.threads.thr_a!, days: [[old, 7], ...state.threads.thr_a!.days] } } };
    const next = applyEvents(stale, ref("thr_a", "claude-code", null), [ev(4, 500, at(28))], at(28)).state;
    expect(next.threads.thr_a!.days).toEqual([
      [DAY, 150],
      [DAY + DAY_MS, 350],
    ]);
    expect(DAY + DAY_MS - (THREAD_DAYS - 1) * DAY_MS).toBeGreaterThan(old);
  });

  it("adds counted growth to the thread's UTC hour and keeps the last 8 days of hours", () => {
    let state = applyEvents(emptyTokenState(), ref("thr_a", "claude-code", null), [ev(1, 100, at(1))], NOW).state;
    state = applyEvents(state, ref("thr_a", "claude-code", null), [ev(2, 150, at(1, 30)), ev(3, 400, at(3))], NOW).state;
    expect(state.threads.thr_a!.hours).toEqual([
      [at(1), 150],
      [at(3), 250],
    ]);
    const later = at(1) + THREAD_HOURS_MS + HOUR_MS;
    const next = applyEvents(state, ref("thr_a", "claude-code", null), [ev(4, 500, later)], later).state;
    expect(next.threads.thr_a!.hours).toEqual([
      [at(3), 250],
      [hourOf(later), 100],
    ]);
  });

  it("threadWindowSums: each thread's hours from its provider's window start, estimated while the hours began later", () => {
    const entry = (providerId: string, hours: Array<[number, number]>): ThreadEntry => ({
      providerId,
      work: 0,
      all: 0,
      out: 0,
      sumWork: 0,
      sumAll: 0,
      updatedAt: at(12),
      seq: 1,
      days: [],
      hours,
    });
    const threads = {
      a: entry("claude-code", [[at(1), 100], [at(9), 50]]),
      b: entry("codex", [[at(2), 70]]),
      c: entry("claude-code", [[at(2), 10]]),
      d: entry("grok", [[at(10), 5]]),
    };
    const rows = threadWindowSums({ threads, threadHoursSince: 0 }, { "claude-code": at(8, 30), codex: at(0) });
    expect(rows.map((r) => [r.threadId, r.all, r.estimated])).toEqual([
      ["a", 50, false],
      ["b", 70, false],
    ]);
    expect(threadWindowSums({ threads, threadHoursSince: at(5) }, { codex: at(0) })[0]!.estimated).toBe(true);
    expect(threadWindowSums({ threads, threadHoursSince: null }, { codex: at(6) })[0]).toBeUndefined();
  });

  it("a first event that is only a baseline adds no day, and neither does an unchanged total", () => {
    const dropped: TokenState = { ...emptyTokenState(), evictedBefore: at(5) };
    const base = applyEvents(dropped, ref("thr_a", "claude-code", null), [ev(1, 100, at(4))], NOW).state;
    expect(base.threads.thr_a!.days).toEqual([]);
    const same = applyEvents(base, ref("thr_a", "claude-code", null), [ev(2, 100, at(6))], NOW).state;
    expect(same.threads.thr_a!.days).toEqual([]);
  });

  it("topThreads: by period days (a day counts by its noon) or by the whole sum, most first, ties newest first", () => {
    const entry = (providerId: string, sumAll: number, updatedAt: number, days: Array<[number, number]>): ThreadEntry => ({
      providerId,
      work: 0,
      all: 0,
      out: 0,
      sumWork: 0,
      sumAll,
      updatedAt,
      seq: 1,
      days,
    });
    const state = {
      threadDaysSince: 0,
      threads: {
        a: entry("claude-code", 1_000, at(5), [[DAY - DAY_MS, 900], [DAY, 100]]),
        b: entry("codex", 300, at(6), [[DAY, 300]]),
        c: entry("codex", 300, at(4), [[DAY, 300]]),
        d: entry("codex", 50, at(3), []),
      },
    };
    expect(topThreads(state, null, 10).map((t) => [t.threadId, t.all])).toEqual([["a", 1_000], ["b", 300], ["c", 300], ["d", 50]]);
    // From local midnight at UTC+4 (20:00 UTC the day before): yesterday's noon is before it.
    expect(topThreads(state, DAY - 4 * HOUR_MS, 2)).toEqual([
      { threadId: "b", providerId: "codex", all: 300, updatedAt: at(6), estimated: false },
      { threadId: "c", providerId: "codex", all: 300, updatedAt: at(4), estimated: false },
    ]);
    expect(topThreads(state, DAY - DAY_MS, 10).map((t) => [t.threadId, t.all])).toEqual([["a", 1_000], ["b", 300], ["c", 300]]);
  });

  it("topThreads estimate: a period from before the thread days adds the earlier growth of threads whose last turn before falls in it", () => {
    const since = at(17);
    const entry = (sumAll: number, updatedAt: number, days: Array<[number, number]>, lastBefore?: number): ThreadEntry => ({
      providerId: "claude-code",
      work: 0,
      all: 0,
      out: 0,
      sumWork: 0,
      sumAll,
      updatedAt,
      seq: 1,
      days,
      ...(lastBefore === undefined ? {} : { lastBefore }),
    });
    const state = {
      threadDaysSince: since,
      threads: {
        // Last turn before at 03:00, then 100 counted by day.
        recent: entry(1_100, at(18), [[DAY, 100]], at(3)),
        // Untouched since the upgrade: its last turn is its updatedAt, 10 days back.
        old: entry(5_000, DAY - 10 * DAY_MS, []),
        // Turned after the upgrade before lastBefore was kept: counted as recent.
        unknown: entry(400, at(18), [[DAY, 50]]),
        fresh: entry(70, at(19), [[DAY, 70]]),
      },
    };
    const today = DAY - 4 * HOUR_MS;
    expect(topThreads(state, today, 10).map((t) => [t.threadId, t.all, t.estimated])).toEqual([
      ["recent", 1_100, true],
      ["unknown", 400, true],
      ["fresh", 70, false],
    ]);
    expect(topThreads(state, DAY - 30 * DAY_MS, 10).map((t) => [t.threadId, t.all])).toEqual([
      ["old", 5_000],
      ["recent", 1_100],
      ["unknown", 400],
      ["fresh", 70],
    ]);
    // From the thread days on, nothing is estimated.
    expect(topThreads(state, at(20), 10).every((t) => !t.estimated)).toBe(true);
  });

  it("projectSums: thread rows summed by project and provider, unlisted threads under null, most first", () => {
    const row = (threadId: string, providerId: string, all: number, estimated = false) => ({ threadId, providerId, all, updatedAt: 0, estimated });
    const projectOf = (id: string) => ({ a: "p1", b: "p1", c: "p2", d: "p1" })[id] ?? null;
    const rows = [row("a", "claude-code", 100), row("b", "codex", 30, true), row("c", "claude-code", 200), row("d", "claude-code", 50), row("x", "codex", 5)];
    expect(projectSums(rows, projectOf)).toEqual([
      { projectId: "p2", providers: [{ providerId: "claude-code", all: 200, estimated: false, threads: 1 }], threads: 1 },
      {
        projectId: "p1",
        providers: [
          { providerId: "claude-code", all: 150, estimated: false, threads: 2 },
          { providerId: "codex", all: 30, estimated: true, threads: 1 },
        ],
        threads: 3,
      },
      { projectId: null, providers: [{ providerId: "codex", all: 5, estimated: false, threads: 1 }], threads: 1 },
    ]);
    expect(projectSums([], projectOf)).toEqual([]);
  });

  it("firstDay: kept once the thread's days drop the day it began, and only when that day is known (UF-40)", async () => {
    const turn = (state: TokenState, seq: number, day: number) => applyEvents(state, ref(), [ev(seq, seq * 10, DAY + day * DAY_MS)], DAY + day * DAY_MS).state;
    let state = turn(turn(emptyTokenState(), 1, 0), 2, THREAD_DAYS - 1);
    expect(state.threads.thr_a).not.toHaveProperty("firstDay");
    expect(threadFirstDay(state.threads.thr_a!)).toBe(DAY);
    // Two more turns past the kept days: the first drops the day, the second keeps what the first noted.
    state = turn(turn(state, 3, THREAD_DAYS), 4, 3 * THREAD_DAYS);
    expect(state.threads.thr_a!.days).toHaveLength(1);
    expect(state.threads.thr_a!.firstDay).toBe(DAY);
    const storage = new Storage(createFakePluginHost({ pluginId: "usage-forecast" }).bb.storage.kv);
    await storage.setTokenThreads(state);
    expect((await storage.tokenState()).threads.thr_a!.firstDay).toBe(DAY);

    // An entry with tokens in no day (from before days were kept) stays unknown.
    const partial = turn(emptyTokenState(), 1, 0);
    partial.threads.thr_a!.sumAll += 1;
    expect(turn(partial, 2, THREAD_DAYS).threads.thr_a).not.toHaveProperty("firstDay");
    expect(threadFirstDay(partial.threads.thr_a!)).toBeUndefined();
  });

  it("lastBefore: the first turn after the thread days began keeps the one before", () => {
    const before = applyEvents(emptyTokenState(), ref(), [ev(1, 100, at(2))], at(2)).state;
    const upgraded: TokenState = { ...before, threadDaysSince: at(5) };
    const after = applyEvents(upgraded, ref(), [ev(2, 150, at(6))], at(6)).state;
    expect(after.threads.thr_a!.lastBefore).toBe(at(2));
    const later = applyEvents(after, ref(), [ev(3, 180, at(8))], at(8)).state;
    expect(later.threads.thr_a!.lastBefore).toBe(at(2));
    // A thread first seen after the thread days began has none.
    expect(applyEvents(upgraded, ref("thr_b"), [ev(1, 10, at(6))], at(6)).state.threads.thr_b!.lastBefore).toBeUndefined();
  });

  it("threadDaysSince: 0 with no buckets, else the next hour; set for an older state with outSince", () => {
    expect(withOutSince(emptyTokenState(), at(10, 30)).threadDaysSince).toBe(0);
    const counted: TokenState = { ...emptyTokenState(), hours: { codex: [[at(9), 1, 1, 0]] }, outSince: at(3) };
    const next = withOutSince(counted, at(10, 30));
    expect([next.outSince, next.threadDaysSince]).toEqual([at(3), at(11)]);
    expect(withOutSince(next, at(15))).toBe(next);
    expect(threadsValue(next).threadDaysSince).toBe(at(11));
  });
});

describe("days", () => {
  const utcDay = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;

  it("hours past the retention fold into their UTC day instead of being dropped", () => {
    const old = NOW - TOKEN_RETENTION_MS - 2 * DAY_MS;
    const hours = { codex: [[hourOf(old), 10, 100, 1], [hourOf(old) + HOUR_MS, 5, 50, 2], [at(10), 1, 1, 0]] as HourEntry[] };
    const state = trimTokenState({ ...emptyTokenState(), hours }, NOW);
    expect(state.hours.codex).toEqual([[at(10), 1, 1, 0]]);
    // Both hours fall in one UTC day unless the first is the day's last hour.
    const days = state.days.codex!;
    expect(days.reduce((sum, d) => sum + d[2], 0)).toBe(150);
    expect(days[0]![0]).toBe(utcDay(hourOf(old)));
  });

  it("keeps the days object when no hour moves", () => {
    const days = { codex: [[utcDay(NOW - 50 * DAY_MS), 1, 1, 0]] as HourEntry[] };
    const state = { ...emptyTokenState(), hours: { codex: [[at(10), 1, 1, 0]] as HourEntry[] }, days };
    expect(trimTokenState(state, NOW).days).toBe(days);
  });

  it("hours moved by size go to days too, and days drop their oldest past the byte bound", () => {
    const list = (n: number): HourEntry[] => Array.from({ length: n }, (_, i) => [NOW - (n - i) * HOUR_MS, 1, 1, 0]);
    const state = trimTokenState({ ...emptyTokenState(), hours: { a: list(300) } }, NOW, 4000);
    const moved = 300 - state.hours.a!.length;
    expect(moved).toBeGreaterThan(0);
    expect(state.days.a!.reduce((sum, d) => sum + d[2], 0)).toBe(moved);

    const manyDays: HourEntry[] = Array.from({ length: 400 }, (_, i) => [utcDay(NOW) - (400 - i) * DAY_MS, 1, 1, 0]);
    const old = addOldThread({ ...emptyTokenState(), days: { a: manyDays } }, "a", ev(1, 5, NOW - 500 * DAY_MS), 3000);
    expect(bytes(old.days)).toBeLessThanOrEqual(3000);
    expect(old.days.a!.at(-1)![0]).toBe(utcDay(NOW) - DAY_MS);
  });

  it("countedFrom: the earliest bucket start across hours and days", () => {
    expect(countedFrom(emptyTokenState())).toBeNull();
    expect(countedFrom({ hours: { a: [[at(10), 1, 1, 0]] }, days: { b: [[DAY - 3 * DAY_MS, 1, 1, 0]] } })).toBe(DAY - 3 * DAY_MS);
  });

  it("addOldThread: the whole total to the event's day; a later turn counts from that total", () => {
    const old = NOW - 60 * DAY_MS;
    const state = addOldThread(emptyTokenState(), "codex", ev(9, 5000, old, 800, 70));
    expect(state.days.codex).toEqual([[utcDay(old), 800, 5000, 70]]);
    expect(state.threads).toEqual({});
    expect(state.evictedBefore).toBe(old);
    // The thread resumes: its first newer event is a baseline, the next one grows.
    const back = applyEvents(state, ref("thr_old", "codex", old - DAY_MS), [ev(10, 5600, at(10), 900, 80)], NOW).state;
    expect(back.hours.codex).toBeUndefined();
    const later = applyEvents(back, ref("thr_old", "codex", old - DAY_MS), [ev(11, 5900, at(11), 1000, 90)], NOW).state;
    expect(later.hours.codex).toEqual([[at(11), 100, 300, 10]]);
  });

  it("sumByBounds: hours by their start, days by their noon, the rest before, nothing after the last bound", () => {
    const b0 = DAY - DAY_MS;
    const bounds = [b0, DAY, DAY + DAY_MS];
    const state = {
      hours: {
        codex: [[b0 + HOUR_MS, 1, 10, 1], [DAY + 5 * HOUR_MS, 2, 20, 2], [DAY + DAY_MS, 9, 90, 9]] as HourEntry[],
        idle: [] as HourEntry[],
      },
      days: { codex: [[b0 - 3 * DAY_MS, 4, 40, 4], [b0, 8, 80, 8]] as HourEntry[] },
    };
    expect(sumByBounds(state, bounds)).toEqual([
      { providerId: "codex", days: [[9, 90, 9], [2, 20, 2]], before: { work: 4, all: 40, out: 4 } },
    ]);
  });

  it("stores days within the bound after a year of daily folds", () => {
    let state: TokenState = emptyTokenState();
    for (let d = 0; d < 365; d++) state = addOldThread(state, d % 2 ? "codex" : "claude-code", ev(d, 123_456_789, NOW - (400 - d) * DAY_MS, 1_234_567, 98_765));
    expect(bytes(state.days)).toBeLessThan(200 * 1024);
    expect(Object.values(state.days).flat()).toHaveLength(365);
  });
});

describe("formatTokenCount (R11)", () => {
  const cases: Array<[number, string, string]> = [
    [0, "0", "0"],
    [999, "999", "999"],
    [1000, "1k", "1 тыс."],
    [12_345, "12.3k", "12,3 тыс."],
    [310_000, "310k", "310 тыс."],
    [999_600, "1M", "1 млн"],
    [4_200_000, "4.2M", "4,2 млн"],
    [1_250_000_000, "1.25B", "1,25 млрд"],
  ];
  it.each(cases)("%d → %s / %s", (n, en, ru) => {
    expect(formatTokenCount(n, "en")).toBe(en);
    expect(formatTokenCount(n, "ru")).toBe(ru);
  });
});

function hourOf(ms: number) {
  return Math.floor(ms / HOUR_MS) * HOUR_MS;
}

function bytes(value: unknown) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}
