// The Tokens tab and the home page widget, as data: local day bounds for the
// `tokenDays` RPC, period sums, the agent rows and the heatmap cells. Pure:
// no SDK and no React, so tests drive it with fixed clocks.

import { accountGroups } from "../shared/accounts";
import type { LimitsSnapshot, ProviderLimits, TokenDays, TokenMarks } from "../shared/contract";
import { planText } from "../shared/plan";
import type { TokenSums } from "../shared/tokens";
import { planPrice } from "../shared/plan-prices";
import { MONTH_MS, subscriptionPrice } from "../shared/subscription-prices";
import { HOUR_MS } from "../shared/windows";

export const TOKEN_PERIODS = ["all", "d30", "d7", "today"] as const;
export type TokenPeriod = (typeof TOKEN_PERIODS)[number];
export const DEFAULT_TOKEN_PERIOD: TokenPeriod = "d30";

/** The weeks the RPC asks for, a year; the heatmap shows those with data, as many of the last ones as fit. */
export const HEAT_WEEKS = 52;
/** The heatmap's fewest columns: a new install's one or two weeks would not read as a grid. */
const MIN_HEAT_WEEKS = 4;
/** Days in each period other than `all`. */
const PERIOD_DAYS: Record<Exclude<TokenPeriod, "all">, number> = { today: 1, d7: 7, d30: 30 };

/**
 * Local midnights from the Monday `weeks - 1` weeks before this week's Monday
 * to tomorrow's midnight: interval `i` is a local day, Monday-first, so day
 * `i` sits in week column `floor(i / 7)` and weekday row `i % 7`. Built from
 * calendar dates, so a DST change gives a 23- or 25-hour day.
 */
export function dayBounds(now: number, weeks = HEAT_WEEKS): number[] {
  const d = new Date(now);
  const weekday = (d.getDay() + 6) % 7;
  const first = d.getDate() - weekday - 7 * (weeks - 1);
  const days = 7 * (weeks - 1) + weekday + 1;
  return Array.from({ length: days + 1 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), first + i).getTime());
}

const zero = (): TokenSums => ({ work: 0, all: 0, out: 0 });

function addInto(target: TokenSums, [work, all, out]: readonly [number, number, number]): void {
  target.work += work;
  target.all += all;
  target.out += out;
}

type ProviderDays = TokenDays["providers"][number];

/** A provider's sums over a period: the last days, or everything with `all`. */
export function periodSums(p: ProviderDays, period: TokenPeriod): TokenSums {
  const sums = zero();
  const n = p.days.length;
  if (period === "all") {
    addInto(sums, [p.before.work, p.before.all, p.before.out]);
    for (const day of p.days) addInto(sums, day);
    return sums;
  }
  for (const day of p.days.slice(Math.max(0, n - PERIOD_DAYS[period]))) addInto(sums, day);
  return sums;
}

/** The share of tokens that were cache reads, 0–100; null without tokens. */
export function cachedPercent(s: TokenSums): number | null {
  return s.all > 0 ? Math.round(((s.all - s.work) / s.all) * 100) : null;
}

export interface TokenRow {
  providerId: string;
  /** The chosen period's sums. */
  sums: TokenSums;
  /** Every period, for the wide table. */
  periods: Record<TokenPeriod, TokenSums>;
  /** The provider's plans across hosts, e.g. ["Max"]; empty when none is known. */
  plans: string[];
}

export interface HeatCell {
  /** Epoch ms of the local day's start. */
  start: number;
  all: number;
  /** The provider with the most tokens that day; null on an empty day. */
  top: string | null;
  /** That provider's share of the day, 0–1. */
  topShare: number;
  /** 0 for none, else 1–4 by the square root of the day's share of the busiest day. */
  level: 0 | 1 | 2 | 3 | 4;
  /** The day is before the earliest bucket: no data, not zero. */
  noData: boolean;
  /** Output tokens; null unless the whole day was counted with its output. */
  out: number | null;
  /** The estimated cost at API prices; null without prices, or for a day before costs were counted in full. */
  usd: number | null;
  /** Some of the day's tokens are known to be missing from `usd`. */
  usdPart: boolean;
}

export interface TokensModel {
  total: TokenSums;
  /** Whether `total.out` holds every output token of the period; else in and out are not shown. */
  inOutKnown: boolean;
  rows: TokenRow[];
  /** One per interval of the bounds, oldest first. */
  cells: HeatCell[];
  /** Providers that lead at least one shown day, in row order: the legend. */
  legend: string[];
}

