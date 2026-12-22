// UI text in English (default) and Russian, chosen by the `language` setting.
// Every user-visible string of the app and of the server's push notifications
// lives here; formatters take the table. No app imports, so the server can use it.

import type { CodexResetResult, CompactLogEntry, ContextLimitSource, ProviderStatus, ThreadOverride } from "../shared/contract";
import type { AccountPool, CardStyle, CompactTiming, FloatStyle, HeaderShow, Lang, LanguageSetting, NotifyPool, PercentMode, SidebarShow } from "../shared/setting-enums";
import type { PaceState } from "../shared/pace";
import { SUMMARY_MARKER } from "../shared/summary";
import type { TokenPeriod } from "./tokens-model";

const EN_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

// The English table defines the shape of both; its parameter types and notes
// are the contract the Russian table and the formatters follow.
export const en = {
  lang: "en" as Lang,
  /** BCP 47 locale for clock times. */
  locale: "en-US",
  /** A percent left in a title or label: "59% left". */
  percentLeft: (p: string) => `${p} left`,
  /** Duration units: "2d 20h", "4h 17m", "23m". */
  unit: { d: "d", h: "h", m: "m" },
  // Headline
  limitReached: (at: string | null) => (at === null ? "Limit reached." : `Limit reached. Back ${at}.`),
  willRunOut: (reset: string) => `Runs out before ${reset}.`,
  /** A window that runs out within a tenth of its length: the span until then. */
  runOutIn: (span: string) => `Runs out in ${span}.`,
  /** A window that lasts with little to spare: the projected percent used at the reset. */
  tightHeadline: (p: number, reset: string, left: boolean) => `Tight: ~${p}%${left ? " left" : ""} by ${reset}.`,
  onTrack: (reset: string) => `On track to ${reset}.`,
  /** A reset less than a day away: "the 4:30 PM reset". */
  resetAtTime: (time: string) => `the ${time} reset`,
  /** A reset further away: "Wednesday's reset". */
  resetOnDay: (day: number) => `${EN_WEEKDAYS[day]}'s reset`,
  /** When usage resumes: "4:30 PM" today, else "Wednesday 4:30 PM". */
  resumesAt: (time: string, day: number | null) => (day === null ? time : `${EN_WEEKDAYS[day]} ${time}`),
  // Windows
  shortWindow: { "Current session": "5H", "Weekly limit": "W" } as Readonly<Record<string, string>>,
  fullWindow: { "Current session": "5 Hour", "Weekly limit": "Weekly" } as Readonly<Record<string, string>>,
  hitNote: (reset: string | null) => (reset === null ? "Limit reached" : `Limit reached – ${reset}`),
  /** The sidebar card's one-line form of `runsOut`. */
  runsOutShort: (time: string, day: string | null) => `runs out ${day === null ? `at ${time}` : `${day} ${time}`}`,
  /** The header's forecast for a window that runs out today: "out 14:20". */
  headerOut: (time: string) => `out ${time}`,
  /** The header's forecast for a window that runs out on a later day: how long before the reset. */
  headerShort: (span: string) => `short by ${span}`,
  /** A provider's label in the header when bb has no icon for it. */
  providerShort: { "claude-code": "CC", codex: "CX" } as Readonly<Record<string, string>>,
  /** A provider's name in the floating widget's lines: "Claude". */
  providerBrief: { "claude-code": "Claude", codex: "Codex" } as Readonly<Record<string, string>>,
  /** The floating panel's tooltip: a press folds it. */
  floatFold: "Press to fold, drag to move",
  /** The floating badge's tooltip: a press opens the panel. */
  floatOpen: "Press to show the limits, drag to move",
  /** When the limit runs out: the local time, the short weekday when not today, and the span before the reset. */
  runsOut: (time: string, day: string | null, before: string) => `Runs out ${day === null ? `at ${time}` : `${day} ${time}`}, ${before} before reset`,
  /** A window that lasts, with the projected percent used at the reset. */
  lastsUsed: (p: number, reset: string | null, left: boolean) => `Lasts, ~${p}% ${left ? "left" : "used"}${reset === null ? "" : `, ${reset}`}`,
  /** A window that lasts with little to spare. */
  tightUsed: (p: number, reset: string | null, left: boolean) => `Tight, ~${p}% ${left ? "left" : "used"}${reset === null ? "" : `, ${reset}`}`,
  /** Too early in the window; `usual` from usuallyUsed, or null without past windows. */
  tooEarly: (usual: string | null, reset: string | null) => `Too early${usual === null ? "" : `, ${usual}`}${reset === null ? "" : `, ${reset}`}`,
  usuallyUsed: (p: number, left: boolean) => `usually ~${p}%${left ? " left" : ""}`,
  /** The rate that lasts to the reset; for `rest`, the percent left until it. */
  budget: (p: number, per: "day" | "hour" | "rest") => (per === "rest" ? `${p}% left` : `≤${p}% ${per === "day" ? "a day" : "an hour"} to last`),
  resetsIn: (span: string) => `resets in ${span}`,
  resetNow: "resets now",
  noReset: "No reset time",
  noForecast: "No forecast yet",
  currentPace: (p: string, left: boolean) => `Current pace: ${p}${left ? " left" : ""} by reset`,
  usualPace: (p: string, n: number, left: boolean) => `Usual pace (${n} past windows): ${p}${left ? " left" : ""}`,
  /** Marks the tooltip line of the projection the band speaks from. */
  mainPace: (line: string) => `${line} (main forecast)`,
  cost: (used: string, limit: string) => `${used} of ${limit}`,
  dataFrom: (clock: string) => `data from ${clock}`,
  noWindows: "no limit windows",
  noProviders: "No providers with limits",
  provider: "Provider",
  status: { not_installed: "not installed", unauthenticated: "no usage access", expired: "sign-in expired", error: "error", } satisfies Record<Exclude<ProviderStatus, "ok">, string>,
  statusError: (m: string) => `error: ${m}`,
  // Band states
  loading: "Loading limits",
  unavailable: (m: string) => `Limits unavailable: ${m}`,
  noDataYet: "No limit data yet",
  /** The thread's host is disconnected or its last poll failed. */
  hostStale: (clock: string) => `Host unavailable, data from ${clock}`,
  /** The Account Pooler's card tab, and the source named in the compact widgets' titles. */
  poolTab: "Pool",
  /** A pool account whose numbers are old or whose last read failed. */
  poolStale: (clock: string) => `No fresh data, from ${clock}`,
  /** A pool account the pool gives new chats: the mark by its name, and its tooltip. */
  poolPick: "new chats",
  poolPickHint: "Account Pooler gives this account to new chats. An open chat may run on another account.",
  /** In the sidebar card: hosts that cannot be read and have no data to show. */
  hostsUnavailable: (hosts: string) => `Unavailable: ${hosts}`,
  /** The thread's host could not be determined, or has no data yet. */
  hostUnknown: "No data for this host",
  pollFailed: (m: string) => `Poll failed: ${m}`,
  updated: (ago: string) => `Updated ${ago}`,
  justNow: "just now",
  ago: (span: string) => `${span} ago`,
  showDetails: "Show details",
  hideDetails: "Hide details",
  /** The button that hides another provider in the band, the sign and pushes. */
  hideProvider: "Hide",
  hideProviderLabel: (provider: string) => `Hide ${provider} here and in notifications`,
  collapse: "Collapse",
  recentCompactsCount: (n: number) => `Recent compacts (${n})`,
  // Context
  context: "Context",
  /** The context label in the collapsed row. */
  contextShort: "Ctx",
  /** The tooltip of the collapsed row's context item. */
  contextTitle: (limit: number, window: number) => limit < window ? `Context: used of the ${limit.toLocaleString("en-US")} limit (window ${window.toLocaleString("en-US")})` : "Context",
  contextUsed: (p: string) => `${p} used`,
  freeOf: (free: string, limit: string) => `${free} free of ${limit}`,
  notMeasured: "not measured yet",
  categories: { messages: "Messages", tools: "Tools", other: "Other" },
  contextBreakdown: "Context breakdown",
  /** The working limit and where it comes from; `window` only when the limit is below the model window. */
  limitLine: (limit: string, source: ContextLimitSource, provider: string, window: string | null) =>
    `${
      {
        thread: `Limit ${limit} (this thread)`,
        provider: `Limit ${limit} (${provider} setting)`,
        reported: `Limit ${limit}: where ${provider} compacts on its own`,
        settings: `Limit ${limit} (global setting)`,
        window: `Limit ${limit}: the model window`,
      }[source]
    }${window === null ? "" : `, window ${window}`}`,
  limitLabel: "Thread limit, k tokens",
  limitRange: (min: number, max: number) => `Limit ${min}–${max}k tokens, blank for the provider's or global limit`,
  providerCompactsAt: (t: string, p: string) => `The provider compacts on its own at ${t} (${p} of the window)`,
  compactUnsupported: "Provider cannot compact",
  /** Shown instead of `compactUnsupported` when the summary fallback is on. */
  summaryClearNote: "Provider cannot compact: Compact asks for a summary, clears the context and sends the summary back",
  // Compact and auto compact
  compact: "Compact",
  compacting: "Compacting…",
  compactTitle: "Compact the thread context (/compact)",
  compactBusyTitle: "Agent is replying",
  compactDidNotStart: "Compact did not start",
  /** The button's title when it summarises and clears. */
  summaryClearTitle: "Ask the agent for a summary, clear the context and send the summary back",
  autoCompact: "Auto compact",
  autoCompactAt: (p: string) => `Auto compact at ${p}`,
  autoCompactHint: "Auto compact for this thread. Threshold: settings or context card.",
  /** What auto-compact does next, after its threshold in the band. */
  autoCompactNext: {
    unsupported: "this agent cannot compact",
    planned: (span: string) => `compacts in ${span}, before the cache expires`,
    cooldown: (time: string) => `waits until ${time} after the last try`,
    below: (p: string) => `now ${p}`,
    afterTurn: "compacts after this turn",
    nextTurn: "compacts after the next turn",
  },
  thresholdLabel: "Auto compact threshold, %",
  thresholdShort: "Threshold, %",
  thresholdRange: (min: number, max: number) => `Threshold ${min}–${max}%`,
  threadAutoCompact: "Thread auto compact",
  apply: "Apply",
  mode: { inherit: "as in settings", off: "off", on: "on" } satisfies Record<ThreadOverride["autoCompact"], string>,
  autoOff: (thread: boolean) => `Auto compact: off${thread ? " (this thread)" : ""}`,
  autoOn: (at: string, actsAt: string | null, atTokens: string | null, thread: boolean, paused: string | null) =>
    `Auto compact: on at ${at}${actsAt === null ? "" : `, acts at ${actsAt}`}${atTokens === null ? "" : ` (${atTokens})`}${
      thread ? " (this thread)" : ""
    }${paused === null ? "" : `, paused for ${paused}`}`,
  askPast: (p: string, t: string) => `Context is already at ${p}, past ${t}. Auto compact:`,
  now: "Now",
  afterNextReply: "After the next reply",
  // Compact log
  recentCompacts: "Recent compacts",
  trigger: { auto: "auto", manual: "manual" } satisfies Record<CompactLogEntry["trigger"], string>,
  result: { compacted: "compacted", failed: "failed", unsupported: "unsupported", cancelled: "cancelled" } satisfies Record<CompactLogEntry["result"], string>,
  /** Appended to a log entry made by summary and clear. */
  viaSummary: " (summary and clear)",
  // Messages the plugin sends into a thread whose provider cannot compact
  /** Asks the agent for a summary that opens with SUMMARY_MARKER. */
  summaryRequest:
    "The Ultimate Usage Widgets plugin (usage-forecast) is about to clear this thread's context to free the context window. " +
    "Write a summary of the conversation so far that lets you continue the work after the clear: the goal, " +
    "decisions made, the current state, open questions, next steps, and the exact names you will need " +
    "(files, commands, identifiers, values). Do not call tools and do not change files. " +
    `Start your answer with the line ${SUMMARY_MARKER}.`,
  /** Gives the summary back after the context was cleared. */
  summaryRestore: (summary: string) =>
    "The Ultimate Usage Widgets plugin (usage-forecast) cleared this thread's context to free the context window. Below is the summary " +
    "you wrote just before the clear; treat it as the conversation so far and continue from it. " +
    "Do not start any work now: reply with one short line that you have it.\n\n" +
    `${SUMMARY_MARKER}\n${summary}`,
  // Sidebar indicator
  /** The footer item's label and the ring's accessible name. */
  indicatorLabel: "Usage limits",
  /** A pace state in a few words, for the ring's title. */
  paceStateName: { calm: "on track", tight: "tight", short: "runs out before reset", critical: "critical", hit: "limit reached" } satisfies Record<PaceState, string>,
  noLimitsData: "No limits data",
  /** Next to a shared account's provider: the other hosts signed in to it. */
  alsoOn: (hosts: string) => `also ${hosts}`,
  // Token totals (UF-12)
  /** The band's line: "Tokens: thread 86k · today 310k · month 4.2M"; null parts are left out. */
  tokensLine: (thread: string | null, today: string | null, month: string | null) =>
    `Tokens: ${[thread === null ? null : `thread ${thread}`, today === null ? null : `today ${today}`, month === null ? null : `month ${month}`]
      .filter((p) => p !== null)
      .join(" · ")}`,
  /** The card's text per provider: "today 310k · month 4.2M". */
  tokensTodayMonth: (today: string, month: string) => `today ${today} · month ${month}`,
  /** The line's tooltip: full sums without cache reads, with them in brackets; null parts are left out. */
  tokensTitle: (thread: string | null, today: string | null, month: string | null) =>
    [
      "Tokens without cache reads (with them in brackets).",
      thread === null ? null : `This thread: ${thread}.`,
      today === null ? null : `The provider today: ${today}.`,
      month === null ? null : `The provider this month: ${month}.`,
      "Counts BB threads only; use of the same account outside BB is not included.",
    ]
      .filter((p) => p !== null)
      .join("\n"),
  // Tokens tab and home page widget
  tokenPeriod: { all: "All time", d30: "30d", d7: "7d", today: "Today" } satisfies Record<TokenPeriod, string>,
  /** The period switch's accessible name. */
  tokenPeriodLabel: "Period",
  /** The word under the big number: "tokens". */
  tokensWord: "tokens",
  /** "2.83B in · 19.7M out" when output is counted for the whole period. */
  tokensInOut: (input: string, output: string) => `${input} in · ${output} out`,
  tokensCached: (cached: string) => `${cached} cached`,
  /** Why in and out are missing: they are counted from this date. */
  tokensOutFrom: (date: string) => `In and out are counted from ${date}.`,
  /** "since 12 Nov": the earliest data. */
  tokensSince: (date: string) => `since ${date}`,
  tokensDaily: "Daily",
  /** A heatmap day without tokens: "14 Dec · no tokens". */
  tokensDayEmpty: "no tokens",
  tokensNoDayData: "no data",
  tokensColumns: { agent: "Agent", cache: "Cache", plan: "Plan" },
  tokensNoData: "No token data yet.",
  /** While the first collection runs. */
  tokensCollecting: "Counting earlier threads…",
  /** The wide view's plan summary: "Plans: Max, Plus". */
  tokensPlans: (plans: string) => `Plans: ${plans}`,
  /** `from` names the day costs start when the period began earlier. */
  tokensCost: (from: string | null) => (from === null ? "at API prices" : `at API prices from ${from}`),
  tokensCostTitle: "An estimate at the models' API prices (LiteLLM's table), not a bill: a subscription is not charged per token. Cache writes count at the input price.",
  /** The open thread's cost, in the header and the band; `at` is `tokensCost`. */
  threadCostTitle: (usd: string, at: string) => `This thread: ≈ ${usd} ${at}, up to its last finished turn.`,
  tokensPaybackRatio: (ratio: number) => `${ratioText(ratio, ".")}×`,
  tokensPaybackPlan: (price: string) => `of ${price}/mo`,
  /** Its hover text: the subscription's price for the compared time. */
  /** `fromPlan`: the price is the plan's public list price, not the setting's. */
  tokensPaybackTitle: (planUsd: string, days: number, fromPlan: boolean) =>
    `The cost at API prices against the subscription for the same ${daysText(days, "en")} (${planUsd}); above 1× the subscription pays off. ${
      fromPlan ? "The plan's public monthly price; «Subscription prices» overrides it." : "Price from «Subscription prices»."
    }`,
  /** The tab's note on where the numbers come from. */
  tokensSource: "BB threads only, cache reads included. A thread from before the plugin counts on the day of its last turn.",
  /** Heading of the weekly-limit lines. */
  tokensPerPercentHeading: "Weekly limit",
  /** "1% ≈ 25.1M · 61% left ≈ 1.53B"; `left` is the share of the weekly window left, as a whole percent. */
  tokensPerPercent: (perPercent: string, left: number, leftTokens: string) => `1% ≈ ${perPercent} · ${left}% left ≈ ${leftTokens}`,
  /** The line's tooltip: what the estimate is made of; `start` is when the weekly window began. */
  tokensPerPercentTitle: (tokens: string, used: number, start: string) =>
    `${tokens} in BB threads since the window began (${start}) for ${used}% of the limit. An estimate: use outside BB counts toward the limit too, and the limit weighs models and cache differently.`,
  /** Heading of the most-tokens list. */
  tokensTop: "Top spenders",
  /** The list's switch between threads and projects: its accessible name and the two choices. */
  tokensTopViewLabel: "Show",
  tokensTopView: { threads: "Threads", projects: "Projects" },
  tokensTopScopeLabel: "Count over",
  tokensTopScope: { five: "5H window", week: "Week window" },
  tokensNoWindow: "No provider reports this window.",
  tokensWindowEmpty: "No thread tokens in this window yet.",
  tokensWindowFrom: (date: string) => `In limit windows threads are counted by hour from ${date}; earlier tokens of the window are missing (≈).`,
  tokensRunsTitle: (runs: number) => `${runs} runs of one automation`,
  /** bb's personal project: the threads outside any project. */
  tokensNoProject: "No project",
  /** Threads bb no longer lists. */
  tokensUnlistedThreads: "Deleted threads",
  /** A project bb no longer lists. */
  tokensUnlistedProject: "Deleted project",
  /** A project's thread count, short ("22 thr.") and in full for its tooltip. */
  tokensProjectThreads: (n: number) => `${n} thr.`,
  tokensProjectThreadsTitle: (n: number) => `${n} ${n === 1 ? "thread" : "threads"}`,
  /** The projects view when bb's thread or project list could not be read. */
  tokensProjectsError: "Could not read the projects.",
  /** The top-threads list's button: open shows all ten, `more` is how many it adds. */
  tokensThreadsToggle: (open: boolean, more: number) => (open ? "Show fewer" : `Show ${more} more`),
  /** The home widget's view icons: the group's label, then each icon's name. */
  tokensViewLabel: "View",
  tokensView: { folded: "Totals only", medium: "Totals and daily heatmap", full: "Everything" },
  /** A thread without a title. */
  tokensUntitled: "Untitled thread",
  /** Why a period's thread list may miss tokens: per-thread days are counted from this date. */
  tokensThreadsFrom: (date: string) => `Threads are counted by day from ${date}; before that a thread counts in full if its last turn falls in the period (≈, an estimate).`,
  /** Tooltip of a top thread's estimated count. */
  tokensEstimated: "Estimate: includes the thread's tokens from before daily counting began.",
  /** The band's 30-day chart: "Last 30 days: 2.1B". */
  tokensSparkTitle: (total: string) => `Last 30 days: ${total}`,
  // Settings section
  /** `claude` and `codex` are null when their limit is auto. */
  settingsSummary: (on: boolean, t: number, i: number, limit: string, claude: string | null, codex: string | null) =>
    `Context limit: Claude Code ${claude ?? "auto"}, Codex ${codex ?? "auto"}, otherwise ${limit} tokens. Auto compact: ${
      on ? `on, threshold ${t}% of the limit` : "off"
    }. Limits polled every ${i} min.`,
  settingsHint:
    "Context limit order: thread, provider, the provider's own compact point (Claude Code reports it), global. A thread's limit and auto compact: its context card or the band.",
  notPolledYet: "Limits not polled yet",
  lastPoll: (ago: string) => `Last poll: ${ago}`,
  refresh: "Refresh now",
  refreshing: "Refreshing…",
  /** The card's refresh button. */
  refreshLimits: "Refresh limits",
  /** The card's button that opens the plugin settings. */
  openSettings: "Plugin settings",
  /** The limits card's style switch: its group name and each segment's name. */
  cardStyleLabel: "Card style",
  cardStyleOption: { rows: "Rows", big: "Big numbers" },
  /** Under the limits card's actions when its style did not save. */
  cardStyleFailed: "Could not save the card style; it is back as it was.",
  // Codex reset credits (limits card)
  /** The pill's count: "2 resets". */
  resetCount: (n: number) => `${n} ${n === 1 ? "reset" : "resets"}`,
  /** The pill's soonest expiry: "until Dec 13" (the date only, the time when today). */
  resetClosest: (when: string) => `until ${when}`,
  /** The pill's label for screen readers, opening or closing the list. */
  resetList: (open: boolean): string => (open ? "Hide reset credits" : "Show reset credits"),
  /** One credit in the list: what it resets. */
  resetItemTitle: (title: string | null) => title ?? "Limit reset",
  /** One credit in the list: when it expires, or that it does not. */
  resetItemExpires: (when: string | null) => (when === null ? "no expiry" : `expires ${when}`),
  /** The button that asks to redeem a credit. */
  resetUse: "Reset",
  /** The question before redeeming. */
  resetConfirm: (n: number) => `Spend 1 of ${n}? It can't be undone.`,
  resetConfirmYes: "Spend",
  resetConfirmNo: "Cancel",
  resetting: "Resetting…",
  /** The answer of a redeem. */
  resetResult: (r: CodexResetResult) => {
    if (r.status === "not_installed") return "Codex is not installed on this host.";
    if (r.status === "unsupported") return "This Codex can't redeem reset credits; update Codex.";
    if (r.status === "error") return `Reset failed: ${r.message}`;
    const left = r.available === null ? "" : ` Credits left: ${r.available}.`;
    if (r.outcome === "reset") return `Codex limits reset.${left}`;
    if (r.outcome === "nothingToReset") return `Codex reports nothing to reset.${left}`;
    if (r.outcome === "noCredit") return "No reset credit left.";
    if (r.outcome === "alreadyRedeemed") return `The credit was already redeemed.${left}`;
    return `Codex answered: ${r.outcome}.${left}`;
  },
  pollError: (m: string) => `Poll error: ${m}`,
  providerUsageNote: "The built-in «Provider usage» plugin can stay on.",
  // Preview section: what each display setting shows, live.
  previewHeader: "Header",
  previewSidebar: "Sidebar icon",
  previewBand: "Band above the composer",
  previewFloat: "Floating widget",
  previewCard: "Limits card",
  /** After a part's name when its setting turns it off. */
  previewOff: "off",
  /** Push title when a limit window crosses the notify threshold or runs out. */
  pushTitle: (provider: string, window: string, percent: string, left: boolean) => left ? `${provider}: ${window} limit, ${percent} left` : `${provider}: ${window} limit at ${percent}`,
  pushReachedTitle: (provider: string, window: string) => `${provider}: ${window} limit reached`,
  /** An Account Pooler account in a push title, in place of the provider's name. */
  pushPoolAccount: (account: string) => `${account} (pool)`,
  /** A push title with the hosts it is about, when more than one host is known. */
  pushOnHosts: (title: string, hosts: string) => `${title} on ${hosts}`,
  pushPaceTitle: (provider: string, window: string) => `${provider}: ${window} limit won't last`,
  /** The run-out from now and its lead on the reset, both as spans. */
  pushPaceBody: (runOutIn: string, beforeReset: string) => `At this pace it runs out in ${runOutIn}, ${beforeReset} before its reset.`,
  pushResetTitle: (provider: string, window: string) => `${provider}: ${window} limit is back`,
  pushResetBody: "The window has reset.",
  /** Push body: the reset span from formatResetIn, or null when unknown. */
  pushBody: (resetIn: string | null) => (resetIn === null ? "Usage limit is close." : `The limit ${resetIn}.`),
};

