// Thread cost at API prices: an estimate, not a bill. The pure core shared by
// the server counter, the RPC and the app. No SDK import.
//
// Prices come from LiteLLM's public price table (`apiPrices` setting, see
// src/server/prices.ts). A thread's growth is priced by the model of its
// latest turn when the counter books it: bb's token events name no model, the
// turn request does. The counter books one event per thread at a time (bb
// keeps only the newest), so the whole growth lands in that event's hour.
//
// Input is priced as `work - out` (Claude Code's cache writes are in it at the
// input price, an underestimate), cache reads as `all - work`, output as `out`.

import type { TokenSums } from "./tokens";
import { intervalOf, TOKEN_RETENTION_MS } from "./tokens";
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
  /** When the first cost was booked; periods from before it are partial. Null until then. */
  since: number | null;
  hours: Record<string, CostEntry[]>;
  days: Record<string, CostEntry[]>;
  /** Each thread's booked cost, for its share of a period. */
  threads: Record<string, number>;
}

export function emptyCostState(): CostState {
  return { since: null, hours: {}, days: {}, threads: {} };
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

const hourStart = (ms: number) => Math.floor(ms / HOUR_MS) * HOUR_MS;
const dayStart = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;

function addTo(list: readonly CostEntry[], start: number, usd: number): CostEntry[] {
  const index = list.findIndex((e) => e[0] === start);
  if (index === -1) return [...list, [start, usd] as CostEntry].sort((a, b) => a[0] - b[0]);
  const next = [...list];
  next[index] = [start, next[index]![1] + usd];
  return next;
}

/**
 * Books `usd` for a thread's growth at `at`. Hours past the token retention
 * fold into UTC days; threads not in `liveThreads` (the token table) drop.
 */
export function addCost(
  state: CostState,
  booking: { providerId: string; threadId: string; at: number; usd: number },
  liveThreads: ReadonlySet<string>,
  now: number,
): CostState {
  const { providerId, threadId, at, usd } = booking;
  const cutoff = now - TOKEN_RETENTION_MS;
  const hours: Record<string, CostEntry[]> = {};
  const days: Record<string, CostEntry[]> = { ...state.days };
  const withNew = { ...state.hours, [providerId]: addTo(state.hours[providerId] ?? [], hourStart(at), usd) };
  for (const [id, list] of Object.entries(withNew)) {
    const kept: CostEntry[] = [];
    for (const e of list) {
      if (e[0] >= cutoff) kept.push(e);
      else days[id] = addTo(days[id] ?? [], dayStart(e[0]), e[1]);
    }
    if (kept.length > 0) hours[id] = kept;
  }
  const threads: Record<string, number> = {};
  for (const [id, cost] of Object.entries(state.threads)) if (liveThreads.has(id)) threads[id] = cost;
  threads[threadId] = (threads[threadId] ?? 0) + usd;
  return { since: state.since ?? now, hours, days, threads };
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

/** «$0.42», «$12», «$1.2k». */
export function formatUsd(usd: number): string {
  if (usd < 0.005) return "<$0.01";
  if (usd < 10) return `$${usd.toFixed(2)}`;
  if (usd < 1000) return `$${Math.round(usd)}`;
  return `$${(usd / 1000).toFixed(usd < 10_000 ? 1 : 0)}k`;
}