/** Plan names per provider from every host's limits, deduplicated in host order. */
export function plansByProvider(snapshot: LimitsSnapshot | undefined): Map<string, string[]> {
  const plans = new Map<string, string[]>();
  for (const host of snapshot?.hosts ?? []) {
    for (const p of host.providers) {
      const text = planText(p.planLabel, p.planMultiplier);
      if (text === null) continue;
      const list = plans.get(p.providerId) ?? [];
      if (!list.includes(text)) list.push(text);
      plans.set(p.providerId, list);
    }
  }
  return plans;
}

/** The start of the period: its first day, or the earliest data for `all`. */
function periodStart(data: TokenDays, bounds: readonly number[], period: TokenPeriod): number {
  return periodFrom(bounds, period) ?? data.since ?? Number.POSITIVE_INFINITY;
}

/**
 * The view for one period. `hidden` providers are left out everywhere, as
 * the limits are. Rows are sorted by the period's tokens, most first; a
 * provider with none in the period stays in the table only for `all`'s sake
 * when the period is `all`.
 */
export function tokensModel(
  data: TokenDays,
  bounds: readonly number[],
  period: TokenPeriod,
  plans: Map<string, string[]> = new Map(),
  hidden: readonly string[] = [],
): TokensModel {
  const providers = data.providers.filter((p) => !hidden.includes(p.providerId));
  const total = zero();
  const rows: TokenRow[] = [];
  for (const p of providers) {
    const periods = Object.fromEntries(TOKEN_PERIODS.map((k) => [k, periodSums(p, k)])) as Record<TokenPeriod, TokenSums>;
    const sums = periods[period];
    total.work += sums.work;
    total.all += sums.all;
    total.out += sums.out;
    if (sums.all > 0 || sums.work > 0) rows.push({ providerId: p.providerId, sums, periods, plans: plans.get(p.providerId) ?? [] });
  }
  rows.sort((a, b) => b.sums.all - a.sums.all || a.providerId.localeCompare(b.providerId));
  const inOutKnown = data.outSince !== null && data.outSince <= periodStart(data, bounds, period);
  const cells = heatCells(data, providers, bounds, hidden);
  const leaders = new Set(cells.map((c) => c.top).filter((t): t is string => t !== null));
  const order = [...rows.map((r) => r.providerId), ...providers.map((p) => p.providerId)];
  const legend = [...new Set(order)].filter((id) => leaders.has(id));
  return { total, inOutKnown, rows, cells, legend };
}

function heatCells(data: TokenDays, providers: readonly ProviderDays[], bounds: readonly number[], hidden: readonly string[]): HeatCell[] {
  const { since, outSince, costSince = null } = data;
  const costs = data.costs?.filter((p) => !hidden.includes(p.providerId)) ?? [];
  const coverage = data.costCoverage?.filter((p) => !hidden.includes(p.providerId)) ?? [];
  const n = Math.max(0, bounds.length - 1);
  const totals = Array.from({ length: n }, (_, i) => providers.reduce((sum, p) => sum + (p.days[i]?.[1] ?? 0), 0));
  const max = Math.max(0, ...totals);
  return totals.map((all, i) => {
    let top: string | null = null;
    let topAll = 0;
    for (const p of providers) {
      const v = p.days[i]?.[1] ?? 0;
      if (v > topAll) {
        top = p.providerId;
        topAll = v;
      }
    }
    const level = all <= 0 || max <= 0 ? 0 : (Math.max(1, Math.ceil(Math.sqrt(all / max) * 4)) as 1 | 2 | 3 | 4);
    // A day that ends before the earliest bucket has no data; the day that holds it has some.
    const noData = since === null || bounds[i + 1]! <= since;
    const from = (at: number | null) => at !== null && at <= bounds[i]!;
    const usd = costs.reduce((sum, p) => sum + (p.sums[i] ?? 0), 0);
    return {
      start: bounds[i]!,
      all,
      top,
      topShare: all > 0 ? topAll / all : 0,
      level,
      noData: noData && all <= 0,
      out: from(outSince) ? providers.reduce((sum, p) => sum + (p.days[i]?.[2] ?? 0), 0) : null,
      // Tokens of models without a known price cost nothing here: no figure rather than $0.
      usd: from(costSince) && usd > 0 ? usd : null,
      usdPart: coverage.some((c) => c.missed.includes(i) || c.pending.some(([at]) => at === i)),
    };
  });
}

