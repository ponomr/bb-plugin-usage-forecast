// Pure view logic for the sidebar-footer indicator: the worst window across
// every host, which the ring draws, and the providers grouped by host, which
// the card lists, one host per tab. A provider shared by several hosts
// (`sharedWith`) is one account: every one of its hosts lists it, from its
// newest answer, and the ring counts it once.

import type { HostLimits, LimitsSnapshot, PoolLimits, ProviderLimits } from "../shared/contract";
import { paceRank, type PaceState } from "../shared/pace";
import { formatClock, limitPercentText, providerName, statusText, windowLabel, type NameOf } from "./format";
import type { Strings } from "./i18n";
import { hostStale, keptFrom, windowView, withoutForecast } from "./model";
import { accountGroups, hostName } from "../shared/accounts";
import { isHidden } from "../shared/hidden-providers";
import { isPoolAccount, POOL_GROUP_ID, poolStaleAt, sourceHosts } from "./pool";

export interface WorstWindow {
  /** The host the window is listed under; null when only one source is shown, and for the pool. */
  hostName: string | null;
  /** The source host the window was found on (see `sourceHosts`); the header and the card match it. */
  hostId: string | null;
  /** The window is a pool account's, standing in for its provider (`accountPool` on `first`). */
  pool: boolean;
  providerId: string;
  label: string;
  model: string | null;
  usedPercent: number;
  resetsAt: number | null;
  /** The shown pace state; null for a window without a current pace. */
  state: PaceState | null;
  /** P4: when the window's data comes from a host that cannot be read now, the time it was measured; else null. */
  staleAt: number | null;
}

export interface IndicatorProvider {
  provider: ProviderLimits;
  /** The other hosts that share this provider's account. */
  alsoOn: string[];
  /** A pool account's number among the pool's accounts of its provider, and how many there are. */
  account?: { number: number; count: number };
}

export interface IndicatorGroup {
  /** The host's id; `POOL_GROUP_ID` for the pool. */
  hostId: string | null;
  /** The host's name; empty for the pool, whose tab name is a UI string. */
  hostName: string;
  pool: boolean;
  providers: IndicatorProvider[];
}

interface IndicatorView {
  worst: WorstWindow | null;
  /** Every current window of the `source` hosts, worst first. */
  ranked: WorstWindow[];
  /** The card's tabs: the hosts, and the pool first or last when it is on. */
  groups: IndicatorGroup[];
  /** The hosts the compact widgets draw from, a pool account standing in when the pool is first (`sourceHosts`). */
  source: IndicatorGroup[];
  /** The tab the card opens on: the pool when it is first, else the worst window's host. */
  defaultGroup: IndicatorGroup | undefined;
  /** True when more than one tab is shown: the card shows one at a time, picked by tabs. */
  showHosts: boolean;
  /** Hosts that cannot be read now and have nothing listed, by name. */
  unavailable: string[];
}

type Ranked = Pick<WorstWindow, "state" | "usedPercent" | "resetsAt">;

/**
 * Negative when `a` is worse than `b`: the worse shown state (no state ranks
 * as calm), then the higher used percent, then the nearer reset.
 */
export function compareWorst(a: Ranked, b: Ranked): number {
  const rank = (w: Ranked) => paceRank(w.state ?? "calm");
  return rank(b) - rank(a) || b.usedPercent - a.usedPercent || (a.resetsAt ?? Infinity) - (b.resetsAt ?? Infinity);
}

const EMPTY: IndicatorView = { worst: null, ranked: [], groups: [], source: [], defaultGroup: undefined, showHosts: false, unavailable: [] };

interface HostGroups {
  groups: IndicatorGroup[];
  /** Per listed provider, when its data is not current (see `WorstWindow.staleAt`). */
  staleAt: Map<ProviderLimits, number | null>;
  /** Hosts that cannot be read now and have nothing listed. */
  unavailable: HostLimits[];
}

/** Whether the host's answer counts: a host whose poll failed keeps its last good windows (`error` answers keep them), which show marked stale. */
const hasData = (p: ProviderLimits, host: HostLimits) => p.status === "ok" || (p.status === "error" && hostStale(host));

/** One group per host that lists a provider with windows; an account shared by hosts is listed on each from its newest answer. */
function hostGroups(hosts: readonly HostLimits[], now: number, hidden: readonly string[]): HostGroups {
  const providersOf = hosts.map((h) => (hostStale(h) ? withoutForecast(h.providers) : h.providers).filter((p) => !isHidden(hidden, p.providerId)));
  const groups: IndicatorProvider[][] = hosts.map(() => []);
  const listed = new Set<number>();
  const staleAt = new Map<ProviderLimits, number | null>();

  for (const { providerId, members } of accountGroups(hosts.map((h, i) => ({ hostId: h.hostId, providers: providersOf[i]! })))) {
    // Unlike the CLI's blocks, the card shows the newest answer that has data.
    let best: ProviderLimits | null = null;
    let bestHost = -1;
    for (const i of members) {
      const p = providersOf[i]!.find((x) => x.providerId === providerId);
      if (p === undefined || !hasData(p, hosts[i]!)) continue;
      if (best === null || (p.measuredAt ?? -Infinity) > (best.measuredAt ?? -Infinity)) {
        best = p;
        bestHost = i;
      }
    }
    if (best === null || best.windows.length === 0) continue;
    const stale = isPoolAccount(best)
      ? poolStaleAt(best, now)
      : hostStale(hosts[bestHost]!)
        ? (best.measuredAt ?? hosts[bestHost]!.polledAt)
        : null;
    staleAt.set(best, stale);
    for (const i of members) {
      listed.add(i);
      groups[i]!.push({ provider: best, alsoOn: members.filter((j) => j !== i).map((j) => hostName(hosts[j]!)) });
    }
  }
  return {
    groups: groups.flatMap((providers, i) =>
      providers.length === 0 ? [] : [{ hostId: hosts[i]!.hostId, hostName: hostName(hosts[i]!), pool: false, providers }],
    ),
    staleAt,
    unavailable: hosts.filter((h, i) => hostStale(h) && !listed.has(i)),
  };
}

