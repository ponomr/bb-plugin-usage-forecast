// Token totals from BB's `thread/tokenUsage/updated` thread events: the pure
// core shared by the server counter, the RPC, the CLI and the app. No SDK
// import. Host facts behind the rules are in docs/host-facts.md «Token usage».
//
// Each event carries a cumulative `total`. The counter remembers the last
// total it saw per thread and adds the growth to the hour (UTC) the event was
// written in, under the thread's provider. bb keeps only a thread's newest
// event and Claude Code's total restarts with each provider runtime run. A
// fresh counter counts in full; `isRestarted` tells one by where the counter
// stood before the event's turn, since its total may already be past the
// remembered one.
//
// Hours past the retention fold into UTC days, which keep the «all time»
// history; days are trimmed only by size. Output tokens are counted since
// 0.4.36: `outSince` marks the first hour whose buckets hold them in full.

import type { Lang } from "./setting-enums";
import { DAY_MS, HOUR_MS } from "./windows";

/** Hourly buckets and thread entries older than this are dropped. */
export const TOKEN_RETENTION_MS = 40 * DAY_MS;
/** Byte bound for each stored token value; the host's limit is 256 KB. */
export const TOKEN_VALUE_BYTES = 200 * 1024;

/** `work` leaves cache reads out; `all` is the provider's `totalTokens`. */
export interface TokenPair {
  work: number;
  all: number;
}

/** A pair plus `out`, the provider's `outputTokens`; input is `all - out`. */
export interface TokenSums extends TokenPair {
  out: number;
}

/** `[hourStartMs, work, all, out]` for one provider and one UTC hour. A stored 3-tuple from before 0.4.36 reads with `out` 0. */
export type HourEntry = [number, number, number, number];

/** `[utcDayStartMs, work, all, out]`: hours past the retention, folded by UTC day. */
export type DayEntry = [number, number, number, number];

export interface ThreadEntry {
  providerId: string;
  /** The remembered cumulative values of the thread's newest applied event. */
  work: number;
  all: number;
  /** The remembered cumulative output; null for an entry stored before output was counted. */
  out: number | null;
  /** The thread's own totals: the sum of every growth applied, bucketed or not. */
  sumWork: number;
  sumAll: number;
  /** Epoch ms the newest applied event was written. */
  updatedAt: number;
  /** Sequence number of that event; events at or below it are skipped. */
  seq: number;
  /** `[utcDayStartMs, all]` of the growth counted per day, ascending, the last `THREAD_DAYS` days; empty before 0.4.39. */
  days: Array<[number, number]>;
  /**
   * The UTC day the thread's count began, kept once `days` drops that day.
   * Absent while `days` holds it, and when it is not known.
   */
  firstDay?: number;
  /**
   * The thread's last turn before `threadDaysSince`, kept from its first turn
   * after it; the top-threads estimate counts the growth before then in a
   * period that holds this time. Absent for a thread that had none.
   */
  lastBefore?: number;
  /** `[hourStartMs, all]` of the growth counted per UTC hour, ascending, the last `THREAD_HOURS_MS`; absent before 0.4.48 and when none. */
  hours?: Array<[number, number]>;
}

/** How many UTC days a thread keeps in `days`: enough for a 30-day period in any time zone. */
export const THREAD_DAYS = 32;
/** How long a thread keeps `hours`: a weekly limit window plus a day. */
export const THREAD_HOURS_MS = 8 * DAY_MS;

interface BackfillState {
  done: boolean;
  threadsRead: number;
  threadsFailed: number;
  startedAt: number | null;
}

export interface TokenState {
  /** Keyed by provider id; entries ascending by hour. */
  hours: Record<string, HourEntry[]>;
  /** Keyed by provider id; entries ascending by day. */
  days: Record<string, DayEntry[]>;
  threads: Record<string, ThreadEntry>;
  backfill: BackfillState;
  /** The latest `updatedAt` among threads dropped from the table; null before any drop. */
  evictedBefore: number | null;
  /** Buckets from this time on hold output in full; 0 when they always did, null until the counter decides. */
  outSince: number | null;
  /** True once the threads that ended before the buckets begin were counted into days (`addOldThread`). */
  oldThreadsDone: boolean;
  /** Threads' `days` hold their growth in full from this time on; 0 when they always did, null until the counter decides. */
  threadDaysSince: number | null;
  /** Threads' `hours` hold their growth in full from this time on; 0 when they always did, null until the counter decides. */
  threadHoursSince: number | null;
}

