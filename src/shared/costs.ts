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

import type { ThreadEntry, TokenState, TokenSums } from "./tokens";
import { addToBucket, byteLength, dayStart, hourStart, intervalOf, isCount, threadFirstDay, TOKEN_RETENTION_MS, TOKEN_VALUE_BYTES } from "./tokens";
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
  /**
   * Per provider, the UTC hours in which growth was left out for good
   * (`apiCost` off, no model known, dropped from `unpriced`), ascending: sums
   * that hold one are too low.
   */
  gaps?: Record<string, number[]>;
  /**
   * Whatever is missing from the sums since this time is in `unpriced` or
   * `gaps`; 0 when the ledger began with the install's first tokens. Absent in
   * a ledger from before 0.4.102, which dropped waiting growth without a mark.
   */
  reliableFrom?: number;
  /** Per provider, the tokens that passed through the ledger, priced or not (`reconciled`). */
  counted?: Record<string, number>;
  /**
   * Per thread whose every turn so far was proven (`provenTurn`): its counted
   * tokens and where its last proven turn completed. One unproven growth
   * drops the thread for good, as its cost may then miss something.
   */
  covered?: Record<string, [sumAll: number, completed: number]>;
  /** Threads with growth left out for good: their cost is a part. */
  partial?: string[];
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

/**
 * The ledger with `list` as its unpriced growth: one entry per model, thread
 * and hour, bounded by age and count. An entry that drops leaves a gap in its
 * hour: its tokens are never priced.
 */
export function withUnpriced(state: CostState, list: readonly ModelGrowth[], now: number): CostState {
  const merged = new Map<string, ModelGrowth>();
  const dropped: ModelGrowth[] = [];
  for (const g of list) {
    const at = hourStart(g.at);
    if (at < now - UNPRICED_MS) {
      dropped.push(g);
      continue;
    }
    const key = `${g.model}\n${g.threadId}\n${at}`;
    const same = merged.get(key);
    merged.set(key, same === undefined ? { ...g, at } : { ...same, work: same.work + g.work, all: same.all + g.all, out: same.out + g.out });
  }
  const kept = [...merged.values()].sort((a, b) => a.at - b.at);
  dropped.push(...kept.splice(0, Math.max(0, kept.length - UNPRICED_MAX)));
  return withGaps({ ...state, unpriced: kept }, dropped);
}

const withGaps = (state: CostState, dropped: readonly ModelGrowth[]) => dropped.reduce((next, g) => withPartialThread(withGap(next, g.providerId, g.at), g.threadId), state);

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
  if (state.gaps?.[providerId]?.some((hour) => hour >= start)) return null;
  if (state.days[providerId]?.some(([day]) => day + DAY_MS > start)) return null;
  const usd = (state.hours[providerId] ?? []).reduce((sum, [hour, cost]) => (hour >= start ? sum + cost : sum), 0);
  return usd > 0 ? usd : null;
}

/** The gap hours kept per provider, the newest. */
const GAPS_MAX = 200;

/** The ledger with growth of `providerId` at `at` marked as left out. Past the bound the oldest hours drop and `reliableFrom` moves past them. */
export function withGap(state: CostState, providerId: string, at: number): CostState {
  const hours = [...new Set([...(state.gaps?.[providerId] ?? []), hourStart(at)])].sort((a, b) => a - b);
  const lost = hours.splice(0, Math.max(0, hours.length - GAPS_MAX)).at(-1);
  const next = { ...state, gaps: { ...state.gaps, [providerId]: hours } };
  return lost === undefined ? next : reliableAfter(next, lost + HOUR_MS);
}

/** What was left out before `at` is no longer told. A ledger without `reliableFrom` tells none of it anyway. */
function reliableAfter(state: CostState, at: number): CostState {
  return state.reliableFrom === undefined ? state : { ...state, reliableFrom: Math.max(state.reliableFrom, at) };
}

/** The ledger with a thread's cost marked as a part, and its turns no longer proven. */
export function withPartialThread(state: CostState, threadId: string): CostState {
  const next = withoutCovered(state, threadId);
  return next.partial?.includes(threadId) ? next : { ...next, partial: [...(next.partial ?? []), threadId] };
}

export function withoutCovered(state: CostState, threadId: string): CostState {
  if (state.covered === undefined || !Object.hasOwn(state.covered, threadId)) return state;
  const { [threadId]: _, ...covered } = state.covered;
  return { ...state, covered };
}

/** The ledger with `all` more tokens of `providerId` passed through it. */
export function withCounted(state: CostState, providerId: string, all: number): CostState {
  return { ...state, counted: { ...state.counted, [providerId]: (state.counted?.[providerId] ?? 0) + all } };
}

/**
 * The ledger as read from storage, held against the token buckets. The
 * tokens are written first, so a plugin reload between the two writes leaves
 * more tokens there than passed through here: a gap, at the provider's newest
 * hour, as the lost one is not known. A ledger from before 0.4.102 becomes
 * reliable now; with no tokens yet it is reliable from the start.
 */