/** The pool's tab: every pool account but those of hidden providers, in pool order. */
function poolGroup(pool: PoolLimits, hidden: readonly string[]): IndicatorGroup {
  return {
    hostId: POOL_GROUP_ID,
    hostName: "",
    pool: true,
    providers: pool.accounts
      .filter((a) => !isHidden(hidden, a.providerId))
      .map((a) => ({ provider: a, alsoOn: [], account: { number: a.number, count: a.count } })),
  };
}

/** `hidden`: provider ids the ring and the card leave out. */
export function indicatorView(snapshot: LimitsSnapshot | undefined, now: number, hidden: readonly string[] = []): IndicatorView {
  if (snapshot === undefined || snapshot.polledAt === null) return EMPTY;
  const machines = hostGroups(snapshot.hosts, now, hidden);
  const pool = snapshot.pool ?? null;
  const tab = pool === null ? null : poolGroup(pool, hidden);
  const groups = tab === null ? machines.groups : pool!.position === "first" ? [tab, ...machines.groups] : [...machines.groups, tab];
  const showHosts = groups.length > 1;

  const hosts = sourceHosts(snapshot, now);
  const source = hosts === snapshot.hosts ? machines : hostGroups(hosts, now, hidden);
  const ranked: WorstWindow[] = [];
  for (const group of source.groups) {
    for (const { provider } of group.providers) {
      const pooled = isPoolAccount(provider);
      for (const window of provider.windows) {
        // A passed reset: the percent belongs to the finished window.
        if (window.resetsAt !== null && window.resetsAt <= now) continue;
        const view = windowView(window, now);
        ranked.push({
          hostName: showHosts && !pooled ? group.hostName : null,
          hostId: group.hostId,
          pool: pooled,
          providerId: provider.providerId,
          label: window.label,
          model: window.model,
          usedPercent: window.usedPercent,
          resetsAt: window.resetsAt,
          state: view.pace,
          staleAt: source.staleAt.get(provider) ?? null,
        });
      }
    }
  }
  ranked.sort(compareWorst);
  const worst = ranked[0] ?? null;
  const defaultGroup =
    (pool?.position === "first" ? tab! : undefined) ??
    (worst === null ? undefined : groups.find((g) => !g.pool && g.hostId === worst.hostId)) ??
    groups[0];

  return {
    worst,
    ranked,
    groups,
    source: source.groups,
    defaultGroup,
    showHosts,
    unavailable: machines.unavailable.map((h) => hostName(h)),
  };
}

/**
 * P4: when a provider's data is not current, the time it was measured: every
 * host that lists it with windows cannot be read now, or the pool account
 * standing in for it is not current. Null while one can.
 */
export function providerStaleAt(snapshot: LimitsSnapshot, providerId: string, now: number): number | null {
  let latest: number | null = null;
  for (const host of sourceHosts(snapshot, now)) {
    const p = host.providers.find((x) => x.providerId === providerId);
    if (p !== undefined && isPoolAccount(p)) return poolStaleAt(p, now);
    if (p === undefined || !hasData(p, host) || p.windows.length === 0) continue;
    if (!hostStale(host)) return null;
    const at = p.measuredAt ?? host.polledAt;
    if (at !== null && (latest === null || at > latest)) latest = at;
  }
  return latest;
}

/** P4: the note a title carries for data that is not current, e.g. ". Host unavailable, data from 12:05". */
export function staleNote(s: Strings, staleAt: number | null, now: number): string {
  return staleAt === null ? "" : `. ${s.hostStale(formatClock(s, staleAt, now))}`;
}

/** The note for a provider whose latest read failed, e.g. " · error: boom, data from 12:05"; empty when it answered. */
export function keptNote(s: Strings, p: ProviderLimits, now: number): string {
  const at = keptFrom(p);
  return at === null ? "" : ` · ${statusText(s, p.status, p.message)}, ${s.dataFrom(formatClock(s, at, now))}`;
}

/** The name a title puts first: the pool's, or the host's when there are several sources. */
export function worstSource(s: Strings, worst: Pick<WorstWindow, "hostName" | "pool"> | null): string | null {
  if (worst === null) return null;
  return worst.pool ? s.poolTab : worst.hostName;
}

/** The ring's title, e.g. "laptop · Claude Code · 5H: 92%, critical". */
export function indicatorTitle(s: Strings, worst: WorstWindow | null, now: number, nameOf: NameOf = (id) => providerName(s, id)): string {
  if (worst === null) return `${s.indicatorLabel}: ${s.noLimitsData}`;
  const value = limitPercentText(s, worst.usedPercent);
  const parts = [nameOf(worst.providerId), windowLabel(s, worst.label, worst.model)];
  const source = worstSource(s, worst);
  if (source !== null) parts.unshift(source);
  const state = worst.state === null ? "" : `, ${s.paceStateName[worst.state]}`;
  return `${parts.join(" · ")}: ${value}${state}${staleNote(s, worst.staleAt, now)}`;
}
