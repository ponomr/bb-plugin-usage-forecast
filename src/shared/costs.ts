// Thread cost at API prices: an estimate, not a bill. The pure core shared by
// the server counter, the RPC and the app. No SDK import.
//
// Prices come from LiteLLM's public price table (`apiCost` setting, see
// src/server/prices.ts). A thread's growth is priced by the model of its
// latest turn when the counter books it: bb's token events name no model, the
// turn request does. The counter books one event per thread at a time (bb
// keeps only the newest), so the whole growth lands in that event's hour.
//
// Input is priced as `work - out` (Claude Code's cache writes are in it at the
// input price, an underestimate), cache reads as `all - work`, output as `out`.

import type { ThreadEntry, TokenSums } from "./tokens";
import { addToBucket, byteLength, dayStart, hourStart, intervalOf, threadFirstDay, TOKEN_RETENTION_MS, TOKEN_VALUE_BYTES } from "./tokens";
import { DAY_MS, HOUR_MS } from "./windows";

/** USD per token. */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

/** `[hourStartMs, usd]` of one provider; days are `[utcDayStartMs, usd]`. */
type CostEntry = [number, number];

export interface CostState {
  /** Costs are complete from this time on (`withHistory`); periods from before it are partial. Null until the first booking. */
  since: number | null;
  hours: Record<string, CostEntry[]>;
  days: Record<string, CostEntry[]>;
  /** Each thread's booked cost, for its share of a period. */
  threads: Record<string, number>;
  /**
   * Growth on models the price table did not list yet, oldest first; booked
   * once it does. Absent in a ledger from before 0.4.67, which lost it.
   */
  unpriced?: ModelGrowth[];
  /** Per provider, when growth was last left out for good (`apiCost` off, no model known): sums that hold this time are too low. */
  gaps?: Record<string, number>;
}

/** A thread's growth in the hour of `at` and the model that prices it. */
export interface ModelGrowth extends TokenSums {
  model: string;
  providerId: string;
  threadId: string;
  at: number;
}

export function emptyCostState(): CostState {
  return { since: null, hours: {}, days: {}, threads: {}, unpriced: [] };
}

/** Unpriced growth is kept this long: LiteLLM lists a new model within days, others never. */
const UNPRICED_MS = 14 * DAY_MS;
/** At most this many unpriced entries are kept, the newest. */
const UNPRICED_MAX = 300;

