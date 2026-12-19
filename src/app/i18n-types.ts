import type { CodexResetResult, CompactLogEntry, ContextLimitSource, ProviderStatus, ThreadOverride } from "../shared/contract";
import type { Lang } from "../shared/language";
import type { PaceState } from "../shared/pace";
import type { CardStyle } from "../shared/card-style";
import type { FloatStyle } from "../shared/float-style";
import type { HeaderShow } from "../shared/header-show";
import type { PercentMode } from "../shared/percent-mode";
import type { SidebarShow } from "../shared/sidebar-show";
import type { AccountPool } from "../shared/account-pool";
import type { CompactTiming } from "../shared/compact-timing";
import type { TokenPeriod } from "./tokens-model";

export interface Strings {
  lang: Lang;
  /** BCP 47 locale for clock times. */
  locale: string;
  /**
   * What limit percents show, from the `percentMode` setting; set by
   * `useStrings` and the push texts. The bare tables leave it out and show
   * the share used.
   */
  percentMode?: PercentMode;
  /** A percent left in a title or label: "59% left". */
  percentLeft(percent: string): string;
  /** Duration units: "2d 20h", "4h 17m", "23m". */
  unit: { d: string; h: string; m: string };

  // Headline
  limitReached(resumesAt: string | null): string;
  willRunOut(resetName: string): string;
  /** A window that runs out within a tenth of its length: the span until then. */
  runOutIn(span: string): string;
  /** A window that lasts with little to spare: the projected percent used at the reset. */
  tightHeadline(percent: number, resetName: string, left: boolean): string;
  onTrack(resetName: string): string;
  /** A reset less than a day away: "the 4:30 PM reset". */
  resetAtTime(time: string): string;
  /** A reset further away: "Wednesday's reset". */
  resetOnDay(weekday: number): string;
  /** When usage resumes: "4:30 PM" today, else "Wednesday 4:30 PM". */
  resumesAt(time: string, weekday: number | null): string;

  // Windows
  shortWindow: Readonly<Record<string, string>>;
  fullWindow: Readonly<Record<string, string>>;
  hitNote(resetIn: string | null): string;
  /** When the limit runs out: the local time, the short weekday when not today, and the span before the reset. */
  runsOut(time: string, weekday: string | null, beforeReset: string): string;
  /** The sidebar card's one-line form of `runsOut`. */
  runsOutShort(time: string, weekday: string | null): string;
  /** The header's forecast for a window that runs out today: "out 14:20". */
  headerOut(time: string): string;
  /** The header's forecast for a window that runs out on a later day: how long before the reset. */
  headerShort(span: string): string;
  /** A provider's label in the header when bb has no icon for it. */
  providerShort: Readonly<Record<string, string>>;
  /** A provider's name in the floating widget's lines: "Claude". */
  providerBrief: Readonly<Record<string, string>>;
  /** The floating panel's tooltip: a press folds it. */
  floatFold: string;
  /** The floating badge's tooltip: a press opens the panel. */
  floatOpen: string;
  /** A window that lasts, with the projected percent used at the reset. */
  lastsUsed(percent: number, resetIn: string | null, left: boolean): string;
  /** A window that lasts with little to spare. */
  tightUsed(percent: number, resetIn: string | null, left: boolean): string;
  /** Too early in the window; `usual` from usuallyUsed, or null without past windows. */
  tooEarly(usual: string | null, resetIn: string | null): string;
  usuallyUsed(percent: number, left: boolean): string;
  /** The rate that lasts to the reset; for `rest`, the percent left until it. */
  budget(percent: number, per: "day" | "hour" | "rest"): string;
  resetsIn(span: string): string;
  resetNow: string;
  noReset: string;
  noForecast: string;
  currentPace(percent: string, left: boolean): string;
  usualPace(percent: string, windows: number, left: boolean): string;
  /** Marks the tooltip line of the projection the band speaks from. */
  mainPace(line: string): string;
  cost(used: string, limit: string): string;
  dataFrom(clock: string): string;
  noWindows: string;
  noProviders: string;
  provider: string;
  status: Record<Exclude<ProviderStatus, "ok">, string>;
  statusError(message: string): string;