export function emptyTokenState(): TokenState {
  return {
    hours: {},
    days: {},
    threads: {},
    backfill: { done: false, threadsRead: 0, threadsFailed: 0, startedAt: null },
    evictedBefore: null,
    outSince: null,
    oldThreadsDone: false,
    threadDaysSince: null,
    threadHoursSince: null,
  };
}

/**
 * Sets `outSince` and `threadDaysSince` where still null: 0 for a state with
 * no buckets (every count will hold them), else the next hour, so a bucket
 * that may hold counts from before the upgrade is never taken as complete.
 */
export function withOutSince(state: TokenState, now: number): TokenState {
  if (state.outSince !== null && state.threadDaysSince !== null && state.threadHoursSince !== null) return state;
  const empty = Object.keys(state.hours).length === 0 && Object.keys(state.days).length === 0;
  const from = empty ? 0 : hourStart(now) + HOUR_MS;
  return {
    ...state,
    outSince: state.outSince ?? from,
    threadDaysSince: state.threadDaysSince ?? from,
    threadHoursSince: state.threadHoursSince ?? from,
  };
}

/** Adds `all` to the thread's hour of `at` and keeps the hours of the last `THREAD_HOURS_MS` up to `now`. */
function addThreadHour(hours: readonly [number, number][], at: number, all: number, now: number): Array<[number, number]> {
  const hour = hourStart(at);
  const oldest = hourStart(now) - THREAD_HOURS_MS;
  const next = hours.filter(([h]) => h >= oldest).map(([h, a]): [number, number] => [h, h === hour ? a + all : a]);
  if (hour >= oldest && !next.some(([h]) => h === hour)) next.push([hour, all]);
  return next.sort((a, b) => a[0] - b[0]);
}

/** Adds `all` to the thread's day of `at` and keeps the days of the last `THREAD_DAYS` up to `now`. */
function addThreadDay(days: readonly [number, number][], at: number, all: number, now: number): Array<[number, number]> {
  const day = dayStart(at);
  const oldest = dayStart(now) - (THREAD_DAYS - 1) * DAY_MS;
  const next = days.filter(([d]) => d >= oldest).map(([d, a]): [number, number] => [d, d === day ? a + all : a]);
  if (day >= oldest && !next.some(([d]) => d === day)) next.push([day, all]);
  return next.sort((a, b) => a[0] - b[0]);
}

/** The UTC day a thread's count began; undefined when some of its tokens are in no known day. */
export function threadFirstDay(entry: Pick<ThreadEntry, "sumAll" | "days" | "firstDay">): number | undefined {
  if (entry.firstDay !== undefined) return entry.firstDay;
  return entry.days.reduce((sum, [, all]) => sum + all, 0) === entry.sumAll ? entry.days[0]?.[0] : undefined;
}

/** One token-usage event reduced to what the counter needs. */
export interface TokenEvent extends TokenSums {
  seq: number;
  /** Epoch ms the event was written. */
  at: number;
  /** `last.totalTokens`, what the event added to the total (see `ADDS_LAST`); absent when the event has none. */
  last?: number;
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * R1: `all` = `totalTokens`; `work` = `totalTokens` minus
 * `cacheReadInputTokens` (or `cachedInputTokens` when that is absent), never
 * below 0; `out` = `outputTokens` (0 when absent), never above `all`. Null
 * for a total without a usable `totalTokens`.
 */
export function tokenTotals(total: unknown): TokenSums | null {
  if (typeof total !== "object" || total === null) return null;
  const t = total as Record<string, unknown>;
  if (!isCount(t.totalTokens)) return null;
  const cacheRead = isCount(t.cacheReadInputTokens) ? t.cacheReadInputTokens : isCount(t.cachedInputTokens) ? t.cachedInputTokens : 0;
  const out = isCount(t.outputTokens) ? Math.min(t.outputTokens, t.totalTokens) : 0;
  return { work: Math.max(0, t.totalTokens - cacheRead), all: t.totalTokens, out };
}

/** A `threads.events.list` row of type `thread/tokenUsage/updated`, or null. */
export function tokenEventFromRow(row: unknown): TokenEvent | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as { seq?: unknown; createdAt?: unknown; data?: { tokenUsage?: { total?: unknown; last?: unknown } } };
  if (typeof r.seq !== "number" || !Number.isFinite(r.seq) || typeof r.createdAt !== "number" || !Number.isFinite(r.createdAt)) return null;
  const totals = tokenTotals(r.data?.tokenUsage?.total);
  if (totals === null) return null;
  const last = tokenTotals(r.data?.tokenUsage?.last);
  return { seq: r.seq, at: r.createdAt, ...totals, ...(last === null ? {} : { last: last.all }) };
}