/** The cells to show: from the Monday of the first week with data, or the last `fit` weeks when fewer fit. The cells start on a Monday. */
export function heatShown(cells: readonly HeatCell[], fit: number): readonly HeatCell[] {
  const weeks = Math.ceil(cells.length / 7);
  const first = cells.findIndex((c) => !c.noData);
  const withData = first < 0 ? 0 : weeks - Math.floor(first / 7);
  return cells.slice(7 * Math.max(0, weeks - Math.max(MIN_HEAT_WEEKS, Math.min(withData, fit))));
}

/**
 * The months over the shown cells: the column each begins in (the week that
 * holds its 1st) and a day of it. The first one is left out when the next
 * begins a column later, as their names would run together.
 */
export function heatMonths(shown: readonly HeatCell[]): { week: number; day: number }[] {
  const months: { week: number; day: number }[] = [];
  for (let week = 0; 7 * week < shown.length; week++) {
    const day = shown[Math.min(7 * week + 6, shown.length - 1)]!.start;
    const last = months.at(-1);
    if (last === undefined || new Date(last.day).getMonth() !== new Date(day).getMonth()) months.push({ week, day });
  }
  return months[1]?.week === 1 ? months.slice(1) : months;
}

/** Why one provider's cost over a period may be too low. */
export interface CostGap {
  providerId: string;
  /** Some of its tokens wait for a price. */
  waits: boolean;
  /** How many, when that is all that is missing; else null. */
  pending: number | null;
  /** They are all its tokens of the period. */
  none: boolean;
  /** Some were left out for good. */
  missed: boolean;
  /**
   * It used tokens in the period before `at`: `booked`, before costs were
   * counted; `kept`, before what is missing was kept track of.
   */
  from: { at: number; of: "booked" | "kept" } | null;
}

/** The period's estimated cost at API prices; null when the server sends none (`apiCost` off). */
export interface PeriodCost {
  usd: number;
  /** The providers whose part is not known to be whole, in the answer's order. */
  gaps: CostGap[];
  /** No cost was booked yet. */
  none: boolean;
}

/** The intervals of a period, oldest first; -1 is everything before the bounds. */
function periodIntervals(bounds: readonly number[], period: TokenPeriod): number[] {
  const n = bounds.length - 1;
  const first = period === "all" ? -1 : Math.max(0, n - PERIOD_DAYS[period]);
  return Array.from({ length: n - first }, (_, i) => first + i);
}

/** Where a provider's cost over the period is not known to be whole; null when it is. An answer without the coverage proves nothing. */
function costGap(data: TokenDays, bounds: readonly number[], period: TokenPeriod, p: ProviderDays): CostGap | null {
  const intervals = periodIntervals(bounds, period);
  const used = intervals.filter((i) => (i < 0 ? p.before.all : (p.days[i]?.[1] ?? 0)) > 0);
  if (used.length === 0) return null;
  const { costCoverage, costSince: booked = null, costReliableFrom: kept = null } = data;
  if (costCoverage === undefined || kept === null) return { providerId: p.providerId, waits: false, pending: null, none: false, missed: true, from: null };
  const own = costCoverage.find((c) => c.providerId === p.providerId);
  const waiting = own?.pending.reduce((sum, [i, tokens]) => (used.includes(i) ? sum + tokens : sum), 0) ?? 0;
  // Also on a day without tokens: after 40 days those are kept by UTC day, which can be the one before.
  const missed = own?.missed.some((i) => intervals.includes(i)) ?? false;
  const early = used.some((i) => (i < 0 ? kept > 0 : bounds[i]! < kept));
  if (waiting <= 0 && !missed && !early) return null;
  const from: CostGap["from"] = !early ? null : booked !== null && used.some((i) => i < 0 || bounds[i]! < booked) ? { at: booked, of: "booked" } : { at: kept, of: "kept" };
  const total = used.reduce((sum, i) => sum + (i < 0 ? p.before.all : p.days[i]![1]), 0);
  const exact = waiting > 0 && !missed && !early;
  return { providerId: p.providerId, waits: waiting > 0, pending: exact ? waiting : null, none: exact && waiting >= total, missed, from };
}

