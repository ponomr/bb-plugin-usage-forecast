// Data hooks for the app. Reads refresh on server invalidation: the server
// invalidates a thread on every context event (see CONTEXT_EVENT_TYPES in
// server.ts). The intervals below are a backstop for hosts where realtime
// does not reach the client (the phone on bb 0.49).

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  experimental_usePluginId,
  experimental_useSidebarThreads,
  experimental_useProviders,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  useComposer,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { providerName } from "./format";
import { STRINGS, type Strings } from "./i18n";
import { createStore } from "./store";
import {
  API_COST,
  browserLang,
  CARD_STYLE,
  COMPOSER_LIMITS,
  FLOAT_WIDGET,
  HEADER_SHOW,
  LANG,
  LANGUAGE,
  PERCENT_MODE,
  resolveLang,
  type CardStyle,
  type ComposerLimits,
  type FloatWidget,
  type HeaderShow,
  type Lang,
} from "../shared/setting-enums";
import { parseSubscriptionPrices } from "../shared/subscription-prices";
import { parseHiddenProviders } from "../shared/hidden-providers";
import { localPeriodStarts } from "../shared/tokens";
import { dayBounds } from "./tokens-model";
import { normalizeOverride, usageForecastContract, type CodexResetResult, type CompactResult, type ThreadCost, type ThreadOverride } from "../shared/contract";

const SNAPSHOT_REFETCH_MS = 60_000;
const THREAD_ACTIVE_REFETCH_MS = 30_000;
const THREAD_IDLE_REFETCH_MS = 60_000;
const TOKENS_REFETCH_MS = 5 * 60_000;