/**
 * Providers whose bb bridge makes `total` by adding `last` to it, so that
 * `total - last` is where the counter stood before. Codex is not one: both
 * come from Codex itself, whose total does not restart.
 */
const ADDS_LAST = /^(claude-code|pi|acp-.+)$/;

/**
 * True when the event's counter began after the remembered total `base` was
 * read: its total is lower, or it stood lower before the event's turn. An
 * equal total is the same reading again, not a restart.
 */
function isRestarted(providerId: string, event: TokenEvent, base: number): boolean {
  if (event.all <= base) return event.all < base;
  return event.last !== undefined && ADDS_LAST.test(providerId) && event.all - event.last < base;
}

/** The start of the UTC hour or day of `ms`, the keys of the token and cost buckets. */
export const hourStart = (ms: number) => Math.floor(ms / HOUR_MS) * HOUR_MS;
export const dayStart = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;

interface ThreadRef {
  threadId: string;
  providerId: string;
  /** Epoch ms the thread was created; null when unknown. */
  createdAt: number | null;
}

interface ApplyResult {
  state: TokenState;
  /** True when a bucket grew. */
  counted: boolean;
  /** What the buckets grew by, at the newest counted event's time; null when nothing was counted. */
  growth: (TokenSums & { at: number }) | null;
}

/**
 * Adds `values` to the bucket `[start, ...values]` that starts at `start`,
 * keeping the list ascending. Works for hours and days, tokens and costs.
 */
export function addToBucket<E extends [number, ...number[]]>(list: readonly E[], start: number, ...values: number[]): E[] {
  const index = list.findIndex((e) => e[0] === start);
  if (index === -1) return [...list, [start, ...values] as E].sort((a, b) => a[0] - b[0]);
  const next = [...list];
  next[index] = next[index]!.map((v, i) => (i === 0 ? v : v + values[i - 1]!)) as E;
  return next;
}

/**
 * R2–R4: applies a thread's events (any order; sorted by sequence) and trims
 * by R6. An event at or below the remembered sequence is skipped, so feeding
 * the same events again changes nothing. Events older than the retention, and
 * events of a thread that may have been dropped from the table (not in it and
 * written at or before `evictedBefore`, or the first event of a thread created
 * at or before it), only advance the remembered values.
 */