/** A provider's cost over the intervals. */
const costOver = (p: NonNullable<TokenDays["costs"]>[number], intervals: readonly number[]) => intervals.reduce((sum, i) => sum + (i < 0 ? p.before : (p.sums[i] ?? 0)), 0);

export function periodCost(data: TokenDays, bounds: readonly number[], period: TokenPeriod, hidden: readonly string[] = []): PeriodCost | null {
  if (data.costs === undefined) return null;
  const intervals = periodIntervals(bounds, period);
  const usd = data.costs.filter((p) => !hidden.includes(p.providerId)).reduce((sum, p) => sum + costOver(p, intervals), 0);
  const gaps = data.providers.filter((p) => !hidden.includes(p.providerId)).map((p) => costGap(data, bounds, period, p)).filter((g) => g !== null);
  return { usd, gaps, none: (data.costSince ?? null) === null };
}

/** The monthly price each provider is compared with, and where it came from. */
export interface SubscriptionPrices {
  prices: Record<string, number>;
  /** Providers priced by their plan, not the setting: the plan names, joined. */
  plans: Record<string, string>;
}

/**
 * The setting's prices, then, for a provider it does not name, the public
 * price of its plan (`plan-prices.ts`) summed over its accounts (hosts that
 * share an account count once). A host where the provider is not installed or
 * signed out counts only while no host is signed in: the poller unlinks it
 * from the account it had. A provider with an account whose plan has no known
 * price gets none.
 */
export function subscriptionPrices(setting: Readonly<Record<string, number>>, snapshot: LimitsSnapshot | undefined): SubscriptionPrices {
  const prices: Record<string, number> = { ...setting };
  const plans: Record<string, string> = {};
  const hosts = snapshot?.hosts ?? [];
  const accounts = new Map<string, ProviderLimits[][]>();
  for (const { providerId, members } of accountGroups(hosts)) {
    if (subscriptionPrice(setting, providerId) !== null) continue;
    const answers = members.map((i) => hosts[i]!.providers.find((p) => p.providerId === providerId)!);
    accounts.set(providerId, [...(accounts.get(providerId) ?? []), answers]);
  }
  for (const [providerId, all] of accounts) {
    const planOf = (answers: ProviderLimits[]) => {
      const p = answers.find((x) => x.planLabel && x.planMultiplier) ?? answers.find((x) => x.planLabel);
      return p === undefined ? null : planText(p.planLabel, p.planMultiplier);
    };
    const signedIn = all.filter((answers) => answers.some((p) => p.status === "ok" || p.status === "error"));
    const names = signedIn.length > 0 ? signedIn.map(planOf) : all.map(planOf).filter((n) => n !== null).slice(0, 1);
    const known = names.map((n) => planPrice(providerId, n));
    if (known.length === 0 || known.includes(null)) continue;
    prices[providerId.toLowerCase()] = known.reduce<number>((sum, price) => sum + price!, 0);
    plans[providerId.toLowerCase()] = [...new Set(names)].join(" + ");
  }
  return { prices, plans };
}

/** One provider's payback: the period's cost at API prices against its subscription for the same time. */
export interface PaybackRow {
  providerId: string;
  /** The period's cost at API prices. */
  usd: number;
  /** The subscription's monthly price from the setting. */
  price: number;
  /** The subscription's price for the time compared. */
  planUsd: number;
  /** `usd / planUsd`: above 1 the subscription pays off. */
  ratio: number;
}

/**
 * Payback per provider with a price in `subscriptionPrices`, most first, for
 * the providers whose cost over the period is whole (`costGap`) and only once
 * the earlier threads are counted. The subscription is prorated from the
 * later of the period's start and the first counted token until `now`; under
 * an hour of it compares too little and gives no rows.
 */
export function payback(
  data: TokenDays,
  bounds: readonly number[],
  period: TokenPeriod,
  prices: Readonly<Record<string, number>>,
  now: number,
  hidden: readonly string[] = [],
): PaybackRow[] {
  const cost = periodCost(data, bounds, period, hidden);
  if (cost === null || cost.none || data.since === null || !data.backfillDone) return [];
  const span = now - Math.max(data.since, periodStart(data, bounds, period));
  if (span < HOUR_MS) return [];
  const intervals = periodIntervals(bounds, period);
  const rows: PaybackRow[] = [];
  for (const p of data.costs!) {
    const price = subscriptionPrice(prices, p.providerId);
    if (price === null || hidden.includes(p.providerId) || cost.gaps.some((g) => g.providerId === p.providerId)) continue;
    const usd = costOver(p, intervals);
    const planUsd = (price * span) / MONTH_MS;
    rows.push({ providerId: p.providerId, usd, price, planUsd, ratio: usd / planUsd });
  }
  return rows.sort((a, b) => b.usd - a.usd);
}