/** The ledger with `list` as its unpriced growth: one entry per model, thread and hour, bounded by age and count. */
export function withUnpriced(state: CostState, list: readonly ModelGrowth[], now: number): CostState {
  const merged = new Map<string, ModelGrowth>();
  for (const g of list) {
    const at = hourStart(g.at);
    if (at < now - UNPRICED_MS) continue;
    const key = `${g.model}\n${g.threadId}\n${at}`;
    const same = merged.get(key);
    merged.set(key, same === undefined ? { ...g, at } : { ...same, work: same.work + g.work, all: same.all + g.all, out: same.out + g.out });
  }
  return { ...state, unpriced: [...merged.values()].sort((a, b) => a.at - b.at).slice(-UNPRICED_MAX) };
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** A LiteLLM entry's price, or null without input and output prices. */
export function priceOfEntry(entry: unknown): Price | null {
  if (typeof entry !== "object" || entry === null) return null;
  const e = entry as Record<string, unknown>;
  if (!isCount(e.input_cost_per_token) || !isCount(e.output_cost_per_token)) return null;
  const cacheRead = isCount(e.cache_read_input_token_cost) ? e.cache_read_input_token_cost : e.input_cost_per_token;
  return { input: e.input_cost_per_token, output: e.output_cost_per_token, cacheRead };
}

/**
 * The keys to look a bb model id up by, most specific first: bb prefixes some
 * with a route («openai-codex:gpt-6.1-sol», «openrouter:openai/gpt-6.1-sol»).
 */
export function modelKeys(model: string): string[] {
  const keys = [model];
  const bare = model.includes(":") ? model.slice(model.indexOf(":") + 1) : model;
  if (bare !== model) keys.push(bare);
  const last = bare.includes("/") ? bare.slice(bare.lastIndexOf("/") + 1) : bare;
  if (last !== bare) keys.push(last);
  return keys.filter((k) => k !== "");
}

export function costOf(g: TokenSums, p: Price): number {
  const input = Math.max(0, g.work - g.out);
  const cacheRead = Math.max(0, g.all - g.work);
  return input * p.input + cacheRead * p.cacheRead + g.out * p.output;
}

/**
 * Books `usd` for a thread's growth at `at`. Hours past the token retention
 * fold into UTC days; threads not in `liveThreads` (the token table) drop.
 * The result fits in `maxBytes` (`fitCost`).
 */
export function addCost(
  state: CostState,
  booking: { providerId: string; threadId: string; at: number; usd: number },
  liveThreads: Readonly<Record<string, { updatedAt: number }>>,
  now: number,
  maxBytes = TOKEN_VALUE_BYTES,
): CostState {
  const { providerId, threadId, at, usd } = booking;
  const withNew = { ...state.hours, [providerId]: addToBucket(state.hours[providerId] ?? [], hourStart(at), usd) };
  const { hours, days } = foldHours(withNew, state.days, (hour) => hour >= now - TOKEN_RETENTION_MS);
  const threads: Record<string, number> = {};
  for (const [id, cost] of Object.entries(state.threads)) if (Object.hasOwn(liveThreads, id)) threads[id] = cost;
  threads[threadId] = (threads[threadId] ?? 0) + usd;
  return fitCost(withHistory({ ...state, since: state.since ?? now, hours, days, threads }), liveThreads, now, maxBytes);
}

/** An entry this close before `since` is the first booking's own hour, not history. */
const SINCE_SLACK_MS = HOUR_MS;

/**
 * Moves `since` back to the ledger's first entry when it holds entries from
 * before it. The first collection of a new install prices the earlier
 * threads too, while `since` is the time of the first booking; the sums then
 * held weeks of costs that read as a day's. Ledgers stored before 0.4.93 are
 * repaired by the same rule when read.
 */
export function withHistory(state: CostState): CostState {
  const { since } = state;
  if (since === null) return state;
  let first = Number.POSITIVE_INFINITY;
  for (const [hour] of Object.values(state.hours).flat()) if (hour + HOUR_MS + SINCE_SLACK_MS <= since) first = Math.min(first, hour);
  for (const [day] of Object.values(state.days).flat()) if (day + DAY_MS + SINCE_SLACK_MS <= since) first = Math.min(first, day);
  return Number.isFinite(first) ? { ...state, since: first } : state;
}

/**
 * A provider's cost from the hour that holds `from` on; null when the ledger
 * does not hold all of it by the hour: costs began later, growth in it waits
 * for a price or was left out, or its hours were folded into days.
 */
export function costSince(state: CostState, providerId: string, from: number): number | null {
  const start = hourStart(from);
  if (state.since === null || state.since > from) return null;
  if (state.unpriced?.some((g) => g.providerId === providerId && g.at >= start)) return null;
  if ((state.gaps?.[providerId] ?? 0) >= start) return null;
  if (state.days[providerId]?.some(([day]) => day + DAY_MS > start)) return null;
  const usd = (state.hours[providerId] ?? []).reduce((sum, [hour, cost]) => (hour >= start ? sum + cost : sum), 0);
  return usd > 0 ? usd : null;
}

/** The ledger with growth of `providerId` at `at` marked as left out. */
export function withGap(state: CostState, providerId: string, at: number): CostState {
  return { ...state, gaps: { ...state.gaps, [providerId]: Math.max(state.gaps?.[providerId] ?? 0, at) } };
}

/** Moves the hours `keep` rejects into their UTC days. */
function foldHours(
  source: Record<string, CostEntry[]>,
  sourceDays: Record<string, CostEntry[]>,
  keep: (hour: number) => boolean,
): { hours: Record<string, CostEntry[]>; days: Record<string, CostEntry[]> } {
  const hours: Record<string, CostEntry[]> = {};
  const days = { ...sourceDays };
  for (const [id, list] of Object.entries(source)) {
    const kept: CostEntry[] = [];
    for (const e of list) {
      if (keep(e[0])) kept.push(e);
      else days[id] = addToBucket(days[id] ?? [], dayStart(e[0]), e[1]);
    }
    if (kept.length > 0) hours[id] = kept;
  }
  return { hours, days };
}

/** Hours this recent stay hourly when the ledger is cut to size, so «today» stays exact. */
const KEEP_HOURS_MS = 2 * DAY_MS;

/**
 * Cuts the ledger to `maxBytes`, cheapest loss first: older hours fold into
 * days (period sums keep their totals), then the costs of the least recently
 * updated threads drop, then the oldest days drop and `since` moves past them,
 * so periods from before read as partial. Each step drops in proportion to
 * the excess.
 */
function fitCost(state: CostState, liveThreads: Readonly<Record<string, { updatedAt: number }>>, now: number, maxBytes: number): CostState {
  let next = state;
  let size = byteLength(next);
  const fit = (shrink: (excess: number) => CostState | null) => {
    while (size > maxBytes) {
      const cut = shrink((size - maxBytes) / size);
      if (cut === null) return;
      next = cut;
      size = byteLength(next);
    }
  };
  const cutCount = (excess: number, length: number) => Math.min(length, Math.max(1, Math.ceil(excess * length)));
  fit((excess) => {
    const old = Object.values(next.hours).flat().map((e) => e[0]).filter((hour) => hour < now - KEEP_HOURS_MS).sort((a, b) => a - b);
    if (old.length === 0) return null;
    const upTo = old[cutCount(excess, old.length) - 1]!;
    return { ...next, ...foldHours(next.hours, next.days, (hour) => hour > upTo) };
  });
  fit((excess) => {
    const ids = Object.keys(next.threads).sort((a, b) => (liveThreads[a]?.updatedAt ?? 0) - (liveThreads[b]?.updatedAt ?? 0));
    if (ids.length === 0) return null;
    const threads = { ...next.threads };
    for (const id of ids.slice(0, cutCount(excess, ids.length))) delete threads[id];
    return { ...next, threads };
  });
  fit((excess) => {
    const old = Object.values(next.days).flat().map((e) => e[0]).sort((a, b) => a - b);
    if (old.length === 0) return null;
    const upTo = old[cutCount(excess, old.length) - 1]!;
    const days: Record<string, CostEntry[]> = {};
    for (const [id, list] of Object.entries(next.days)) {
      const rest = list.filter((e) => e[0] > upTo);
      if (rest.length > 0) days[id] = rest;
    }
    return { ...next, days, since: Math.max(next.since ?? 0, upTo + DAY_MS) };
  });
  return next;
}

/** One provider's cost in each interval of the bounds, and everything before them. */
export interface ProviderCosts {
  providerId: string;
  sums: number[];
  before: number;
}

/** Per provider, the cost in each interval of ascending `bounds` (hours by start, days by noon). */
export function costByBounds(state: Pick<CostState, "hours" | "days">, bounds: readonly number[]): ProviderCosts[] {
  const n = Math.max(0, bounds.length - 1);
  const result = new Map<string, ProviderCosts>();
  const add = (providerId: string, at: number, usd: number) => {
    const i = intervalOf(bounds, at);
    if (i >= n) return;
    let p = result.get(providerId);
    if (p === undefined) {
      p = { providerId, sums: Array.from({ length: n }, () => 0), before: 0 };
      result.set(providerId, p);
    }
    if (i < 0) p.before += usd;
    else p.sums[i]! += usd;
  };
  for (const [providerId, list] of Object.entries(state.days)) for (const [day, usd] of list) add(providerId, day + DAY_MS / 2, usd);
  for (const [providerId, list] of Object.entries(state.hours)) for (const [hour, usd] of list) add(providerId, hour, usd);
  return [...result.values()].sort((a, b) => a.providerId.localeCompare(b.providerId));
}

/** A thread's cost over a period: its booked cost in the share of its tokens that fell in the period. */
export function threadPeriodCost(cost: number | undefined, periodAll: number, sumAll: number): number | undefined {
  if (cost === undefined || sumAll <= 0) return undefined;
  return cost * Math.min(1, periodAll / sumAll);
}

/**
 * A thread's whole booked cost. `since` is set when some of its tokens came
 * before costs were counted, the first day included: its hours are not told
 * apart. None while part of its growth waits for a price: the sum would be
 * too low without saying so.
 */
export function threadCost(state: Pick<CostState, "since" | "threads" | "unpriced">, threadId: string, entry: Pick<ThreadEntry, "sumAll" | "days" | "firstDay">): { usd: number; since: number | null } | undefined {
  const usd = state.threads[threadId];
  if (usd === undefined || state.unpriced?.some((g) => g.threadId === threadId)) return undefined;
  const { since } = state;
  if (since === null) return { usd, since: null };
  const first = threadFirstDay(entry);
  return { usd, since: first === undefined || first < since ? since : null };
}

/** «$0.42», «$12», «$1.2k». */
export function formatUsd(usd: number): string {
  if (usd < 0.005) return "<$0.01";
  if (usd < 10) return `$${usd.toFixed(2)}`;
  if (usd < 1000) return `$${Math.round(usd)}`;
  return `$${(usd / 1000).toFixed(usd < 10_000 ? 1 : 0)}k`;
}