export function applyEvents(state: TokenState, thread: ThreadRef, events: readonly TokenEvent[], now: number, maxBytes = TOKEN_VALUE_BYTES): ApplyResult {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  const cutoff = now - TOKEN_RETENTION_MS;
  const daysSince = withOutSince(state, now).threadDaysSince;
  const wasKnown = Object.hasOwn(state.threads, thread.threadId);
  const evicted = state.evictedBefore;
  // A thread created before the last drop may be one that was dropped: its
  // newest event's total holds what was counted before, so it is a baseline.
  const mayBeDropped = !wasKnown && evicted !== null && (thread.createdAt === null || thread.createdAt <= evicted);
  let entry: ThreadEntry | undefined = state.threads[thread.threadId];
  let providerHours = state.hours[thread.providerId] ?? [];
  let counted = false;
  let growth = null as ApplyResult["growth"];
  let first = true;
  for (const event of sorted) {
    if (entry !== undefined && event.seq <= entry.seq) continue;
    const base: ThreadEntry | { work: number; all: number; out: number } = entry ?? { work: 0, all: 0, out: 0 };
    // A counter that restarted after the last read: all of its total is new.
    const restarted: boolean = isRestarted(thread.providerId, event, base.all);
    const work: number = restarted ? event.work : Math.max(0, event.work - base.work);
    const all: number = restarted ? event.all : event.all - base.all;
    // An entry from before output was counted has no base: its next growth counts no output.
    const out: number = restarted ? event.out : base.out === null ? 0 : Math.max(0, event.out - base.out);
    const baselineOnly =
      event.at <= cutoff || (!wasKnown && evicted !== null && event.at <= evicted) || (first && mayBeDropped);
    const countsNow = !baselineOnly && (work > 0 || all > 0);
    if (countsNow) {
      providerHours = addToBucket(providerHours, hourStart(event.at), work, all, out);
      counted = true;
      growth = { work: (growth?.work ?? 0) + work, all: (growth?.all ?? 0) + all, out: (growth?.out ?? 0) + out, at: event.at };
    }
    const oldDays: Array<[number, number]> = entry?.days ?? [];
    const days: Array<[number, number]> = countsNow && all > 0 ? addThreadDay(oldDays, event.at, all, now) : oldDays;
    const began: number | undefined = entry === undefined ? undefined : threadFirstDay(entry);
    const firstDay: number | undefined = began !== undefined && !days.some(([day]) => day === began) ? began : undefined;
    const hours: Array<[number, number]> = countsNow && all > 0 ? addThreadHour(entry?.hours ?? [], event.at, all, now) : (entry?.hours ?? []);
    const lastBefore: number | undefined = entry?.lastBefore ?? (entry !== undefined && daysSince !== null && entry.updatedAt < daysSince ? entry.updatedAt : undefined);
    entry = {
      providerId: thread.providerId,
      work: event.work,
      all: event.all,
      out: event.out,
      sumWork: (entry?.sumWork ?? 0) + work,
      sumAll: (entry?.sumAll ?? 0) + all,
      updatedAt: event.at,
      seq: event.seq,
      days,
      ...(firstDay === undefined ? {} : { firstDay }),
      ...(lastBefore === undefined ? {} : { lastBefore }),
      ...(hours.length === 0 ? {} : { hours }),
    };
    first = false;
  }
  if (entry === undefined) return { state, counted: false, growth: null };
  const next: TokenState = {
    ...withOutSince(state, now),
    hours: counted ? { ...state.hours, [thread.providerId]: providerHours } : state.hours,
    threads: { ...state.threads, [thread.threadId]: entry },
  };
  return { state: trimTokenState(next, now, maxBytes), counted, growth };
}

export const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * R6: moves hours older than the retention into days, drops threads older
 * than it, then moves the oldest hours, drops the least recently updated
 * threads and the oldest days until each value fits in `maxBytes`. Every
 * dropped thread moves `evictedBefore` forward. `days` keeps its identity when
 * no hour moved.
 */
export function trimTokenState(state: TokenState, now: number, maxBytes = TOKEN_VALUE_BYTES): TokenState {
  const cutoff = now - TOKEN_RETENTION_MS;
  const { kept, moved } = trimHours(state.hours, cutoff, maxBytes);
  const days = moved.length === 0 ? state.days : trimDays(foldDays(state.days, moved), maxBytes);
  return { ...trimThreads(state, cutoff, maxBytes), hours: kept, days };
}

type Moved = Array<[providerId: string, entry: HourEntry]>;

function trimHours(hours: Record<string, HourEntry[]>, cutoff: number, maxBytes: number): { kept: Record<string, HourEntry[]>; moved: Moved } {
  const moved: Moved = [];
  const split = (source: Record<string, HourEntry[]>, keep: (e: HourEntry) => boolean) => {
    const next: Record<string, HourEntry[]> = {};
    for (const [providerId, list] of Object.entries(source)) {
      const rest: HourEntry[] = [];
      for (const e of list) {
        if (keep(e)) rest.push(e);
        else moved.push([providerId, e]);
      }
      if (rest.length > 0) next[providerId] = rest;
    }
    return next;
  };
  let kept = split(hours, (e) => e[0] + HOUR_MS > cutoff);
  let size = byteLength(kept);
  while (size > maxBytes) {
    // Move the oldest hours across providers, in proportion to the excess.
    const all = Object.values(kept).flat().sort((a, b) => a[0] - b[0]);
    if (all.length === 0) break;
    const drop = Math.max(1, Math.ceil(((size - maxBytes) / size) * all.length));
    const from = all[Math.min(drop, all.length) - 1]![0];
    kept = split(kept, (e) => e[0] > from);
    size = byteLength(kept);
  }
  return { kept, moved };
}