export type Strings = typeof en & {
  /**
   * What limit percents show, from the `percentMode` setting; set by
   * `useStrings` and the push texts. The bare tables leave it out and show
   * the share used.
   */
  percentMode?: PercentMode;
};

/** Accusative weekdays: "в среду". */
const RU_WEEKDAYS_ACC = ["в воскресенье", "в понедельник", "во вторник", "в среду", "в четверг", "в пятницу", "в субботу"] as const;

export const ru: Strings = {
  lang: "ru",
  locale: "ru-RU",
  percentLeft: (p) => `осталось ${p}`,
  unit: { d: "д", h: "ч", m: "м" },
  limitReached: (at) => (at === null ? "Лимит исчерпан." : `Лимит исчерпан. Снова ${at}.`),
  willRunOut: (reset) => `Кончится до ${reset}.`,
  runOutIn: (span) => `Кончится через ${span}.`,
  tightHeadline: (p, reset, left) => (left ? `Впритык: останется ~${p}% до ${reset}.` : `Впритык: ~${p}% до ${reset}.`),
  onTrack: (reset) => `Хватит до ${reset}.`,
  resetAtTime: (time) => `сброса в ${time}`,
  resetOnDay: (day) => `сброса ${RU_WEEKDAYS_ACC[day]}`,
  resumesAt: (time, day) => (day === null ? `в ${time}` : `${RU_WEEKDAYS_ACC[day]} в ${time}`),
  shortWindow: { "Current session": "5ч", "Weekly limit": "Нед" },
  fullWindow: { "Current session": "5 часов", "Weekly limit": "Неделя" },
  hitNote: (reset) => (reset === null ? "Лимит исчерпан" : `Лимит исчерпан – ${reset}`),
  runsOutShort: (time, day) => `кончится ${day === null ? `в ${time}` : `в ${day} ${time}`}`,
  headerOut: (time) => `кончится ${time}`,
  headerShort: (span) => `не хватит ${span}`,
  providerShort: { "claude-code": "CC", codex: "CX" },
  providerBrief: { "claude-code": "Claude", codex: "Codex" },
  floatFold: "Нажмите, чтобы свернуть; перетащите, чтобы сдвинуть",
  floatOpen: "Нажмите, чтобы показать лимиты; перетащите, чтобы сдвинуть",
  runsOut: (time, day, before) => `Кончится ${day === null ? `в ${time}` : `в ${day} ${time}`}, за ${before} до сброса`,
  lastsUsed: (p, reset, left) => `Хватит, к сбросу ${left ? "останется " : ""}~${p}%${reset === null ? "" : `, ${reset}`}`,
  tightUsed: (p, reset, left) => `Впритык, к сбросу ${left ? "останется " : ""}~${p}%${reset === null ? "" : `, ${reset}`}`,
  tooEarly: (usual, reset) => `Рано судить${usual === null ? "" : `, ${usual}`}${reset === null ? "" : `, ${reset}`}`,
  usuallyUsed: (p, left) => `обычно ${left ? "остаётся " : ""}~${p}%`,
  budget: (p, per) => (per === "rest" ? `осталось ${p}%` : `≤${p}% в ${per === "day" ? "день" : "час"}, чтобы хватило`),
  resetsIn: (span) => `сброс через ${span}`,
  resetNow: "сброс сейчас",
  noReset: "Время сброса неизвестно",
  noForecast: "Прогноза пока нет",
  currentPace: (p, left) => `По текущему темпу к сбросу${left ? " останется" : ""}: ${p}`,
  usualPace: (p, n, left) => `По прошлым окнам (${n})${left ? " останется" : ""}: ${p}`,
  mainPace: (line) => `${line} (основной прогноз)`,
  cost: (used, limit) => `${used} из ${limit}`,
  dataFrom: (clock) => `данные от ${clock}`,
  noWindows: "нет окон лимитов",
  noProviders: "Нет провайдеров с лимитами",
  provider: "Провайдер",
  status: { not_installed: "не установлен", unauthenticated: "нет доступа к лимитам", expired: "вход истёк", error: "ошибка", },
  statusError: (m) => `ошибка: ${m}`,
  loading: "Загрузка лимитов",
  unavailable: (m) => `Лимиты недоступны: ${m}`,
  noDataYet: "Данные ещё не получены",
  hostStale: (clock) => `Хост недоступен, данные от ${clock}`,
  poolTab: "Пул",
  poolStale: (clock) => `Нет свежих данных, от ${clock}`,
  poolPick: "новые чаты",
  poolPickHint: "Пул отдаёт этот аккаунт новым чатам. Открытый чат может работать через другой аккаунт.",
  hostsUnavailable: (hosts) => `Недоступны: ${hosts}`,
  hostUnknown: "Нет данных хоста",
  pollFailed: (m) => `Опрос не удался: ${m}`,
  updated: (ago) => `Обновлено ${ago}`,
  justNow: "только что",
  ago: (span) => `${span} назад`,
  showDetails: "Подробнее",
  hideDetails: "Свернуть",
  hideProvider: "Скрыть",
  hideProviderLabel: (provider) => `Скрыть ${provider} здесь и в уведомлениях`,
  collapse: "Свернуть",
  recentCompactsCount: (n) => `Последние сжатия (${n})`,
  context: "Контекст",
  contextShort: "Конт",
  contextTitle: (limit, window) => limit < window ? `Контекст: занято из лимита ${limit.toLocaleString("ru-RU")} (окно ${window.toLocaleString("ru-RU")})` : "Контекст",
  contextUsed: (p) => `занято ${p}`,
  freeOf: (free, limit) => `свободно ${free} из ${limit}`,
  notMeasured: "ещё не измерен",
  categories: { messages: "Сообщения", tools: "Инструменты", other: "Прочее" },
  contextBreakdown: "Состав контекста",
  limitLine: (limit, source, provider, window) =>
    `${
      {
        thread: `Лимит ${limit} (для треда)`,
        provider: `Лимит ${limit} (настройка ${provider})`,
        reported: `Лимит ${limit}: здесь ${provider} сжимает сам`,
        settings: `Лимит ${limit} (общая настройка)`,
        window: `Лимит ${limit}: окно модели`,
      }[source]
    }${window === null ? "" : `, окно ${window}`}`,
  limitLabel: "Лимит треда, тыс. токенов",
  limitRange: (min, max) => `Лимит от ${min} до ${max} тыс. токенов, пусто — лимит провайдера или общий`,
  providerCompactsAt: (t, p) => `Провайдер сжимает сам на ${t} (${p} окна)`,
  compactUnsupported: "Провайдер не умеет сжимать",
  summaryClearNote: "Провайдер не умеет сжимать: «Сжать» просит пересказ, очищает контекст и отправляет пересказ обратно",
  compact: "Сжать",
  compacting: "Сжимаю…",
  compactTitle: "Сжать контекст треда (/compact)",
  compactBusyTitle: "Агент отвечает",
  compactDidNotStart: "Сжатие не запустилось",
  summaryClearTitle: "Попросить агента о пересказе, очистить контекст и отправить пересказ обратно",
  autoCompact: "Авто-компакт",
  autoCompactAt: (p) => `Авто-компакт на ${p}`,
  autoCompactHint: "Авто-компакт треда. Порог — в настройках или карточке контекста.",
  autoCompactNext: {
    unsupported: "этот агент не умеет сжиматься",
    planned: (span) => `сожмётся через ${span}, до конца кэша`,
    cooldown: (time) => `ждёт до ${time} после прошлой попытки`,
    below: (p) => `сейчас ${p}`,
    afterTurn: "сожмётся после этого хода",
    nextTurn: "сожмётся после следующего хода",
  },
  thresholdLabel: "Порог авто-компакта, %",
  thresholdShort: "Порог, %",
  thresholdRange: (min, max) => `Порог от ${min} до ${max}%`,
  threadAutoCompact: "Авто-компакт треда",
  apply: "Применить",
  mode: { inherit: "как в настройках", off: "выкл", on: "вкл" },
  autoOff: (thread) => `Авто-компакт: выкл${thread ? " (для треда)" : ""}`,
  autoOn: (at, actsAt, atTokens, thread, paused) =>
    `Авто-компакт: вкл на ${at}${actsAt === null ? "" : `, срабатывает на ${actsAt}`}${atTokens === null ? "" : ` (${atTokens})`}${
      thread ? " (для треда)" : ""
    }${paused === null ? "" : `, пауза ещё ${paused}`}`,
  askPast: (p, t) => `Контекст уже ${p}, выше порога ${t}. Авто-компакт:`,
  now: "Сейчас",
  afterNextReply: "После следующего ответа",
  recentCompacts: "Последние сжатия",
  trigger: { auto: "авто", manual: "вручную" },
  result: { compacted: "сжат", failed: "ошибка", unsupported: "не поддерживается", cancelled: "отменён" },
  viaSummary: " (пересказ и очистка)",
  summaryRequest:
    "Плагин Ultimate Usage Widgets (usage-forecast) сейчас очистит контекст этого треда, чтобы освободить окно контекста. " +
    "Напиши пересказ разговора, по которому ты продолжишь работу после очистки: цель, принятые решения, " +
    "текущее состояние, открытые вопросы, следующие шаги и точные названия, которые понадобятся " +
    "(файлы, команды, идентификаторы, значения). Не вызывай инструменты и не меняй файлы. " +
    `Начни ответ со строки ${SUMMARY_MARKER}.`,
  summaryRestore: (summary) =>
    "Плагин Ultimate Usage Widgets (usage-forecast) очистил контекст этого треда, чтобы освободить окно контекста. Ниже пересказ, " +
    "который ты написал перед очисткой; считай его разговором до этого места и продолжай с него. " +
    "Сейчас не начинай работу: ответь одной короткой строкой, что пересказ получен.\n\n" +
    `${SUMMARY_MARKER}\n${summary}`,
  indicatorLabel: "Лимиты",
  paceStateName: { calm: "в норме", tight: "впритык", short: "не хватит до сброса", critical: "критично", hit: "лимит исчерпан" },
  noLimitsData: "Нет данных о лимитах",
  alsoOn: (hosts) => `также ${hosts}`,
  tokensLine: (thread, today, month) =>
    `Токены: ${[thread === null ? null : `тред ${thread}`, today === null ? null : `сегодня ${today}`, month === null ? null : `месяц ${month}`]
      .filter((p) => p !== null)
      .join(" · ")}`,
  tokensTodayMonth: (today, month) => `сегодня ${today} · месяц ${month}`,
  tokensTitle: (thread, today, month) =>
    [
      "Токены без чтения кэша (с ним — в скобках).",
      thread === null ? null : `Этот тред: ${thread}.`,
      today === null ? null : `Провайдер сегодня: ${today}.`,
      month === null ? null : `Провайдер за месяц: ${month}.`,
      "Считаются только треды BB; работа с тем же аккаунтом вне BB не входит.",
    ]
      .filter((p) => p !== null)
      .join("\n"),
  tokenPeriod: { all: "Всё время", d30: "30 дн", d7: "7 дн", today: "Сегодня" },
  tokenPeriodLabel: "Период",
  tokensWord: "токенов",
  tokensInOut: (input, output) => `вход ${input} · выход ${output}`,
  tokensCached: (cached) => `из кэша ${cached}`,
  tokensOutFrom: (date) => `Вход и выход считаются с ${date}.`,
  tokensSince: (date) => `с ${date}`,
  tokensDaily: "По дням",
  tokensDayEmpty: "нет токенов",
  tokensNoDayData: "нет данных",
  tokensColumns: { agent: "Агент", cache: "Кэш", plan: "План" },
  tokensNoData: "Данных о токенах пока нет.",
  tokensCollecting: "Считаю прошлые треды…",
  tokensPlans: (plans) => `Планы: ${plans}`,
  tokensCost: (from) => (from === null ? "по ценам API" : `по ценам API с ${from}`),
  tokensCostTitle: "Оценка по ценам моделей в API (таблица LiteLLM), а не счёт: подписка не платит за токены. Запись в кэш считается по цене входа.",
  threadCostTitle: (usd, at) => `Этот тред: ≈ ${usd} ${at}, по последний завершённый ход.`,
  tokensPaybackRatio: (ratio) => `${ratioText(ratio, ",")}×`,
  tokensPaybackPlan: (price) => `от ${price}/мес`,
  tokensPaybackTitle: (planUsd, days, fromPlan) =>
    `Стоимость по ценам API против подписки за те же ${daysText(days, "ru")} (${planUsd}); больше 1× — подписка окупается. ${
      fromPlan ? "Цена тарифа — публичная месячная; настройка «Цены подписок» её заменяет." : "Цена из настройки «Цены подписок»."
    }`,
  tokensSource: "Только треды BB, с чтением кэша. Тред, начатый до плагина, засчитан в день его последнего хода.",
  tokensPerPercentHeading: "Недельный лимит",
  tokensPerPercent: (perPercent, left, leftTokens) => `1% ≈ ${perPercent} · осталось ${left}% ≈ ${leftTokens}`,
  tokensPerPercentTitle: (tokens, used, start) =>
    `${tokens} в тредах BB с начала окна (${start}) на ${used}% лимита. Оценка: в лимит идёт и работа вне BB, а модели и кэш лимит взвешивает по-своему.`,
  tokensTop: "Самые расходные",
  tokensTopViewLabel: "Показать",
  tokensTopView: { threads: "Треды", projects: "Проекты" },
  tokensTopScopeLabel: "Считать за",
  tokensTopScope: { five: "Окно 5H", week: "Окно недели" },
  tokensNoWindow: "Ни один провайдер не сообщает такое окно.",
  tokensWindowEmpty: "В этом окне у тредов пока нет токенов.",
  tokensWindowFrom: (date) => `В окнах лимитов треды считаются по часам с ${date}; более ранних токенов окна нет (≈).`,
  tokensRunsTitle: (runs) => `${runs} ${ruPlural(runs, "запуск", "запуска", "запусков")} одной автоматизации`,
  tokensNoProject: "Без проекта",
  tokensUnlistedThreads: "Удалённые треды",
  tokensUnlistedProject: "Удалённый проект",
  tokensProjectThreads: (n) => `${n} тр.`,
  tokensProjectThreadsTitle: (n) => `${n} ${ruPlural(n, "тред", "треда", "тредов")}`,
  tokensProjectsError: "Не удалось прочитать проекты.",
  tokensThreadsToggle: (open, more) => (open ? "Скрыть" : `Ещё ${more}`),
  tokensViewLabel: "Вид",
  tokensView: { folded: "Только итоги", medium: "Итоги и сетка по дням", full: "Всё" },
  tokensUntitled: "Тред без названия",
  tokensThreadsFrom: (date) => `Треды считаются по дням с ${date}; до этого тред засчитан целиком, если его последний ход попал в период (≈ — оценка).`,
  tokensEstimated: "Оценка: включает токены треда до начала подсчёта по дням.",
  tokensSparkTitle: (total) => `За 30 дней: ${total}`,
  settingsSummary: (on, t, i, limit, claude, codex) =>
    `Лимит контекста: Claude Code ${claude ?? "авто"}, Codex ${codex ?? "авто"}, остальные ${limit} токенов. Авто-компакт: ${
      on ? `вкл, порог ${t}% от лимита` : "выкл"
    }. Опрос лимитов каждые ${i} мин.`,
  settingsHint:
    "Порядок лимита контекста: тред, провайдер, точка сжатия провайдера (Claude Code её сообщает), общий. Лимит и авто-компакт треда — в его карточке контекста или в полосе.",
  notPolledYet: "Лимиты ещё не опрошены",
  lastPoll: (ago) => `Последний опрос: ${ago}`,
  refresh: "Обновить сейчас",
  refreshing: "Обновляю…",
  refreshLimits: "Обновить лимиты",
  openSettings: "Настройки плагина",
  cardStyleLabel: "Вид карточки",
  cardStyleOption: { rows: "Строки", big: "Крупные цифры" },
  cardStyleFailed: "Не удалось сохранить вид карточки, он вернулся к прежнему.",
  resetCount: (n) => `${n} ${ruPlural(n, "сброс", "сброса", "сбросов")}`,
  resetClosest: (when) => `до ${when}`,
  resetList: (open) => (open ? "Скрыть сбросы" : "Показать сбросы"),
  resetItemTitle: (title) => title ?? "Сброс лимитов",
  resetItemExpires: (when) => (when === null ? "без срока" : `до ${when}`),
  resetUse: "Сбросить",
  resetConfirm: (n) => `Потратить 1 из ${n}? Отменить нельзя.`,
  resetConfirmYes: "Потратить",
  resetConfirmNo: "Отмена",
  resetting: "Сбрасываю…",
  resetResult: (r) => {
    if (r.status === "not_installed") return "Codex не установлен на этой машине.";
    if (r.status === "unsupported") return "Этот Codex не умеет сбрасывать лимиты; обновите Codex.";
    if (r.status === "error") return `Сброс не удался: ${r.message}`;
    const left = r.available === null ? "" : ` Осталось сбросов: ${r.available}.`;
    if (r.outcome === "reset") return `Лимиты Codex сброшены.${left}`;
    if (r.outcome === "nothingToReset") return `Codex: сбрасывать нечего.${left}`;
    if (r.outcome === "noCredit") return "Сбросов не осталось.";
    if (r.outcome === "alreadyRedeemed") return `Этот сброс уже использован.${left}`;
    return `Ответ Codex: ${r.outcome}.${left}`;
  },
  pollError: (m) => `Ошибка опроса: ${m}`,
  providerUsageNote: "Встроенный плагин «Provider usage» можно не выключать.",
  previewHeader: "Шапка",
  previewSidebar: "Значок в сайдбаре",
  previewBand: "Полоса над чатом",
  previewFloat: "Плавающий виджет",
  previewCard: "Карточка лимитов",
  previewOff: "выкл.",
  pushTitle: (provider, window, percent, left) => left ? `${provider}: лимит «${window}» — осталось ${percent}` : `${provider}: лимит «${window}» — ${percent}`,
  pushReachedTitle: (provider, window) => `${provider}: лимит «${window}» исчерпан`,
  pushPoolAccount: (account) => `${account} (пул)`,
  pushOnHosts: (title, hosts) => `${title} на ${hosts}`,
  pushPaceTitle: (provider, window) => `${provider}: лимит «${window}» не дотянет до сброса`,
  pushPaceBody: (runOutIn, beforeReset) => `При таком темпе кончится через ${runOutIn}, за ${beforeReset} до сброса.`,
  pushResetTitle: (provider, window) => `${provider}: лимит «${window}» снова доступен`,
  pushResetBody: "Окно лимита сбросилось.",
  pushBody: (resetIn) => (resetIn === null ? "Лимит почти исчерпан." : `Лимит: ${resetIn}.`),
};