function useInterval(callback: () => void, ms: number | null) {
  const saved = useRef(callback);
  saved.current = callback;
  useEffect(() => {
    if (ms === null) return;
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

/** This browser's language for the `auto` setting: Russian for a Russian `navigator.language`, else English. */
export const deviceLang = (): Lang => browserLang(globalThis.navigator?.language);

/** The `language` setting as this device resolves it; until the settings load, the language it saw last. */
export function useLang(): Lang {
  const value = useSettings().values?.language;
  return value === undefined ? storedLanguage() : resolveLang(LANGUAGE.parse(value), deviceLang());
}

/** The table for the `language` setting. */
export function useStrings(): Strings {
  const values = useSettings().values;
  const lang = useLang();
  const percentMode = PERCENT_MODE.parse(values?.percentMode);
  return useMemo(() => ({ ...STRINGS[lang], percentMode }), [lang, percentMode]);
}

/** The `headerShow` setting; two rows until the settings load. */
export function useHeaderShow(): HeaderShow {
  return HEADER_SHOW.parse(useSettings().values?.headerShow);
}

/** The `composerLimits` setting; off until the settings load. */
export function useComposerLimits(): ComposerLimits {
  return COMPOSER_LIMITS.parse(useSettings().values?.composerLimits);
}

/** The `floatWidget` setting; off until the settings load. */
export function useFloatWidget(): FloatWidget {
  return FLOAT_WIDGET.parse(useSettings().values?.floatWidget);
}

/** The limits card's stored style; rows until the snapshot loads. */
export function useCardStyle(): CardStyle {
  return CARD_STYLE.parse(useSnapshot().data?.cardStyle);
}

/** Saves the card's style; every open card shows it at once, and a failed save brings the stored one back. */
export function useSetCardStyle(): { choose: (cardStyle: CardStyle) => void; failed: boolean } {
  const mutation = experimental_useRpcMutation({
    contract: usageForecastContract,
    method: "setCardStyle",
    optimistic: ({ cardStyle }, cache) => cache.update("snapshot", null, (current) => ({ ...current, cardStyle })),
  });
  // `mutation.error` carries the failure to the card.
  const choose = useCallback((cardStyle: CardStyle) => void mutation.mutate({ cardStyle }).catch(() => {}), [mutation]);
  return { choose, failed: mutation.error !== null };
}

/** The `showBand` setting; on until the settings load and unless it is switched off. */
export function useBandShown(): boolean {
  return useSettings().values?.showBand !== false;
}

// A press on Hide takes the provider out at once, before the settings follow
// the save. The ids pressed in this session live here; an id goes once the
// settings list it (so un-hiding it later on the settings page works) or when
// the save fails.

const hiddenHere = createStore<readonly string[]>([], (a, b) => a.length === b.length && a.every((id, i) => id === b[i]));

/** Drops every pressed Hide; for tests, whose renders share this module. */
export function clearHiddenOverrides() {
  hiddenHere.set([]);
}

/** The `subscriptionPrices` setting, parsed; none until the settings load. */
export function useSubscriptionPrices(): Record<string, number> {
  const raw = useSettings().values?.subscriptionPrices;
  return useMemo(() => parseSubscriptionPrices(raw), [raw]);
}

/** The `hiddenProviders` setting, parsed, with the ids just pressed; none until the settings load. */
export function useHiddenProviders(): string[] {
  const raw = useSettings().values?.hiddenProviders;
  const setting = useMemo(() => parseHiddenProviders(raw), [raw]);
  const here = useSyncExternalStore(hiddenHere.subscribe, hiddenHere.get, hiddenHere.get);
  const landed = here.some((id) => setting.includes(id));
  useEffect(() => {
    if (landed) hiddenHere.set(hiddenHere.get().filter((id) => !setting.includes(id)));
  }, [landed, setting]);
  return useMemo(() => (here.length === 0 ? setting : [...new Set([...setting, ...here])]), [setting, here]);
}

/** Hides one provider from a press: at once in this app, then in the setting. */
export function useHideProvider() {
  const mutation = experimental_useRpcMutation({ contract: usageForecastContract, method: "hideProvider" });
  return useCallback(
    (providerId: string) => {
      const [id] = parseHiddenProviders(providerId);
      if (id === undefined) return;
      if (!hiddenHere.get().includes(id)) hiddenHere.set([...hiddenHere.get(), id]);
      mutation.mutate({ providerId: id }).catch(() => {
        // No error banner: the block comes back as it was before the press.
        hiddenHere.set(hiddenHere.get().filter((x) => x !== id));
      });
    },
    [mutation],
  );
}

export function useSnapshot() {
  const query = experimental_useRpcQuery({ contract: usageForecastContract, method: "snapshot", input: null });
  useInterval(() => void query.refetch(), SNAPSHOT_REFETCH_MS);
  return query;
}

export function useThreadState(threadId: string | null) {
  const query = experimental_useRpcQuery({
    contract: usageForecastContract,
    method: "thread",
    input: { threadId: threadId ?? "-" },
    enabled: threadId !== null,
  });
  const ms = threadId === null ? null : query.data?.active ? THREAD_ACTIVE_REFETCH_MS : THREAD_IDLE_REFETCH_MS;
  useInterval(() => void query.refetch(), ms);
  return query;
}

/**
 * UF-12: the thread's token total (null for none) and each provider's sums for
 * the local day and month. The starts change only at local midnight, so the
 * query keeps its key between minutes; the server invalidates on every count.
 */
export function useTokens(threadId: string | null, enabled = true) {
  const { dayStart, monthStart } = localPeriodStarts(useNow());
  const query = experimental_useRpcQuery({
    contract: usageForecastContract,
    method: "tokens",
    input: { threadId, dayStart, monthStart },
    enabled,
  });
  useInterval(() => void query.refetch(), enabled ? TOKENS_REFETCH_MS : null);
  return query;
}

/**
 * The token sums per local day for the Tokens tab and the home widget, with
 * the bounds they were asked for. The bounds change only at local midnight,
 * so every view on the page shares one query.
 */
export function useTokenDays() {
  const { dayStart } = localPeriodStarts(useNow());
  const bounds = useMemo(() => dayBounds(dayStart), [dayStart]);
  const query = experimental_useRpcQuery({ contract: usageForecastContract, method: "tokenDays", input: { bounds } });
  useInterval(() => void query.refetch(), TOKENS_REFETCH_MS);
  return { query, bounds };
}

/** What the top lists count: a period from `from` (null: ever) or each provider's window, without the hidden providers. */
export interface TokensAsked {
  from: number | null;
  windows?: Record<string, number>;
  hidden?: string[];
}

/** The threads with the most tokens, for the home widget. */
export function useTokenThreads(asked: TokensAsked, limit: number) {
  const input = { ...asked, limit };
  const query = experimental_useRpcQuery({ contract: usageForecastContract, method: "tokenThreads", input });
  useInterval(() => void query.refetch(), TOKENS_REFETCH_MS);
  return query;
}

/** The period's tokens by project, for the home widget; asked only while `enabled`. */
export function useTokenProjects(asked: TokensAsked, enabled: boolean) {
  const query = experimental_useRpcQuery({ contract: usageForecastContract, method: "tokenProjects", input: asked, enabled });
  useInterval(() => {
    if (enabled) void query.refetch();
  }, TOKENS_REFETCH_MS);
  return query;
}

/** The most tokens' threads of one project (null: those bb no longer lists), over what its row counts. */
export function useProjectThreads(asked: TokensAsked, projectId: string | null, limit: number) {
  const query = experimental_useRpcQuery({ contract: usageForecastContract, method: "tokenProjectThreads", input: { ...asked, projectId, limit } });
  useInterval(() => void query.refetch(), TOKENS_REFETCH_MS);
  return query;
}

/** The path of a project in the web app. */
export function projectPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

/** Tokens since each mark, hour-exact; off with no marks. */
export function useTokenMarks(marks: readonly number[]) {
  const query = experimental_useRpcQuery({
    contract: usageForecastContract,
    method: "tokenMarks",
    input: { marks: marks.length === 0 ? [0] : [...marks] },
    enabled: marks.length > 0,
  });
  useInterval(() => {
    if (marks.length > 0) void query.refetch();
  }, TOKENS_REFETCH_MS);
  return marks.length === 0 ? undefined : query.data;
}

/** The path of a thread in the web app. */
export function threadPath(threadId: string): string {
  return `/threads/${encodeURIComponent(threadId)}`;
}

/** False until bb has loaded the plugin's settings; the hooks above and below give their defaults meanwhile. */
export function useSettingsLoaded(): boolean {
  return useSettings().values !== undefined;
}

/** True once the settings are loaded with `apiCost` off. */
export function useApiCostOff(): boolean {
  const { values } = useSettings();
  return values !== undefined && API_COST.parse(values.apiCost) === "off";
}

/** The open thread's estimated cost at API prices; null without one, or unless `apiCost` is `header`. */
export function useThreadCost(threadId: string | null): ThreadCost | null {
  const shown = API_COST.parse(useSettings().values?.apiCost) === "header";
  const thread = useTokens(threadId, shown && threadId !== null).data?.thread;
  return !shown || threadId === null || thread?.cost === undefined ? null : thread.cost;
}

/** The `showHomeTokens` setting; on until the settings load and unless it is switched off. */
export function useHomeTokensShown(): boolean {
  return useSettings().values?.showHomeTokens !== false;
}

/** The thread of the composer, or null outside a thread. */
export function useComposerThreadId(): string | null {
  const { scope } = useComposer();
  return scope.kind === "thread" ? scope.threadId : null;
}

/** True from the moment the composer sends until its agent stops: earlier than any answer of the server. */
export function useComposerBusy(): boolean {
  const { isRunning, isSubmitting } = useComposer();
  return isRunning || isSubmitting;
}

/** The same for the thread context card, which has no composer: bb's own live thread status. */
export function useCardBusy(threadId: string): boolean {
  const status = experimental_useSidebarThreads().threads.find((t) => t.id === threadId)?.status;
  return status === "starting" || status === "active" || status === "stopping";
}

/**
 * The thread's state without the two countdowns (the planned compact, the cache
 * estimate) while they may belong to an earlier turn. A query keeps its last
 * answer during a refetch and after a failed one, so they stay hidden while the
 * thread is busy and then until a fresh answer arrives.
 */
export function useContextState(threadId: string | null, busy: boolean) {
  const query = useThreadState(threadId);
  const [waiting, setWaiting] = useState(false);
  const refetch = useRef(query.refetch);
  refetch.current = query.refetch;
  useEffect(() => {
    if (busy) {
      setWaiting(true);
      return;
    }
    if (!waiting) return;
    let cancelled = false;
    // Resolves on a failure too; `query.error` hides the countdowns then.
    void refetch.current().then(() => {
      if (!cancelled) setWaiting(false);
    });
    return () => {
      cancelled = true;
    };
  }, [busy, waiting, threadId]);
  const state = query.data;
  if (state === undefined || (!busy && !waiting && query.error === null && !state.active && state.threadId === threadId)) return query;
  const autoCompact = { ...state.autoCompact, plannedAt: undefined };
  return { ...query, data: { ...state, active: state.active || busy, cacheExpiresAt: undefined, autoCompact } };
}

export interface CompactState {
  pending: boolean;
  /** Why the last compact did not start, until the next attempt. */
  error: string | null;
  compact(): void;
}

/** A manual compact; a second click while one is pending does nothing. */
export function useCompact(threadId: string | null): CompactState {
  const didNotStart = useStrings().compactDidNotStart;
  const mutation = experimental_useRpcMutation({ contract: usageForecastContract, method: "compact" });
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const compact = useCallback(() => {
    if (threadId === null || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    mutation.mutate({ threadId }).then(
      (result: CompactResult) => {
        if (!result.ok) setError(result.message ?? didNotStart);
      },
      (e: unknown) => setError(errorText(e)),
    ).finally(() => {
      inFlight.current = false;
      setPending(false);
    });
  }, [didNotStart, mutation, threadId]);
  return { pending, error, compact };
}

export function useSetOverride(threadId: string) {
  const mutation = experimental_useRpcMutation({
    contract: usageForecastContract,
    method: "setThreadOverride",
    // Show the new mode at once; the server's invalidation brings the
    // effective threshold.
    optimistic: (input, cache) =>
      cache.update("thread", { threadId: input.threadId }, (current) => ({
        ...current,
        override: normalizeOverride(input.override),
      })),
  });
  const [error, setError] = useState<string | null>(null);
  const set = useCallback(
    (override: ThreadOverride) => {
      setError(null);
      mutation.mutate({ threadId, override }).catch((e: unknown) => setError(errorText(e)));
    },
    [mutation, threadId],
  );
  return { set, pending: mutation.isPending, error };
}

/** A per-device value from `localStorage`, or null where storage is unavailable. */
export function readStored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the state still works in memory.
  }
}

export function removeStored(key: string) {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // As `writeStored`.
  }
}

/**
 * The language this device showed last (`auto` resolved). bb takes the titles
 * of the app's registrations (app.tsx) at setup, before any setting is
 * readable; setup reads this, so a new language reaches them on the next page
 * load. Before anything is stored, the browser's language, as `auto` (the
 * default) would pick. Setup has no plugin id hook, hence the fixed key.
 */
export const STORED_LANGUAGE_KEY = "usage-forecast:language";

export const storedLanguage = (): Lang => {
  const stored = readStored(STORED_LANGUAGE_KEY);
  return stored === null ? deviceLang() : LANG.parse(stored);
};

/**
 * Keeps `STORED_LANGUAGE_KEY` up to date and, while the setting is `auto`,
 * tells the server this browser's language for its own texts (pushes, the
 * settings form); once per language a page shows. Settings not loaded yet
 * leave both alone.
 */
export function useRememberLanguage() {
  const value = useSettings().values?.language;
  const report = experimental_useRpcMutation({ contract: usageForecastContract, method: "setClientLanguage" });
  const reported = useRef<Lang | null>(null);
  useEffect(() => {
    if (value === undefined) return;
    const setting = LANGUAGE.parse(value);
    const device = deviceLang();
    writeStored(STORED_LANGUAGE_KEY, resolveLang(setting, device));
    if (setting === "auto" && reported.current !== device) {
      reported.current = device;
      report.mutate({ lang: device });
    }
  }, [value, report]);
}

/** Banner expanded/collapsed, kept per device. Collapsed by default. */
export function useExpanded(): [boolean, (expanded: boolean) => void] {
  const key = `${experimental_usePluginId()}:banner-expanded`;
  const [expanded, setExpanded] = useState(() => readStored(key) === "1");
  const update = useCallback(
    (next: boolean) => {
      setExpanded(next);
      writeStored(key, next ? "1" : "0");
    },
    [key],
  );
  return [expanded, update];
}

/** The app path; bb's router changes it without an event, so it is reread after page changes too. */
export function usePathname(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setPath(window.location.pathname);
    };
    const observer = new MutationObserver(() => {
      if (frame === 0) frame = requestAnimationFrame(update);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("popstate", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("popstate", update);
      cancelAnimationFrame(frame);
    };
  }, []);
  return path;
}