function foldDays(days: Record<string, DayEntry[]>, moved: Moved): Record<string, DayEntry[]> {
  const next = { ...days };
  for (const [providerId, [hour, work, all, out]] of moved) {
    next[providerId] = addToBucket(next[providerId] ?? [], dayStart(hour), work, all, out);
  }
  return next;
}

/** Drops the oldest days across providers until the value fits. */
function trimDays(days: Record<string, DayEntry[]>, maxBytes: number): Record<string, DayEntry[]> {
  let kept = days;
  let size = byteLength(kept);
  while (size > maxBytes) {
    const all = Object.values(kept).flat().sort((a, b) => a[0] - b[0]);
    if (all.length === 0) break;
    const drop = Math.max(1, Math.ceil(((size - maxBytes) / size) * all.length));
    const from = all[Math.min(drop, all.length) - 1]![0];
    const next: Record<string, DayEntry[]> = {};
    for (const [providerId, list] of Object.entries(kept)) {
      const rest = list.filter((e) => e[0] > from);
      if (rest.length > 0) next[providerId] = rest;
    }
    kept = next;
    size = byteLength(kept);
  }
  return kept;
}

/** The part stored under `tokens:threads`. */
export function threadsValue(state: TokenState) {
  return {
    threads: state.threads,
    backfill: state.backfill,
    evictedBefore: state.evictedBefore,
    outSince: state.outSince,
    oldThreadsDone: state.oldThreadsDone,
    threadDaysSince: state.threadDaysSince,
    threadHoursSince: state.threadHoursSince,
  };
}

/** A thread's tokens over a period, for the most-tokens list. */
export interface ThreadSum {
  threadId: string;
  providerId: string;
  all: number;
  updatedAt: number;
  /** True when `all` holds growth from before the thread days began: an estimate. */
  estimated: boolean;
}

/**
 * The growth of a thread from before `threadDaysSince` that a period from
 * `from` takes in the estimate: all of it when the thread's last turn before
 * then is at or after `from`, else none. A thread whose last turn before is
 * unknown (it turned again before 0.4.42 kept it) counts as recent.
 */
function growthBefore(e: ThreadEntry, daysSince: number, from: number): number {
  const before = e.lastBefore ?? Math.min(e.updatedAt, daysSince);
  if (before < from) return 0;
  return Math.max(0, e.sumAll - e.days.reduce((sum, [, a]) => sum + a, 0));
}

/**
 * Every thread's tokens since `from` (a UTC day counts when its noon is at or
 * after `from`, as in `sumByBounds`), or over everything the counter saw with
 * `from` null. A period that starts before the thread days began adds each
 * thread's earlier growth by `growthBefore`, marked estimated. Threads with
 * nothing in the period are left out; the order is the table's.
 */
export function threadSums(state: Pick<TokenState, "threads" | "threadDaysSince">, from: number | null): ThreadSum[] {
  const daysSince = state.threadDaysSince;
  const estimate = from !== null && daysSince !== null && daysSince > from;
  const rows: ThreadSum[] = [];
  for (const [threadId, e] of Object.entries(state.threads)) {
    const inDays = from === null ? e.sumAll : e.days.reduce((sum, [day, a]) => (day + DAY_MS / 2 >= from ? sum + a : sum), 0);
    const extra = estimate ? growthBefore(e, daysSince, from) : 0;
    const all = inDays + extra;
    if (all > 0) rows.push({ threadId, providerId: e.providerId, all, updatedAt: e.updatedAt, estimated: extra > 0 });
  }
  return rows;
}

/**
 * Every thread's tokens in its provider's current limit window: from the UTC
 * hour that holds `fromByProvider[providerId]` on, by the thread's `hours`.
 * Threads of providers not in the map are left out. A window that starts
 * before `threadHoursSince` misses the growth from before then: such sums are
 * marked estimated (they can only be low).
 */
export function threadWindowSums(
  state: Pick<TokenState, "threads" | "threadHoursSince">,
  fromByProvider: Readonly<Record<string, number>>,
): ThreadSum[] {
  const rows: ThreadSum[] = [];
  for (const [threadId, e] of Object.entries(state.threads)) {
    const from = fromByProvider[e.providerId];
    if (from === undefined) continue;
    const first = hourStart(from);
    const all = (e.hours ?? []).reduce((sum, [h, a]) => (h >= first ? sum + a : sum), 0);
    const estimated = state.threadHoursSince === null || state.threadHoursSince > from;
    if (all > 0) rows.push({ threadId, providerId: e.providerId, all, updatedAt: e.updatedAt, estimated });
  }
  return rows;
}

