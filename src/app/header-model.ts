// Pure view logic for the header limits: one provider's 5-hour and weekly
// windows. In a thread it is the provider the band shows (the thread's own
// provider when it has windows, else the worst one of the thread's host);
// elsewhere, or while the thread is not known, the provider of the worst
// window across every host that has one of the two. A thread's provider with
// model windows only (Antigravity) shows the worst of them. With the pool first, a pool account stands in
// for its provider (`sourceHosts`).

import type { LimitWindow, LimitsSnapshot, ProviderLimits } from "../shared/contract";
import type { Strings } from "./i18n";
import { compareWorst, indicatorView, providerStaleAt, type WorstWindow } from "./indicator";
import { bannerView, isWeekly, keptFrom, windowView, withoutForecast } from "./model";

interface HeaderView {
  provider: ProviderLimits;
  /** The 5-hour window, or null when the provider has none. */
  session: LimitWindow | null;
  /** The weekly window of all models, or null when the provider has none. */
  weekly: LimitWindow | null;
  /** Outside a thread, the worst window of the provider, with its host; else null. */
  worst: WorstWindow | null;
  /** When the host or the pool account cannot be read now, the time of the numbers; else null. */
  staleAt: number | null;
}

/** The provider's 5-hour and all-model weekly windows. */
export function headerWindows(provider: ProviderLimits): { session: LimitWindow | null; weekly: LimitWindow | null } {
  const all = provider.windows.filter((w) => w.model === null);
  const session = all.find((w) => w.label === "Current session") ?? all.find((w) => !isWeekly(w)) ?? null;
  const weekly = all.find((w) => w.label === "Weekly limit") ?? all.find((w) => w !== session && isWeekly(w)) ?? null;
  return { session, weekly };
}

/** The ones of the two windows that are there, the 5-hour one first. */
export function bothWindows({ session, weekly }: { session: LimitWindow | null; weekly: LimitWindow | null }): LimitWindow[] {
  return [session, weekly].filter((w) => w !== null);
}

/**
 * `thread`: the open thread's state, undefined while it loads or outside a
 * thread. Null when no provider has either window.
 */
export function headerView(
  s: Strings,
  snapshot: LimitsSnapshot | undefined,
  thread: { providerId: string | null; hostId: string | null } | undefined,
  now: number,
  hidden: readonly string[] = [],
): HeaderView | null {
  if (snapshot === undefined) return null;
  if (thread !== undefined) {
    const band = bannerView(s, snapshot, null, thread, now, hidden);
    if (band.kind === "limits") {
      const provider = greyKept(band.primary);
      return { provider, ...threadWindows(provider, now), worst: null, staleAt: band.staleSince === null ? null : (provider.measuredAt ?? band.staleSince) };
    }
  }
  const { ranked, source } = indicatorView(snapshot, now, hidden);
  for (const worst of ranked) {
    const group = source.find((g) => g.hostId === worst.hostId);
    const provider = group?.providers.find((e) => e.provider.providerId === worst.providerId)?.provider;
    if (provider === undefined) continue;
    const { session, weekly } = headerWindows(provider);
    // One with model windows only (Antigravity): the next.
    if (session === null && weekly === null) continue;
    return { provider, session, weekly, worst, staleAt: providerStaleAt(snapshot, provider.providerId, now) };
  }
  return null;
}

/** The two windows, or for a provider with model windows only the worst of those, in the place its length gives it. */
function threadWindows(provider: ProviderLimits, now: number): { session: LimitWindow | null; weekly: LimitWindow | null } {
  const two = headerWindows(provider);
  if (two.session !== null || two.weekly !== null) return two;
  const worst = worstWindowOf(provider.windows, now);
  return worst !== null && isWeekly(worst) ? { session: null, weekly: worst } : { session: worst, weekly: null };
}

/** A provider whose latest read failed loses its pace and forecast, as those of a host that cannot be read do. */
const greyKept = (p: ProviderLimits): ProviderLimits => (keptFrom(p) === null ? p : withoutForecast([p])[0]!);

/**
 * The providers the `providers` mode lists, each with windows: in a thread
 * the band's (its own provider first, then the others of its host), else
 * those of the host of the worst window.
 */
export function headerProviders(
  s: Strings,
  snapshot: LimitsSnapshot | undefined,
  thread: { providerId: string | null; hostId: string | null } | undefined,
  now: number,
  hidden: readonly string[] = [],
): ProviderLimits[] {
  if (snapshot === undefined) return [];
  if (thread !== undefined) {
    const band = bannerView(s, snapshot, null, thread, now, hidden);
    if (band.kind === "limits") return [band.primary, ...band.others].filter((p) => p.windows.length > 0).map(greyKept);
  }
  const view = indicatorView(snapshot, now, hidden);
  const worst = view.worst;
  const group = view.source.find((g) => worst === null || g.hostId === worst.hostId) ?? view.source[0];
  return (group?.providers ?? []).map((e) => e.provider).filter((p) => p.windows.length > 0);
}

/** The worst of the windows by the indicator's order (shown pace state, used percent, nearer reset), or null for none. */
export function worstWindowOf(windows: readonly LimitWindow[], now: number): LimitWindow | null {
  const ranked = windows.map((w) => ({ w, state: windowView(w, now).pace, usedPercent: w.usedPercent, resetsAt: w.resetsAt }));
  ranked.sort(compareWorst);
  return ranked[0]?.w ?? null;
}

export interface ComposerView {
  /** The thread's own provider; null when it has no windows. */
  own: { provider: ProviderLimits; session: LimitWindow | null; weekly: LimitWindow | null } | null;
  /** The host's other providers with windows, the hidden ones left out. */
  others: ProviderLimits[];
  /** When the host or the pool account cannot be read now, the time of the numbers; else null. */
  staleSince: number | null;
}

/**
 * The limits beside the composer: the thread's own provider and no stand-in,
 * since they sit by its model. Null while the limits or the thread load.
 */
export function composerView(
  s: Strings,
  snapshot: LimitsSnapshot | undefined,
  thread: { providerId: string | null; hostId: string | null } | undefined,
  now: number,
  hidden: readonly string[] = [],
): ComposerView | null {
  if (snapshot === undefined || thread === undefined) return null;
  const band = bannerView(s, snapshot, null, thread, now, hidden);
  if (band.kind !== "limits") return { own: null, others: [], staleSince: null };
  const isOwn = band.primary.providerId === thread.providerId;
  const provider = greyKept(band.primary);
  return {
    own: isOwn ? { provider, ...threadWindows(provider, now) } : null,
    others: (isOwn ? band.others : [band.primary, ...band.others]).filter((p) => p.providerId !== thread.providerId && p.windows.length > 0).map(greyKept),
    staleSince: band.staleSince,
  };
}
