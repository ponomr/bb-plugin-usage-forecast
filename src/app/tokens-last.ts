// The Tokens widget's last answer, kept per device, so the home page opens
// with the numbers it showed last instead of an empty card; the fresh answer
// replaces them. Holds sums per provider and plan names: no thread titles, no
// host names.

import { usageForecastContract, type LimitsSnapshot, type TokenDays } from "../shared/contract";
import { intervalOf } from "../shared/tokens";
import { DAY_MS } from "../shared/windows";
import { readStored, removeStored, writeStored } from "./hooks";

export const LAST_KEY = "usage-forecast:tokensLast";

export interface LastTokens {
  /** The local midnights `data` was asked for. */
  bounds: number[];
  data: TokenDays;
  /** Only what the plans and their prices read. */
  snapshot: LimitsSnapshot;
  /** The two settings the numbers depend on: bb loads the settings after the first paint. */
  hidden: string[];
  prices: Record<string, number>;
}

function plansOnly(snapshot: LimitsSnapshot): LimitsSnapshot {
  return {
    ...snapshot,
    pollError: null,
    recentCompactions: [],
    hosts: snapshot.hosts.map((h) => ({
      ...h,
      name: null,
      pollError: null,
      providers: h.providers.map((p) => ({ ...p, message: null, windows: [] })),
    })),
  };
}

export function writeLast(last: LastTokens): void {
  writeStored(LAST_KEY, JSON.stringify({ ...last, snapshot: plansOnly(last.snapshot) }));
}

export function clearLast(): void {
  removeStored(LAST_KEY);
}

/** The stored answer, or null when there is none or another version wrote it in another shape. */
export function readLast(): LastTokens | null {
  try {
    const raw = JSON.parse(readStored(LAST_KEY) ?? "null") as LastTokens | null;
    if (raw === null) return null;
    const { bounds } = usageForecastContract.tokenDays.input.parse({ bounds: raw.bounds });
    const data = usageForecastContract.tokenDays.output.parse(raw.data);
    const snapshot = usageForecastContract.snapshot.output.parse(raw.snapshot);
    const { hidden, prices } = raw;
    // An answer from before 0.4.102 does not tell what its costs miss.
    if (data.costs !== undefined && data.costCoverage === undefined) return null;
    if (!Array.isArray(hidden) || typeof prices !== "object" || prices === null) return null;
    return { bounds, data, snapshot, hidden, prices };
  } catch {
    return null;
  }
}

/** `data` moved from the days it was asked for to `to`: a day that left the range joins `before`, a new one is empty. */
export function rebaseDays(data: TokenDays, from: readonly number[], to: readonly number[]): TokenDays {
  if (from.length === to.length && from.every((b, i) => b === to[i])) return data;
  const n = to.length - 1;
  // By each day's noon, so a changed clock or time zone still finds its day.
  const target = from.slice(0, -1).map((start) => intervalOf(to, start + DAY_MS / 2));
  const providers = data.providers.map((p) => {
    const before = { ...p.before };
    const days = Array.from({ length: n }, (): [number, number, number] => [0, 0, 0]);
    p.days.forEach(([work, all, out], i) => {
      const at = target[i] ?? -1;
      if (at < 0) {
        before.work += work;
        before.all += all;
        before.out += out;
      } else if (at < n) {
        const day = days[at]!;
        day[0] += work;
        day[1] += all;
        day[2] += out;
      }
    });
    return { ...p, days, before };
  });
  const costs = data.costs?.map((p) => {
    const sums = Array.from({ length: n }, () => 0);
    let before = p.before;
    p.sums.forEach((usd, i) => {
      const at = target[i] ?? -1;
      if (at < 0) before += usd;
      else if (at < n) sums[at]! += usd;
    });
    return { ...p, sums, before };
  });
  const moved = (i: number) => (i < 0 ? -1 : Math.max(-1, target[i] ?? -1));
  const costCoverage = data.costCoverage?.map((c) => {
    const pending = new Map<number, number>();
    for (const [i, tokens] of c.pending) if (moved(i) < n) pending.set(moved(i), (pending.get(moved(i)) ?? 0) + tokens);
    return { ...c, pending: [...pending], missed: [...new Set(c.missed.map(moved))].filter((i) => i < n) };
  });
  return { ...data, providers, ...(costs === undefined ? {} : { costs }), ...(costCoverage === undefined ? {} : { costCoverage }) };
}