const PHONE = "(width < 40rem)";
const phoneQuery = () => window.matchMedia?.(PHONE) ?? null;

function subscribePhone(onChange: () => void): () => void {
  const query = phoneQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** True in a window narrower than 40rem, where Tailwind's `sm:` stops. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribePhone, () => phoneQuery()?.matches ?? false);
}

/**
 * The current time for countdowns: re-renders every minute, at each deadline
 * and when the page is shown again, as a hidden page's timers may be late. A
 * timer may also fire a moment early: `now` in the dependencies sets the next one.
 */
export function useDeadlineNow(...deadlines: (number | undefined)[]): number {
  const [, setTick] = useState(0);
  const now = Date.now();
  const next = Math.min(now + 60_000, ...deadlines.filter((at) => at !== undefined && at > now) as number[]);
  useEffect(() => {
    const update = () => setTick((n) => n + 1);
    const timer = setTimeout(update, next - now);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [next, now]);
  return now;
}

/** Re-renders every minute so "resets in 2h" and "5m ago" stay current. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useInterval(() => setNow(Date.now()), 60_000);
  return now;
}

interface RefreshState {
  refresh(): void;
  pending: boolean;
  error: string | null;
}

/** Polls the limits now (RPC `refresh`) and reloads the snapshot. */
export function useRefreshLimits(): RefreshState {
  const mutation = experimental_useRpcMutation({ contract: usageForecastContract, method: "refresh" });
  const snapshot = useSnapshot();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    setPending(true);
    setError(null);
    mutation
      .mutate(null)
      .then(() => snapshot.refetch())
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setPending(false));
  }, [mutation, snapshot]);
  return { refresh, pending, error };
}