export const STRINGS: Record<Lang, Strings> = { en, ru };

/** A payback ratio: «0.4», «2.1», «12»; `point` is the decimal mark. */
function ratioText(ratio: number, point: string): string {
  return (ratio >= 10 ? String(Math.round(ratio)) : ratio.toFixed(1)).replace(".", point);
}

/** A compared span: whole days, or hours under a day. */
function daysText(days: number, lang: Lang): string {
  if (days < 1) {
    const h = Math.max(1, Math.round(days * 24));
    return lang === "en" ? `${h} ${h === 1 ? "hour" : "hours"}` : `${h} ${ruPlural(h, "час", "часа", "часов")}`;
  }
  const d = Math.round(days);
  return lang === "en" ? `${d} ${d === 1 ? "day" : "days"}` : `${d} ${ruPlural(d, "день", "дня", "дней")}`;
}

/** Russian noun form for a count: 1 сброс, 2 сброса, 5 сбросов. */
function ruPlural(n: number, one: string, few: string, many: string): string {
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

// bb draws the form in definition order and has no groups or headings, so the
// first label of each group names it: DISPLAY, LIMITS, CONTEXT.
const FORM_EN = {
  language: { label: "DISPLAY · Language",
    description: "Plugin text language. Auto: the browser's; pushes use the language a browser reported last.",
    options: { auto: "Auto", en: "English", ru: "Русский" } satisfies Record<LanguageSetting, string>,
  },
  percentMode: { label: "Percents",
    description: "Limits as the share left or used. Colours stay; context and the CLI always show used.",
    options: { left: "Left", used: "Used" } satisfies Record<PercentMode, string>,
  },
  headerShow: { label: "Header",
    description: "Limits at the top right; press for details. Forecast first: a window that runs out leads. All providers: each one's worst window. Phone: a dot and the worst percent.",
    options: { numbers: "Numbers", bars: "Numbers and bars", forecast: "Forecast first", providers: "All providers", off: "Off" } satisfies Record<HeaderShow, string>,
  },
  sidebarShow: { label: "Sidebar icon",
    description: "Two rings: 5-hour outside, weekly inside. One ring: the worst window. To remove: More (…) → Customize footer.",
    options: { rings: "Two rings", ring: "One ring" } satisfies Record<SidebarShow, string>,
  },
  showBand: { label: "Band above the composer", description: "Limits and context over the message field; opens by itself when a limit runs short or context passes 80%.", },
  showFloat: { label: "Floating widget", description: "A panel at the right edge. Press to fold it into a badge; drag to move." },
  floatStyle: { label: "Floating widget style",
    description: "Big numbers: the two percents in large type. Lines: name and both percents per provider.",
    options: { big: "Big numbers", lines: "Lines" } satisfies Record<FloatStyle, string>,
  },
  cardStyle: { label: "Limits card style",
    description: "The card from the sidebar icon and the header. Rows: bar, percent, reset. Big numbers: percents only.",
    options: { rows: "Rows", big: "Big numbers" } satisfies Record<CardStyle, string>,
  },
  limitNotifyEnabled: { label: "LIMITS · Push notifications", description: "A push when a window reaches the threshold and when it runs out; once per window until its reset.", },
  limitNotifyPercent: { label: "Push at, % used", description: (min: number, max: number) => `${min}–${max}. Counted as used in both percent modes.` },
  limitNotifyPace: { label: "Push when a window won't last", description: "Earlier, once per window: at the current pace the limit runs out at least 15 min before its reset." },
  limitNotifyReset: { label: "Push when a limit is back", description: "Once, when a window that ran out resets or a reset credit clears it." },
  pollIntervalMinutes: { label: "Check every, min", description: (min: number, max: number) => `${min}–${max}.` },
  pollSlowWhenIdle: { label: "Check less when idle", description: "After 30 min with no turn in any thread, every 10 min; the next turn restores the interval. Turn off if you spend these limits outside bb too." },
  hiddenProviders: { label: "Hidden providers", description: "Ids to hide everywhere, pushes included, e.g. acp-opencode. A thread's own provider stays. Ids: bb usage-forecast status.", },
  accountPool: { label: "Account Pooler",
    description: "Limits of bb's account pool. First tab: the card opens on it; band, header, ring and widget show the account for new chats, else the freest. After machines: last tab.",
    options: { off: "Off", first: "First tab", after: "After machines" } satisfies Record<AccountPool, string>,
  },
  limitNotifyPool: { label: "Push for pool accounts",
    description: "While Account Pooler is shown and pushes are on. Accounts for new chats: the ones the pool gives new chats; needs bb 0.52.",
    options: { off: "Off", picked: "Accounts for new chats", all: "All accounts" } satisfies Record<NotifyPool, string>,
  },
  contextLimitTokens: { label: "CONTEXT · Limit, tokens", description: (min: string, max: string) => `Working size for the bar and auto-compact, ${min}–${max}, when no provider limit applies.`, },
  claudeContextLimit: { label: "Claude Code context limit", description: "0 = where Claude Code compacts itself." },
  codexContextLimit: { label: "Codex context limit", description: "0 = the limit above. Best: your model_auto_compact_token_limit." },
  autoCompactEnabled: { label: "Auto-compact", description: "Compact an idle thread at the threshold." },
  autoCompactThresholdPercent: { label: "Auto-compact at, %", description: (min: number, max: number) => `${min}–${max}. Never above the provider's own compaction point.`, },
  autoCompactTiming: { label: "Auto-compact when",
    description: "Idle: once the thread stops. Before cache: minutes before Claude Code's prompt cache ends, skipped once it has; a thread you return to keeps it all. Codex: at once.",
    options: { idle: "Idle", cache: "Before cache" } satisfies Record<CompactTiming, string>,
  },
  summaryClearEnabled: { label: "Summary and clear", description: "For agents that can't compact: summarise, clear, send the summary back. History stays.", },
  /** The thread context card's section. */
  contextSection: "Context & auto compact",
  /** The settings page sections. */
  statusSection: { label: "Status", description: "Limits polling, providers and recent compacts." },
  /** The home page section's heading. */
  homeTokens: "Tokens",
  showHomeTokens: { label: "Tokens on the home page", description: "The Tokens widget under the new-thread composer." },
  showThreadCost: { label: "Thread cost in the header", description: "What the open thread would have cost at API prices, on a wide screen. Needs «Cost at API prices»." },
  apiPrices: { label: "Cost at API prices", description: "An estimate of threads' cost from LiteLLM's public price table, downloaded once a day from GitHub. Off: no download, no costs." },
  subscriptionPrices: { label: "Subscription prices", description: "USD a month per provider, e.g. claude-code=200, codex=20. A provider not named: its plan's public price, if known. Ids: bb usage-forecast status." },
  previewSection: { label: "How it looks", description: "Header, sidebar icon, band, floating widget and limits card, live." },
  /** The sidebar footer item. */
  footerItem: en.indicatorLabel,
};

/**
 * Texts bb draws itself: the settings form and the titles of the app's
 * registrations. bb takes them once, at load, so the server defines the form
 * in the language it stored last and reloads the plugin when the setting
 * changes (server.ts); the app picks its titles from the language this device
 * saw last (app.tsx).
 */
export type FormStrings = typeof FORM_EN;

export const FORM: Record<Lang, FormStrings> = {
  en: FORM_EN,
  ru: {
    // The setting's English name stays beside it for whoever cannot read the rest.
    language: { label: "ВИД · Язык (Language)",
      description: "Язык текстов плагина. Авто — как в браузере; уведомления — на языке, который браузер сообщил последним.",
      options: { auto: "Авто (Auto)", en: "English", ru: "Русский" },
    },
    percentMode: { label: "Проценты",
      description: "Лимиты как остаток или как израсходованное. Цвета не меняются; контекст и CLI всегда показывают израсходованное.",
      options: { left: "Остаток", used: "Израсходовано" },
    },
    headerShow: { label: "Шапка",
      description: "Лимиты справа вверху; нажмите — подробности. Сначала прогноз: первым идёт окно, которое кончится. Все провайдеры: худшее окно каждого. Телефон: точка и худший процент.",
      options: { numbers: "Цифры", bars: "Цифры и полосы", forecast: "Сначала прогноз", providers: "Все провайдеры", off: "Выкл." },
    },
    sidebarShow: { label: "Значок в сайдбаре",
      description: "Два кольца: снаружи 5 часов, внутри неделя. Одно кольцо: худшее окно. Убрать: More (…) → Customize footer.",
      options: { rings: "Два кольца", ring: "Одно кольцо" },
    },
    showBand: { label: "Полоса над чатом", description: "Лимиты и контекст над полем сообщения; раскрывается сама, когда лимит на исходе или контекст выше 80%.", },
    showFloat: { label: "Плавающий виджет", description: "Панель у правого края. Нажмите — свернётся в значок; перетащите — сдвинется." },
    floatStyle: { label: "Вид плавающего виджета",
      description: "Крупные цифры: два процента крупным шрифтом. Строки: имя и оба процента каждого провайдера.",
      options: { big: "Крупные цифры", lines: "Строки" },
    },
    cardStyle: { label: "Вид карточки лимитов",
      description: "Карточка из значка в сайдбаре и из шапки. Строки: полоса, процент, сброс. Крупные цифры: только проценты.",
      options: { rows: "Строки", big: "Крупные цифры" },
    },
    limitNotifyEnabled: { label: "ЛИМИТЫ · Push-уведомления", description: "Уведомление, когда окно доходит до порога и когда лимит исчерпан; одно на окно до его сброса.", },
    limitNotifyPercent: { label: "Уведомлять при, % израсходовано", description: (min, max) => `${min}–${max}. Считается по израсходованному при любом виде процентов.`, },
    limitNotifyPace: { label: "Уведомлять, если не дотянет", description: "Раньше, одно на окно: при текущем темпе лимит кончится хотя бы за 15 мин до сброса." },
    limitNotifyReset: { label: "Уведомлять, когда лимит вернулся", description: "Одно, когда исчерпанное окно сбросилось или его сбросил кредит." },
    pollIntervalMinutes: { label: "Проверять каждые, мин", description: (min, max) => `${min}–${max}.` },
    pollSlowWhenIdle: { label: "Реже в простое", description: "Через 30 мин без ходов в тредах — раз в 10 мин; следующий ход возвращает интервал. Выключите, если тратите эти лимиты и вне bb." },
    hiddenProviders: { label: "Скрытые провайдеры", description: "Id, которые скрыть везде, в уведомлениях тоже, например acp-opencode. Провайдер самого треда остаётся. Id: bb usage-forecast status.", },
    accountPool: { label: "Пул аккаунтов",
      description: "Лимиты пула аккаунтов bb. Первой вкладкой: карточка на пуле; полоса, шапка, кольцо и виджет — аккаунт для новых чатов, иначе самый свободный. После машин: последней.",
      options: { off: "Выключено", first: "Первой вкладкой", after: "После машин" },
    },
    limitNotifyPool: { label: "Уведомлять об аккаунтах пула",
      description: "Когда пул показан и уведомления включены. Аккаунты для новых чатов: те, что пул отдаёт новым чатам; нужен bb 0.52.",
      options: { off: "Выключено", picked: "Для новых чатов", all: "Все аккаунты" },
    },
    contextLimitTokens: { label: "КОНТЕКСТ · Лимит, токены", description: (min, max) => `Рабочий размер для полосы и авто-компакта, ${min}–${max}, когда лимита провайдера нет.`, },
    claudeContextLimit: { label: "Лимит контекста Claude Code", description: "0 — там, где Claude Code сжимает контекст сам." },
    codexContextLimit: { label: "Лимит контекста Codex", description: "0 — лимит выше. Лучше всего — ваш model_auto_compact_token_limit." },
    autoCompactEnabled: { label: "Авто-компакт", description: "Сжимать простаивающий тред при достижении порога." },
    autoCompactThresholdPercent: { label: "Авто-компакт при, %", description: (min, max) => `${min}–${max}. Не выше точки, где провайдер сжимает контекст сам.`, },
    autoCompactTiming: { label: "Когда сжимать",
      description: "Сразу: как только тред затих. До конца кэша: за минуты до конца кэша промпта Claude Code, после него — пропуск; вернулись раньше — всё на месте. Codex: сразу.",
      options: { idle: "Сразу", cache: "До конца кэша" },
    },
    summaryClearEnabled: { label: "Пересказ и очистка", description: "Для агентов, которые не умеют сжимать: пересказ, очистка, пересказ отправляется обратно. История остаётся.", },
    contextSection: "Контекст и авто-компакт",
    statusSection: { label: "Состояние", description: "Опрос лимитов, провайдеры и последние сжатия." },
    homeTokens: "Токены",
    showHomeTokens: { label: "Токены на главной", description: "Виджет «Токены» под полем нового треда." },
    showThreadCost: { label: "Стоимость треда в шапке", description: "Во сколько обошёлся бы открытый тред по ценам API, на широком экране. Нужна «Стоимость по ценам API»." },
    apiPrices: { label: "Стоимость по ценам API", description: "Оценка стоимости тредов по публичной таблице цен LiteLLM, раз в сутки с GitHub. Выключено: ни загрузки, ни стоимости." },
    subscriptionPrices: { label: "Цены подписок", description: "Долларов в месяц по провайдерам, например claude-code=200, codex=20. Не указан — публичная цена тарифа, если известна. Id: bb usage-forecast status." },
    previewSection: { label: "Как это выглядит", description: "Шапка, значок в сайдбаре, полоса, плавающий виджет и карточка лимитов вживую." },
    footerItem: ru.indicatorLabel,
  },
};