  // Band states
  loading: string;
  unavailable(message: string): string;
  noDataYet: string;
  /** The thread's host is disconnected or its last poll failed. */
  hostStale(clock: string): string;
  /** The Account Pooler's card tab, and the source named in the compact widgets' titles. */
  poolTab: string;
  /** A pool account whose numbers are old or whose last read failed. */
  poolStale(clock: string): string;
  /** In the sidebar card: hosts that cannot be read and have no data to show. */
  hostsUnavailable(hosts: string): string;
  /** The thread's host could not be determined, or has no data yet. */
  hostUnknown: string;
  pollFailed(message: string): string;
  updated(ago: string): string;
  justNow: string;
  ago(span: string): string;
  showDetails: string;
  hideDetails: string;
  /** The button that hides another provider in the band, the sign and pushes. */
  hideProvider: string;
  hideProviderLabel(provider: string): string;
  collapse: string;
  recentCompactsCount(n: number): string;

  // Context
  context: string;
  /** The context label in the collapsed row. */
  contextShort: string;
  /** The tooltip of the collapsed row's context item. */
  contextTitle(limitTokens: number, windowTokens: number): string;
  contextUsed(percent: string): string;
  freeOf(free: string, limit: string): string;
  notMeasured: string;
  categories: { messages: string; tools: string; other: string };
  contextBreakdown: string;
  /** The working limit and where it comes from; `window` only when the limit is below the model window. */
  limitLine(limit: string, source: ContextLimitSource, provider: string, window: string | null): string;
  limitLabel: string;
  limitRange(minK: number, maxK: number): string;
  providerCompactsAt(tokens: string, percentOfWindow: string): string;
  compactUnsupported: string;
  /** Shown instead of `compactUnsupported` when the summary fallback is on. */
  summaryClearNote: string;

  // Compact and auto compact
  compact: string;
  compacting: string;
  compactTitle: string;
  compactBusyTitle: string;
  compactDidNotStart: string;
  /** The button's title when it summarises and clears. */
  summaryClearTitle: string;
  autoCompact: string;
  autoCompactAt(percent: string): string;
  autoCompactHint: string;
  /** What auto-compact does next, after its threshold in the band. */
  autoCompactNext: {
    unsupported: string;
    planned(span: string): string;
    cooldown(time: string): string;
    below(percent: string): string;
    afterTurn: string;
    nextTurn: string;
  };
  thresholdLabel: string;
  thresholdShort: string;
  thresholdRange(min: number, max: number): string;
  threadAutoCompact: string;
  apply: string;
  mode: Record<ThreadOverride["autoCompact"], string>;
  autoOff(forThread: boolean): string;
  autoOn(at: string, actsAt: string | null, atTokens: string | null, forThread: boolean, pausedFor: string | null): string;
  askPast(percent: string, threshold: string): string;
  now: string;
  afterNextReply: string;

  // Compact log
  recentCompacts: string;
  trigger: Record<CompactLogEntry["trigger"], string>;
  result: Record<CompactLogEntry["result"], string>;
  /** Appended to a log entry made by summary and clear. */
  viaSummary: string;

  // Messages the plugin sends into a thread whose provider cannot compact
  /** Asks the agent for a summary that opens with SUMMARY_MARKER. */
  summaryRequest: string;
  /** Gives the summary back after the context was cleared. */
  summaryRestore(summary: string): string;

  // Sidebar indicator
  /** The footer item's label and the ring's accessible name. */
  indicatorLabel: string;
  /** A pace state in a few words, for the ring's title. */
  paceStateName: Record<PaceState, string>;
  noLimitsData: string;
  /** Next to a shared account's provider: the other hosts signed in to it. */
  alsoOn(hosts: string): string;

  // Token totals (UF-12)
  /** The band's line: "Tokens: thread 86k · today 310k · month 4.2M"; null parts are left out. */
  tokensLine(thread: string | null, today: string | null, month: string | null): string;
  /** The card's text per provider: "today 310k · month 4.2M". */
  tokensTodayMonth(today: string, month: string): string;
  /** The line's tooltip: full sums without cache reads, with them in brackets; null parts are left out. */
  tokensTitle(thread: string | null, today: string | null, month: string | null): string;

