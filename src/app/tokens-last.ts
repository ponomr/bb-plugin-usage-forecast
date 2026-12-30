// The Tokens widget's last answer, kept per device, so the home page opens
// with the numbers it showed last instead of an empty card; the fresh answer
// replaces them. An answer for other days (yesterday's) is not shown. Holds sums per provider and plan names: no thread titles, no
// host names.

import { usageForecastContract, type LimitsSnapshot, type TokenDays } from "../shared/contract";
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
