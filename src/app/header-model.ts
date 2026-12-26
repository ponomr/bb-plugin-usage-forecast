// Pure view logic for the header limits: one provider's 5-hour and weekly
// windows. In a thread it is the provider the band shows (the thread's own
// provider when it has windows, else the worst one of the thread's host);
// elsewhere, or while the thread is not known, the provider of the worst
// window across every host that has one of the two. With the pool first, a pool account stands in
// for its provider (`sourceHosts`).

import type { LimitWindow, LimitsSnapshot, ProviderLimits } from "../shared/contract";
import { paceRank } from "../shared/pace";
import type { Strings } from "./i18n";
import { compareWorst, indicatorView, type WorstWindow } from "./indicator";
import { bannerView, isWeekly, windowView } from "./model";

interface HeaderView {
  provider: ProviderLimits;
  /** The 5-hour window, or null when the provider has none. */
  session: LimitWindow | null;
  /** The weekly window of all models, or null when the provider has none. */
  weekly: LimitWindow | null;
  /** Outside a thread, the worst window of the provider, with its host; else null. */
  worst: WorstWindow | null;
}

/** The provider's 5-hour and all-model weekly windows. */
export function headerWindows(provider: ProviderLimits): { session: LimitWindow | null; weekly: LimitWindow | null } {
  const all = provider.windows.filter((w) => w.model === null);
  const session = all.find((w) => w.label === "Current session") ?? all.find((w) => !isWeekly(w)) ?? null;
  const weekly = all.find((w) => w.label === "Weekly limit") ?? all.find((w) => w !== session && isWeekly(w)) ?? null;
  return { session, weekly };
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
    if (band.kind === "limits") return withWindows(band.primary, null);
  }
  const { ranked, source } = indicatorView(snapshot, now, hidden);
  for (const worst of ranked) {
    const group = source.find((g) => g.hostId === worst.hostId);
    const provider = group?.providers.find((e) => e.provider.providerId === worst.providerId)?.provider;
    const view = provider === undefined ? null : withWindows(provider, worst);
    if (view !== null) return view;
  }
  return null;
}

/** Null for a provider with neither window: one with model windows only (Antigravity). */
function withWindows(provider: ProviderLimits, worst: WorstWindow | null): HeaderView | null {
  const { session, weekly } = headerWindows(provider);
  return session === null && weekly === null ? null : { provider, session, weekly, worst };
}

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
    if (band.kind === "limits") return [band.primary, ...band.others].filter((p) => p.windows.length > 0);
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

/**
 * The one window of the `icon` look: the 5-hour one, or the weekly one when
 * it will not last to its reset (or is used up) and is the worse of the two:
 * a full 5-hour window says nothing then. By the held pace, as the colour, so
 * it does not flicker.
 */
export function leadWindow(session: LimitWindow | null, weekly: LimitWindow | null, now: number): LimitWindow | null {
  if (session === null || weekly === null) return session ?? weekly;
  const pace = windowView(weekly, now).pace;
  const short = pace !== null && paceRank(pace) >= paceRank("short");
  return short && worstWindowOf([session, weekly], now) === weekly ? weekly : session;
}