/** The local start of a period, or null for `all` (everything the counter saw). */
export function periodFrom(bounds: readonly number[], period: TokenPeriod): number | null {
  if (period === "all") return null;
  return bounds[Math.max(0, bounds.length - 1 - PERIOD_DAYS[period])]!;
}

/** Below this used share a whole-percent reading is too coarse for tokens per percent. */
const MIN_USED_PERCENT = 3;
/** Below this one the whole-percent reading still shifts the estimate by over a tenth: it is marked rough. */
const ROUGH_USED_PERCENT = 10;

/** A provider's current weekly (or 5-hour) window, when one account holds it. */
export interface WeeklyWindow {
  providerId: string;
  /** When the window began: its reset minus a week. */
  start: number;
  usedPercent: number;
}

/**
 * Per provider, the current window of `durationMs` (a week, or `5 * HOUR_MS`;
 * no model tag) of the hosts that answered `ok`. Tokens are counted per provider across every host, so a
 * provider signed in to two different accounts gets none: the sum would mix
 * them. Hidden providers are left out.
 */
export function currentWindows(snapshot: LimitsSnapshot | undefined, hidden: readonly string[], now: number, durationMs: number): WeeklyWindow[] {
  const hosts = snapshot?.hosts ?? [];
  const weekly = (p: ProviderLimits) =>
    p.status === "ok" ? p.windows.find((w) => w.durationMs === durationMs && w.model === null && w.resetsAt !== null && w.resetsAt > now) : undefined;
  const found = new Map<string, WeeklyWindow[]>();
  for (const { providerId, members } of accountGroups(hosts)) {
    if (hidden.includes(providerId)) continue;
    const w = members.map((i) => hosts[i]!.providers.find((p) => p.providerId === providerId)).map((p) => (p === undefined ? undefined : weekly(p))).find((x) => x !== undefined);
    if (w === undefined) continue;
    found.set(providerId, [...(found.get(providerId) ?? []), { providerId, start: w.resetsAt! - durationMs, usedPercent: w.usedPercent }]);
  }
  return [...found.values()].filter((list) => list.length === 1).map((list) => list[0]!);
}

/** What one percent of a weekly window is worth. */
export interface PerPercent {
  providerId: string;
  /** The window's tokens so far, cache reads included, and those without them. */
  tokens: number;
  work: number;
  usedPercent: number;
  leftPercent: number;
  /** Tokens without cache reads per percent: with them the figure mostly tells how often the context was read again. */
  workPerPercent: number;
  /** The cost at API prices per percent; null when the window is not priced in full. */
  usdPerPercent: number | null;
  /** The used share is small, so its rounding shifts the figures much. */
  rough: boolean;
  start: number;
}

/**
 * Joins the weekly windows with `tokenMarks` (asked with each window's
 * `start` in order). A window that began before the counted history, or
 * one used below 3 %, or one without tokens, gives nothing.
 */
export function perPercent(windows: readonly WeeklyWindow[], marks: TokenMarks | undefined): PerPercent[] {
  if (marks === undefined || !marks.backfillDone || marks.since === null) return [];
  const rows: PerPercent[] = [];
  windows.forEach((w, i) => {
    if (w.start < marks.since! || w.usedPercent < MIN_USED_PERCENT) return;
    const p = marks.providers.find((x) => x.providerId === w.providerId);
    const tokens = p?.sums[i] ?? 0;
    const work = p?.work[i] ?? 0;
    if (work <= 0) return;
    const usd = p?.usd[i] ?? null;
    rows.push({
      providerId: w.providerId,
      tokens,
      work,
      usedPercent: w.usedPercent,
      leftPercent: Math.max(0, 100 - w.usedPercent),
      workPerPercent: work / w.usedPercent,
      usdPerPercent: usd === null ? null : usd / w.usedPercent,
      rough: w.usedPercent < ROUGH_USED_PERCENT,
      start: w.start,
    });
  });
  return rows;
}