  // Tokens tab and home page widget
  tokenPeriod: Record<TokenPeriod, string>;
  /** The period switch's accessible name. */
  tokenPeriodLabel: string;
  /** The word under the big number: "tokens". */
  tokensWord: string;
  /** "2.83B in · 19.7M out · 96% cached"; `inOut` null when output is not counted for the whole period. */
  tokensBreakdown(inOut: { in: string; out: string } | null, cached: string | null): string;
  /** Why in and out are missing: they are counted from this date. */
  tokensOutFrom(date: string): string;
  /** "since 12 Nov": the earliest data. */
  tokensSince(date: string): string;
  tokensDaily: string;
  /** A heatmap day: "14 Dec · 212M · Claude Code 98%"; `top` null on an empty day. */
  tokensDay(date: string, total: string | null, top: string | null): string;
  tokensNoDayData: string;
  tokensColumns: { agent: string; cache: string; plan: string };
  tokensNoData: string;
  /** While the first collection runs. */
  tokensCollecting: string;
  /** The wide view's plan summary: "Plans: Max, Plus". */
  tokensPlans(plans: string): string;
  /** «≈ $12 at API prices»; `from` names the day costs start when the period began earlier. */
  tokensCost(usd: string, from: string | null): string;
  tokensCostTitle: string;
  /** A provider's payback line: «Claude Code: $420 · 2.1× of $200/mo». */
  tokensPayback(name: string, usd: string, ratio: number, price: string): string;
  /** Its hover text: the subscription's price for the compared time. */
  /** `fromPlan`: the price is the plan's public list price, not the setting's. */
  tokensPaybackTitle(planUsd: string, days: number, fromPlan: boolean): string;
  /** The tab's note on where the numbers come from. */
  tokensSource: string;
  /** Heading of the weekly-limit lines. */
  tokensPerPercentHeading: string;
  /** "1% ≈ 25.1M · 61% left ≈ 1.53B"; `left` is the share of the weekly window left, as a whole percent. */
  tokensPerPercent(perPercent: string, left: number, leftTokens: string): string;
  /** The line's tooltip: what the estimate is made of; `start` is when the weekly window began. */
  tokensPerPercentTitle(tokens: string, used: number, start: string): string;
  /** Heading of the most-tokens list. */
  tokensTop: string;
  /** The list's switch between threads and projects: its accessible name and the two choices. */
  tokensTopViewLabel: string;
  tokensTopView: { threads: string; projects: string };
  tokensTopScopeLabel: string;
  tokensTopScope: { five: string; week: string };
  tokensNoWindow: string;
  tokensWindowEmpty: string;
  tokensWindowFrom(date: string): string;
  tokensRunsTitle(runs: number): string;
  /** bb's personal project: the threads outside any project. */
  tokensNoProject: string;
  /** Threads bb no longer lists. */
  tokensUnlistedThreads: string;
  /** A project bb no longer lists. */
  tokensUnlistedProject: string;
  /** A project's thread count, short ("22 thr.") and in full for its tooltip. */
  tokensProjectThreads(n: number): string;
  tokensProjectThreadsTitle(n: number): string;
  /** The projects view when bb's thread or project list could not be read. */
  tokensProjectsError: string;
  /** The top-threads list's button: open shows all ten, `more` is how many it adds. */
  tokensThreadsToggle: (open: boolean, more: number) => string;
  /** The home widget's fold button; `open` is the widget unfolded. */
  tokensWidgetToggle: (open: boolean) => string;
  /** A thread without a title. */
  tokensUntitled: string;
  /** Why a period's thread list may miss tokens: per-thread days are counted from this date. */
  tokensThreadsFrom(date: string): string;
  /** Tooltip of a top thread's estimated count. */
  tokensEstimated: string;
  /** The band's 30-day chart: "Last 30 days: 2.1B". */
  tokensSparkTitle(total: string): string;

  // Settings section
  /** `claude` and `codex` are null when their limit is auto. */
  settingsSummary(enabled: boolean, threshold: number, interval: number, limit: string, claude: string | null, codex: string | null): string;
  settingsHint: string;
  notPolledYet: string;
  lastPoll(ago: string): string;
  refresh: string;
  refreshing: string;
  /** The card's refresh button. */
  refreshLimits: string;
  /** The card's button that opens the plugin settings. */
  openSettings: string;
  /** The limits card's style switch: its group name and each segment's name. */
  cardStyleLabel: string;
  cardStyleOption: { rows: string; big: string };
  /** Under the limits card's actions when its style did not save. */
  cardStyleFailed: string;

