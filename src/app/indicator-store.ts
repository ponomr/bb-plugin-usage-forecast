// The ring's state outside the plugin slot. The host renders a footer item's
// icon outside the plugin's slot, where SDK hooks throw (see
// docs/host-facts.md, Sidebar footer), so an app overlay that renders nothing reads the
// snapshot and the settings and writes them here; the icon subscribes.

import { useEffect, useSyncExternalStore } from "react";
import type { LimitWindow } from "../shared/contract";
import { limitPercentText, windowLabel } from "./format";
import { headerView } from "./header-model";
import { STRINGS, type Strings } from "./i18n";
import { indicatorTitle, indicatorView, providerStaleAt, staleNote, worstSource } from "./indicator";
import { ringWindow, windowView, type RingWindow } from "./model";
import { createStore } from "./store";
import { storedLanguage, useHiddenProviders, useNow, useProviderName, useRememberLanguage, useSnapshot, useStrings } from "./hooks";

interface IndicatorState {
  title: string;
  /** C1: the 5-hour (outer) and weekly (inner) windows of the worst window's provider. */
  outer?: RingWindow | null;
  inner?: RingWindow | null;
}

/** Everything the icon draws; an equal state does not notify. */
function drawn(s: IndicatorState): string {
  const ring = (w: RingWindow | null | undefined) => (w == null ? null : [w.percent, w.tone]);
  return JSON.stringify([s.title, ring(s.outer), ring(s.inner)]);
}

const store = createStore<IndicatorState>({ title: STRINGS[storedLanguage()].indicatorLabel }, (a, b) => drawn(a) === drawn(b));

export const getIndicatorState = store.get;
export const setIndicatorState = store.set;

export function useIndicatorState(): IndicatorState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** C1's title: the provider, then each ring, e.g. "Claude Code · 5H: 29%, tight · W: 41%". */
function ringsTitle(s: Strings, host: string | null, provider: string, windows: (LimitWindow | null)[], now: number, stale: number | null): string {
  const parts = windows.flatMap((w) => {
    if (w === null) return [];
    const pace = windowView(w, now).pace;
    return [`${windowLabel(s, w.label, w.model)}: ${limitPercentText(s, w.usedPercent)}${pace === null ? "" : `, ${s.paceStateName[pace]}`}`];
  });
  const head = host === null ? provider : `${host} · ${provider}`;
  return `${head} · ${parts.join(" · ")}${staleNote(s, stale, now)}`;
}

/** The app overlay that feeds the store; it renders nothing. */
export function IndicatorFeeder() {
  const s = useStrings();
  // This overlay is always mounted, so it also remembers the language for app.tsx.
  useRememberLanguage();
  const now = useNow();
  const hidden = useHiddenProviders();
  const snapshot = useSnapshot().data;
  const nameOf = useProviderName();
  const worst = snapshot === undefined ? null : indicatorView(snapshot, now, hidden).worst;
  let title = snapshot === undefined ? s.indicatorLabel : indicatorTitle(s, worst, now, nameOf);
  let outer: RingWindow | null = null;
  let inner: RingWindow | null = null;
  if (snapshot !== undefined) {
    const view = headerView(s, snapshot, undefined, now, hidden);
    if (view !== null) {
      outer = ringWindow(s, view.session, now);
      inner = ringWindow(s, view.weekly, now);
      const id = view.provider.providerId;
      title = ringsTitle(s, worstSource(s, view.worst), nameOf(id), [view.session, view.weekly], now, providerStaleAt(snapshot, id, now));
    }
  }
  useEffect(() => setIndicatorState({ title, outer, inner }));
  return null;
}