export interface CodexResetState {
  reset: (hostId: string) => void;
  pending: boolean;
  /** The last redeem's words, or null. */
  message: string | null;
  /** True when the last redeem reset the limits. */
  ok: boolean;
}

/** Redeems one Codex reset credit on a host; the server invalidates the limits after it. */
export function useCodexReset(): CodexResetState {
  const s = useStrings();
  const mutation = experimental_useRpcMutation({ contract: usageForecastContract, method: "codexReset" });
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [answer, setAnswer] = useState<{ message: string; ok: boolean } | null>(null);
  const reset = useCallback(
    (hostId: string) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPending(true);
      setAnswer(null);
      mutation
        .mutate({ hostId })
        .then(
          (result: CodexResetResult) => setAnswer({ message: s.resetResult(result), ok: result.status === "ok" && result.outcome === "reset" }),
          (e: unknown) => setAnswer({ message: s.resetResult({ status: "error", message: errorText(e) }), ok: false }),
        )
        .finally(() => {
          inFlight.current = false;
          setPending(false);
        });
    },
    [mutation, s],
  );
  return { reset, pending, message: answer?.message ?? null, ok: answer?.ok ?? false };
}

/** The app path of a plugin's settings page (bb 0.50: `/settings/plugins/:pluginId`). */
export function pluginSettingsPath(pluginId: string): string {
  return `/settings/plugins/${encodeURIComponent(pluginId)}`;
}

/**
 * Opens this plugin's settings page. The SDK has no navigation to settings,
 * so this pushes the app route and lets the app's router follow the
 * `popstate` event.
 */
export function useOpenSettings(): () => void {
  const pluginId = experimental_usePluginId();
  return useCallback(() => {
    window.history.pushState(window.history.state, "", pluginSettingsPath(pluginId));
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }, [pluginId]);
}

/** bb's provider names and icon tints; empty while the directory loads. */
export function useProviderDirectory() {
  const { providers } = experimental_useProviders();
  return useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers]);
}

/** A provider's name as bb shows it ("Grok Build"), else the plugin's own. */
export function useProviderName(): (providerId: string) => string {
  const s = useStrings();
  const directory = useProviderDirectory();
  return (id) => directory.get(id)?.displayName ?? providerName(s, id);
}