export function reconciled(state: CostState, tokens: Pick<TokenState, "hours" | "days">, now: number): CostState {
  let next = state;
  const counted: Record<string, number> = {};
  const buckets = [...Object.entries(tokens.days), ...Object.entries(tokens.hours)];
  for (const [providerId, list] of buckets) counted[providerId] = list.reduce((sum, e) => sum + e[2], counted[providerId] ?? 0);
  if (state.counted !== undefined) {
    for (const [providerId, all] of Object.entries(counted)) {
      if (all <= (state.counted[providerId] ?? 0)) continue;
      const newest = Math.max(...buckets.filter(([id]) => id === providerId).flatMap(([, list]) => list.map((e) => e[0])));
      next = withGap(next, providerId, newest);
    }
  }
  return { ...next, counted, reliableFrom: state.reliableFrom ?? (buckets.length === 0 ? 0 : now) };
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

function keepThreads(state: CostState, keep: (threadId: string) => boolean): CostState {
  return {
    ...state,
    ...(state.covered === undefined ? {} : { covered: Object.fromEntries(Object.entries(state.covered).filter(([id]) => keep(id))) }),
    ...(state.partial === undefined ? {} : { partial: state.partial.filter(keep) }),
  };
}

/**
 * Cuts the ledger to `maxBytes`, cheapest loss first: older hours fold into
 * days (period sums keep their totals), then the costs of the least recently
 * updated threads drop, then the oldest days drop and `since` moves past them,
 * so periods from before read as partial, then the oldest waiting growth
 * becomes gaps. Each step drops in proportion to the excess.
 */
export function fitCost(state: CostState, liveThreads: Readonly<Record<string, { updatedAt: number }>>, now: number, maxBytes: number): CostState {
  // What is kept per thread goes with the thread.
  const ofLive = (s: CostState) => keepThreads(s, (id) => Object.hasOwn(liveThreads, id));
  let next = ofLive(state);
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
    const cut = new Set(ids.slice(0, cutCount(excess, ids.length)));
    for (const id of cut) delete threads[id];
    const covered = Object.entries(next.covered ?? {}).filter(([id]) => !cut.has(id));
    return { ...next, threads, covered: Object.fromEntries(covered) };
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
    return reliableAfter({ ...next, days, since: Math.max(next.since ?? 0, upTo + DAY_MS) }, upTo + DAY_MS);
  });
  fit((excess) => {
    const waiting = next.unpriced ?? [];
    if (waiting.length === 0) return null;
    const cut = cutCount(excess, waiting.length);
    return ofLive(withGaps({ ...next, unpriced: waiting.slice(cut) }, waiting.slice(0, cut)));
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

/** What is missing from one provider's costs, by interval of the bounds; -1 is everything before them. */
export interface CostCoverage {
  providerId: string;
  /** `[interval, tokens]` that wait for a price, ascending. */
  pending: Array<[number, number]>;
  /** Intervals with growth left out for good, ascending. */
  missed: number[];
}

/** Per provider with something missing, where it is; a provider that is not here has all it counted since `reliableFrom` priced. */
export function coverageByBounds(state: Pick<CostState, "unpriced" | "gaps">, bounds: readonly number[]): CostCoverage[] {
  const n = Math.max(0, bounds.length - 1);
  const result = new Map<string, { pending: Map<number, number>; missed: Set<number> }>();
  const at = (providerId: string, ms: number, note: (i: number, of: { pending: Map<number, number>; missed: Set<number> }) => void) => {
    const i = Math.max(-1, intervalOf(bounds, ms));
    if (i >= n) return;
    const of = result.get(providerId) ?? { pending: new Map<number, number>(), missed: new Set<number>() };
    result.set(providerId, of);
    note(i, of);
  };
  for (const g of state.unpriced ?? []) at(g.providerId, g.at, (i, { pending }) => pending.set(i, (pending.get(i) ?? 0) + g.all));
  for (const [providerId, hours] of Object.entries(state.gaps ?? {})) for (const hour of hours) at(providerId, hour, (i, { missed }) => missed.add(i));
  return [...result]
    .map(([providerId, { pending, missed }]) => ({ providerId, pending: [...pending].sort((a, b) => a[0] - b[0]), missed: [...missed].sort((a, b) => a - b) }))
    .sort((a, b) => a.providerId.localeCompare(b.providerId));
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
 * too low without saying so. `partial` when some of its tokens were left out
 * for good.
 */
export function threadCost(
  state: Pick<CostState, "since" | "threads" | "unpriced" | "partial" | "covered">,
  threadId: string,
  entry: Pick<ThreadEntry, "sumAll" | "days" | "firstDay">,
): { usd: number; since: number | null; partial?: true } | undefined {
  const usd = state.threads[threadId];
  if (usd === undefined || state.unpriced?.some((g) => g.threadId === threadId)) return undefined;
  const { since } = state;
  const first = threadFirstDay(entry);
  // A thread proven from its first turn has nothing from before.
  const whole = since === null || state.covered?.[threadId]?.[0] === entry.sumAll || (first !== undefined && first >= since);
  return { usd, since: whole ? null : since, ...(state.partial?.includes(threadId) ? { partial: true } : {}) };
}

/** «$0.42», «$12», «$1.2k». */
export function formatUsd(usd: number): string {
  if (usd < 0.005) return "<$0.01";
  if (usd < 10) return `$${usd.toFixed(2)}`;
  if (usd < 1000) return `$${Math.round(usd)}`;
  return `$${(usd / 1000).toFixed(usd < 10_000 ? 1 : 0)}k`;
}