  // Codex reset credits (limits card)
  /** The pill's count: "2 resets". */
  resetCount(count: number): string;
  /** The pill's soonest expiry: "until Dec 13" (the date only, the time when today). */
  resetClosest(when: string): string;
  /** The pill's label for screen readers, opening or closing the list. */
  resetList(open: boolean): string;
  /** One credit in the list: what it resets. */
  resetItemTitle(title: string | null): string;
  /** One credit in the list: when it expires, or that it does not. */
  resetItemExpires(when: string | null): string;
  /** The button that asks to redeem a credit. */
  resetUse: string;
  /** The question before redeeming. */
  resetConfirm(count: number): string;
  resetConfirmYes: string;
  resetConfirmNo: string;
  resetting: string;
  /** The answer of a redeem. */
  resetResult(result: CodexResetResult): string;
  pollError(message: string): string;
  providerUsageNote: string;

  // Preview section: what each display setting shows, live.
  previewHeader: string;
  previewSidebar: string;
  previewBand: string;
  previewFloat: string;
  previewCard: string;
  /** After a part's name when its setting turns it off. */
  previewOff: string;

  /** Push title when a limit window crosses the notify threshold or runs out. */
  pushTitle(provider: string, window: string, percent: string, left: boolean): string;
  pushReachedTitle(provider: string, window: string): string;
  /** A push title with the hosts it is about, when more than one host is known. */
  pushOnHosts(title: string, hosts: string): string;
  pushPaceTitle(provider: string, window: string): string;
  /** The run-out from now and its lead on the reset, both as spans. */
  pushPaceBody(runOutIn: string, beforeReset: string): string;
  pushResetTitle(provider: string, window: string): string;
  pushResetBody: string;
  /** Push body: the reset span from formatResetIn, or null when unknown. */
  pushBody(resetIn: string | null): string;
}

/** A setting's name and description in bb's settings form. */
export interface FieldText {
  label: string;
  description: string;
}

/**
 * Texts bb draws itself: the settings form and the titles of the app's
 * registrations. bb takes them once, at load, so the server defines the form
 * in the language it stored last and reloads the plugin when the setting
 * changes (server.ts); the app picks its titles from the language this device
 * saw last (app.tsx).
 */
export interface FormStrings {
  language: FieldText;
  percentMode: FieldText & { options: Record<PercentMode, string> };
  headerShow: FieldText & { options: Record<HeaderShow, string> };
  sidebarShow: FieldText & { options: Record<SidebarShow, string> };
  showBand: FieldText;
  showFloat: FieldText;
  floatStyle: FieldText & { options: Record<FloatStyle, string> };
  cardStyle: FieldText & { options: Record<CardStyle, string> };
  limitNotifyEnabled: FieldText;
  limitNotifyPercent: { label: string; description(min: number, max: number): string };
  pollIntervalMinutes: { label: string; description(min: number, max: number): string };
  pollSlowWhenIdle: FieldText;
  hiddenProviders: FieldText;
  accountPool: FieldText & { options: Record<AccountPool, string> };
  contextLimitTokens: { label: string; description(min: string, max: string): string };
  claudeContextLimit: FieldText;
  codexContextLimit: FieldText;
  limitNotifyPace: FieldText;
  limitNotifyReset: FieldText;
  autoCompactEnabled: FieldText;
  autoCompactThresholdPercent: { label: string; description(min: number, max: number): string };
  autoCompactTiming: FieldText & { options: Record<CompactTiming, string> };
  summaryClearEnabled: FieldText;
  /** The thread context card's section. */
  contextSection: string;
  /** The settings page sections. */
  statusSection: FieldText;
  /** The home page section's heading. */
  homeTokens: string;
  showHomeTokens: FieldText;
  apiPrices: FieldText;
  subscriptionPrices: FieldText;
  previewSection: FieldText;
  /** The sidebar footer item. */
  footerItem: string;
}