/** Most tokens first, ties by the newest. */
export function byTokens(rows: readonly ThreadSum[]): ThreadSum[] {
  return [...rows].sort((a, b) => b.all - a.all || b.updatedAt - a.updatedAt);
}

/** The threads with the most tokens since `from` (see `threadSums`): most first, ties by the newest. */
export function topThreads(state: Pick<TokenState, "threads" | "threadDaysSince">, from: number | null, limit: number): ThreadSum[] {
  return byTokens(threadSums(state, from)).slice(0, limit);
}

/** A project's tokens over a period: its threads' sums per provider. */
export interface ProjectSum {
  /** null for threads bb no longer lists (deleted). */
  projectId: string | null;
  /** Per provider, most first; `estimated` when a thread's sum in it is. */
  providers: Array<{ providerId: string; all: number; estimated: boolean }>;
  threads: number;
}

/**
 * Sums thread rows by project: `projectOf` gives a thread's project, null
 * when bb does not list the thread. Most tokens first, ties by project id.
 */
export function projectSums(rows: readonly ThreadSum[], projectOf: (threadId: string) => string | null): ProjectSum[] {
  const byProject = new Map<string | null, { providers: Map<string, { all: number; estimated: boolean }>; threads: number }>();
  for (const row of rows) {
    const projectId = projectOf(row.threadId);
    let entry = byProject.get(projectId);
    if (entry === undefined) {
      entry = { providers: new Map(), threads: 0 };
      byProject.set(projectId, entry);
    }
    entry.threads++;
    const p = entry.providers.get(row.providerId) ?? { all: 0, estimated: false };
    entry.providers.set(row.providerId, { all: p.all + row.all, estimated: p.estimated || row.estimated });
  }
  const total = (p: ProjectSum) => p.providers.reduce((sum, x) => sum + x.all, 0);
  return [...byProject]
    .map(([projectId, e]) => ({
      projectId,
      providers: [...e.providers].map(([providerId, x]) => ({ providerId, ...x })).sort((a, b) => b.all - a.all),
      threads: e.threads,
    }))
    .sort((a, b) => total(b) - total(a) || (a.projectId ?? "").localeCompare(b.projectId ?? ""));
}

/** The start of the earliest bucket, hour or day; null with none. */
export function countedFrom(state: Pick<TokenState, "hours" | "days">): number | null {
  let from: number | null = null;
  for (const list of [...Object.values(state.hours), ...Object.values(state.days)]) {
    const first = list[0]?.[0];
    if (first !== undefined && (from === null || first < from)) from = first;
  }
  return from;
}

/**
 * The once-only count of a thread whose newest event came before any bucket:
 * its whole total goes to the day of that event. bb keeps only the newest
 * event, so this is the thread's lifetime total (for Claude Code, the last
 * runtime run's). The thread is not added to the table; `evictedBefore`
 * moves to the event, so a later turn of the thread counts from that total
 * on instead of counting it again.
 */
export function addOldThread(state: TokenState, providerId: string, event: TokenEvent, maxBytes = TOKEN_VALUE_BYTES): TokenState {
  if (event.all <= 0 && event.work <= 0) return state;
  const days = { ...state.days, [providerId]: addToBucket(state.days[providerId] ?? [], dayStart(event.at), event.work, event.all, event.out) };
  return { ...state, days: trimDays(days, maxBytes), evictedBefore: Math.max(state.evictedBefore ?? -Infinity, event.at) };
}

/** Each provider's sums per interval `[bounds[i], bounds[i + 1])` and before `bounds[0]`. */
export interface ProviderDays {
  providerId: string;
  /** `bounds.length - 1` entries of `[work, all, out]`. */
  days: Array<[number, number, number]>;
  before: TokenSums;
}

/** The interval of `ms` in ascending `bounds`: -1 before the first, `bounds.length - 1` at or after the last. */
export function intervalOf(bounds: readonly number[], ms: number): number {
  let lo = 0;
  let hi = bounds.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bounds[mid]! <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/**
 * Sums the buckets into the caller's local days. An hour goes to the day its
 * start falls in; a UTC day to the day its noon falls in, so a folded day
 * lands on the local date it mostly covers. Buckets at or after the last
 * bound are left out. Providers with no tokens at all are left out.
 */
export function sumByBounds(state: Pick<TokenState, "hours" | "days">, bounds: readonly number[]): ProviderDays[] {
  const n = Math.max(0, bounds.length - 1);
  const result = new Map<string, ProviderDays>();
  const add = (providerId: string, at: number, work: number, all: number, out: number) => {
    const i = intervalOf(bounds, at);
    if (i >= n) return;
    let p = result.get(providerId);
    if (p === undefined) {
      p = { providerId, days: Array.from({ length: n }, () => [0, 0, 0] as [number, number, number]), before: { work: 0, all: 0, out: 0 } };
      result.set(providerId, p);
    }
    const target = i < 0 ? null : p.days[i]!;
    if (target === null) {
      p.before.work += work;
      p.before.all += all;
      p.before.out += out;
    } else {
      target[0] += work;
      target[1] += all;
      target[2] += out;
    }
  };
  for (const [providerId, list] of Object.entries(state.days)) for (const [day, w, a, o] of list) add(providerId, day + DAY_MS / 2, w, a, o);
  for (const [providerId, list] of Object.entries(state.hours)) for (const [hour, w, a, o] of list) add(providerId, hour, w, a, o);
  return [...result.values()]
    .filter((p) => p.before.all > 0 || p.before.work > 0 || p.days.some((d) => d[0] > 0 || d[1] > 0))
    .sort((a, b) => a.providerId.localeCompare(b.providerId));
}

function trimThreads(state: TokenState, cutoff: number, maxBytes: number): TokenState {
  const entries = Object.entries(state.threads).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  let keep = entries.filter(([, e]) => e.updatedAt > cutoff).length;
  const sized = (n: number) => byteLength(threadsValue({ ...state, threads: Object.fromEntries(entries.slice(0, n)) }));
  let size = sized(keep);
  while (size > maxBytes && keep > 0) {
    const drop = Math.max(1, Math.ceil(((size - maxBytes) / size) * keep));
    keep = Math.max(0, keep - drop);
    size = sized(keep);
  }
  if (keep === entries.length) return state;
  let evictedBefore = state.evictedBefore;
  for (const [, e] of entries.slice(keep)) evictedBefore = Math.max(evictedBefore ?? -Infinity, e.updatedAt);
  return { ...state, threads: Object.fromEntries(entries.slice(0, keep)), evictedBefore };
}

/** R7: the provider's buckets from the hour that holds `fromMs`. */
export function sumSince(hours: Record<string, readonly HourEntry[]>, providerId: string, fromMs: number): TokenPair {
  const from = hourStart(fromMs);
  let work = 0;
  let all = 0;
  for (const [hour, w, a] of hours[providerId] ?? []) {
    if (hour < from) continue;
    work += w;
    all += a;
  }
  return { work, all };
}

/** Local midnight of `now`'s day and of the first of its month, in the runtime's time zone. */
export function localPeriodStarts(now: number): { dayStart: number; monthStart: number } {
  const d = new Date(now);
  return {
    dayStart: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(),
    monthStart: new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
  };
}

const UNITS = {
  en: [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "k"],
  ],
  ru: [
    [1e9, " млрд"],
    [1e6, " млн"],
    [1e3, " тыс."],
  ],
} as const satisfies Record<Lang, ReadonlyArray<readonly [number, string]>>;

/**
 * R11: below 1 000 as is, then three significant digits: "12.3k", "310k",
 * "4.2M", "1.25B"; Russian "12,3 тыс.", "310 тыс.", "4,2 млн", "1,25 млрд".
 */
export function formatTokenCount(tokens: number, language: Lang): string {
  const n = Math.max(0, Math.round(Number.isFinite(tokens) ? tokens : 0));
  if (n < 1000) return String(n);
  const units = UNITS[language];
  for (let i = 0; i < units.length; i++) {
    const [size, suffix] = units[i]!;
    if (n < size) continue;
    const value = Number((n / size).toPrecision(3));
    // 999 500 rounds to 1000k: show the next unit instead.
    if (value >= 1000 && i > 0) {
      const [upSize, upSuffix] = units[i - 1]!;
      return number(Number((n / upSize).toPrecision(3)), language) + upSuffix;
    }
    return number(value, language) + suffix;
  }
  return String(n);
}

const number = (value: number, language: Lang) => (language === "ru" ? String(value).replace(".", ",") : String(value));
