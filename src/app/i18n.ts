// UI text in English (default) and Russian, chosen by the `language` setting.
// Every user-visible string of the app and of the server's push notifications
// lives here; formatters take the table. No app imports, so the server can use it.

import type { Lang } from "../shared/language";
import { SUMMARY_MARKER } from "../shared/summary";
import type { Strings, FormStrings } from "./i18n-types";

export type { Strings, FormStrings, FieldText } from "./i18n-types";

const EN_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const en: Strings = {
  lang: "en",
  locale: "en-US",
  percentLeft: (p) => `${p} left`,
  unit: { d: "d", h: "h", m: "m" },
  limitReached: (at) => (at === null ? "Limit reached." : `Limit reached. Back ${at}.`),
  willRunOut: (reset) => `Runs out before ${reset}.`,
  runOutIn: (span) => `Runs out in ${span}.`,
  tightHeadline: (p, reset, left) => `Tight: ~${p}%${left ? " left" : ""} by ${reset}.`,
  onTrack: (reset) => `On track to ${reset}.`,
  resetAtTime: (time) => `the ${time} reset`,
  resetOnDay: (day) => `${EN_WEEKDAYS[day]}'s reset`,
  resumesAt: (time, day) => (day === null ? time : `${EN_WEEKDAYS[day]} ${time}`),
  shortWindow: { "Current session": "5H", "Weekly limit": "W" },
  fullWindow: { "Current session": "5 Hour", "Weekly limit": "Weekly" },
  hitNote: (reset) => (reset === null ? "Limit reached" : `Limit reached – ${reset}`),
  runsOutShort: (time, day) => `runs out ${day === null ? `at ${time}` : `${day} ${time}`}`,
  headerOut: (time) => `out ${time}`,
  headerShort: (span) => `short by ${span}`,
  providerShort: { "claude-code": "CC", codex: "CX" },
  providerBrief: { "claude-code": "Claude", codex: "Codex" },
  floatFold: "Press to fold, drag to move",
  floatOpen: "Press to show the limits, drag to move",
  runsOut: (time, day, before) => `Runs out ${day === null ? `at ${time}` : `${day} ${time}`}, ${before} before reset`,
  lastsUsed: (p, reset, left) => `Lasts, ~${p}% ${left ? "left" : "used"}${reset === null ? "" : `, ${reset}`}`,
  tightUsed: (p, reset, left) => `Tight, ~${p}% ${left ? "left" : "used"}${reset === null ? "" : `, ${reset}`}`,
  tooEarly: (usual, reset) => `Too early${usual === null ? "" : `, ${usual}`}${reset === null ? "" : `, ${reset}`}`,
  usuallyUsed: (p, left) => `usually ~${p}%${left ? " left" : ""}`,
  budget: (p, per) => (per === "rest" ? `${p}% left` : `≤${p}% ${per === "day" ? "a day" : "an hour"} to last`),
  resetsIn: (span) => `resets in ${span}`,
  resetNow: "resets now",
  noReset: "No reset time",
  noForecast: "No forecast yet",
  currentPace: (p, left) => `Current pace: ${p}${left ? " left" : ""} by reset`,
  usualPace: (p, n, left) => `Usual pace (${n} past windows): ${p}${left ? " left" : ""}`,
  mainPace: (line) => `${line} (main forecast)`,
  cost: (used, limit) => `${used} of ${limit}`,
  dataFrom: (clock) => `data from ${clock}`,
  noWindows: "no limit windows",
  noProviders: "No providers with limits",
  provider: "Provider",
  status: { not_installed: "not installed", unauthenticated: "no usage access", expired: "sign-in expired", error: "error", },
  statusError: (m) => `error: ${m}`,
  loading: "Loading limits",
  unavailable: (m) => `Limits unavailable: ${m}`,
  noDataYet: "No limit data yet",
  hostStale: (clock) => `Host unavailable, data from ${clock}`,
  poolTab: "Pool",
  poolStale: (clock) => `No fresh data, from ${clock}`,
  hostsUnavailable: (hosts) => `Unavailable: ${hosts}`,
  hostUnknown: "No data for this host",
  pollFailed: (m) => `Poll failed: ${m}`,
  updated: (ago) => `Updated ${ago}`,
  justNow: "just now",
  ago: (span) => `${span} ago`,
  showDetails: "Show details",
  hideDetails: "Hide details",
  hideProvider: "Hide",
  hideProviderLabel: (provider) => `Hide ${provider} here and in notifications`,
  collapse: "Collapse",
  recentCompactsCount: (n) => `Recent compacts (${n})`,
  context: "Context",
  contextShort: "Ctx",
  contextTitle: (limit, window) => limit < window ? `Context: used of the ${limit.toLocaleString("en-US")} limit (window ${window.toLocaleString("en-US")})` : "Context",
  contextUsed: (p) => `${p} used`,
  freeOf: (free, limit) => `${free} free of ${limit}`,
  notMeasured: "not measured yet",
  categories: { messages: "Messages", tools: "Tools", other: "Other" },
  contextBreakdown: "Context breakdown",
  limitLine: (limit, source, provider, window) =>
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
  limitRange: (min, max) => `Limit ${min}–${max}k tokens, blank for the provider's or global limit`,
  providerCompactsAt: (t, p) => `The provider compacts on its own at ${t} (${p} of the window)`,
  compactUnsupported: "Provider cannot compact",
  summaryClearNote: "Provider cannot compact: Compact asks for a summary, clears the context and sends the summary back",
  compact: "Compact",
  compacting: "Compacting…",
  compactTitle: "Compact the thread context (/compact)",
  compactBusyTitle: "Agent is replying",
  compactDidNotStart: "Compact did not start",
  summaryClearTitle: "Ask the agent for a summary, clear the context and send the summary back",
  autoCompact: "Auto compact",
  autoCompactAt: (p) => `Auto compact at ${p}`,
  autoCompactHint: "Auto compact for this thread. Threshold: settings or context card.",
  autoCompactNext: {
    unsupported: "this agent cannot compact",
    planned: (span) => `compacts in ${span}, before the cache expires`,
    cooldown: (time) => `waits until ${time} after the last try`,
    below: (p) => `now ${p}`,
    afterTurn: "compacts after this turn",
    nextTurn: "compacts after the next turn",
  },
  thresholdLabel: "Auto compact threshold, %",
  thresholdShort: "Threshold, %",
  thresholdRange: (min, max) => `Threshold ${min}–${max}%`,
  threadAutoCompact: "Thread auto compact",
  apply: "Apply",
  mode: { inherit: "as in settings", off: "off", on: "on" },
  autoOff: (thread) => `Auto compact: off${thread ? " (this thread)" : ""}`,
  autoOn: (at, actsAt, atTokens, thread, paused) =>
    `Auto compact: on at ${at}${actsAt === null ? "" : `, acts at ${actsAt}`}${atTokens === null ? "" : ` (${atTokens})`}${
      thread ? " (this thread)" : ""
    }${paused === null ? "" : `, paused for ${paused}`}`,
  askPast: (p, t) => `Context is already at ${p}, past ${t}. Auto compact:`,
  now: "Now",
  afterNextReply: "After the next reply",
  recentCompacts: "Recent compacts",
  trigger: { auto: "auto", manual: "manual" },
  result: { compacted: "compacted", failed: "failed", unsupported: "unsupported", cancelled: "cancelled" },
  viaSummary: " (summary and clear)",
  summaryRequest:
    "The Ultimate Usage Widgets plugin (usage-forecast) is about to clear this thread's context to free the context window. " +
    "Write a summary of the conversation so far that lets you continue the work after the clear: the goal, " +
    "decisions made, the current state, open questions, next steps, and the exact names you will need " +
    "(files, commands, identifiers, values). Do not call tools and do not change files. " +
    `Start your answer with the line ${SUMMARY_MARKER}.`,
  summaryRestore: (summary) =>
    "The Ultimate Usage Widgets plugin (usage-forecast) cleared this thread's context to free the context window. Below is the summary " +
    "you wrote just before the clear; treat it as the conversation so far and continue from it. " +
    "Do not start any work now: reply with one short line that you have it.\n\n" +
    `${SUMMARY_MARKER}\n${summary}`,
  indicatorLabel: "Usage limits",
  paceStateName: { calm: "on track", tight: "tight", short: "runs out before reset", critical: "critical", hit: "limit reached" },
  noLimitsData: "No limits data",
  alsoOn: (hosts) => `also ${hosts}`,
  tokensLine: (thread, today, month) =>
    `Tokens: ${[thread === null ? null : `thread ${thread}`, today === null ? null : `today ${today}`, month === null ? null : `month ${month}`]
      .filter((p) => p !== null)
      .join(" · ")}`,
  tokensTodayMonth: (today, month) => `today ${today} · month ${month}`,
  tokensTitle: (thread, today, month) =>
    [
      "Tokens without cache reads (with them in brackets).",
      thread === null ? null : `This thread: ${thread}.`,
      today === null ? null : `The provider today: ${today}.`,
      month === null ? null : `The provider this month: ${month}.`,
      "Counts BB threads only; use of the same account outside BB is not included.",
    ]
      .filter((p) => p !== null)
      .join("\n"),
  tokenPeriod: { all: "All time", d30: "30d", d7: "7d", today: "Today" },
  tokenPeriodLabel: "Period",
  tokensWord: "tokens",
  tokensBreakdown: (inOut, cached) =>
    [inOut === null ? null : `${inOut.in} in`, inOut === null ? null : `${inOut.out} out`, cached === null ? null : `${cached} cached`]
      .filter((p) => p !== null)
      .join(" · "),
  tokensOutFrom: (date) => `In and out are counted from ${date}.`,
  tokensSince: (date) => `since ${date}`,
  tokensDaily: "Daily",
  tokensDay: (date, total, top) => [date, total ?? "no tokens", top].filter((p) => p !== null).join(" · "),
  tokensNoDayData: "no data",
  tokensColumns: { agent: "Agent", cache: "Cache", plan: "Plan" },
  tokensNoData: "No token data yet.",
  tokensCollecting: "Counting earlier threads…",
  tokensPlans: (plans) => `Plans: ${plans}`,
  tokensCost: (usd, from) => (from === null ? `≈ ${usd} at API prices` : `≈ ${usd} at API prices from ${from}`),
  tokensCostTitle: "An estimate at the models' API prices (LiteLLM's table), not a bill: a subscription is not charged per token. Cache writes count at the input price.",
  tokensPayback: (name, usd, ratio, price) => `${name}: ${usd} · ${ratioText(ratio, ".")}× of ${price}/mo`,
  tokensPaybackTitle: (planUsd, days, fromPlan) =>
    `The cost at API prices against the subscription for the same ${daysText(days, "en")} (${planUsd}); above 1× the subscription pays off. ${
      fromPlan ? "The plan's public monthly price; «Subscription prices» overrides it." : "Price from «Subscription prices»."
    }`,
  tokensSource: "BB threads only, cache reads included. A thread from before the plugin counts on the day of its last turn.",
  tokensPerPercentHeading: "Weekly limit",
  tokensPerPercent: (perPercent, left, leftTokens) => `1% ≈ ${perPercent} · ${left}% left ≈ ${leftTokens}`,
  tokensPerPercentTitle: (tokens, used, start) =>
    `${tokens} in BB threads since the window began (${start}) for ${used}% of the limit. An estimate: use outside BB counts toward the limit too, and the limit weighs models and cache differently.`,
  tokensTop: "Top spenders",
  tokensTopViewLabel: "Show",
  tokensTopView: { threads: "Threads", projects: "Projects" },
  tokensTopScopeLabel: "Count over",
  tokensTopScope: { five: "5H window", week: "Week window" },
  tokensNoWindow: "No provider reports this window.",
  tokensWindowEmpty: "No thread tokens in this window yet.",
  tokensWindowFrom: (date) => `In limit windows threads are counted by hour from ${date}; earlier tokens of the window are missing (≈).`,
  tokensRunsTitle: (runs) => `${runs} runs of one automation`,
  tokensNoProject: "No project",
  tokensUnlistedThreads: "Deleted threads",
  tokensUnlistedProject: "Deleted project",
  tokensProjectThreads: (n) => `${n} thr.`,
  tokensProjectThreadsTitle: (n) => `${n} ${n === 1 ? "thread" : "threads"}`,
  tokensProjectsError: "Could not read the projects.",
  tokensThreadsToggle: (open, more) => (open ? "Show fewer" : `Show ${more} more`),
  tokensWidgetToggle: (open) => (open ? "Collapse" : "Expand"),
  tokensUntitled: "Untitled thread",
  tokensThreadsFrom: (date) => `Threads are counted by day from ${date}; before that a thread counts in full if its last turn falls in the period (≈, an estimate).`,
  tokensEstimated: "Estimate: includes the thread's tokens from before daily counting began.",
  tokensSparkTitle: (total) => `Last 30 days: ${total}`,
  settingsSummary: (on, t, i, limit, claude, codex) =>
    `Context limit: Claude Code ${claude ?? "auto"}, Codex ${codex ?? "auto"}, otherwise ${limit} tokens. Auto compact: ${
      on ? `on, threshold ${t}% of the limit` : "off"
    }. Limits polled every ${i} min.`,
  settingsHint:
    "Context limit order: thread, provider, the provider's own compact point (Claude Code reports it), global. A thread's limit and auto compact: its context card or the band.",
  notPolledYet: "Limits not polled yet",
  lastPoll: (ago) => `Last poll: ${ago}`,
  refresh: "Refresh now",
  refreshing: "Refreshing…",
  refreshLimits: "Refresh limits",
  openSettings: "Plugin settings",
  cardStyleLabel: "Card style",
  cardStyleOption: { rows: "Rows", big: "Big numbers" },
  cardStyleFailed: "Could not save the card style; it is back as it was.",
  resetCount: (n) => `${n} ${n === 1 ? "reset" : "resets"}`,
  resetClosest: (when) => `until ${when}`,
  resetList: (open) => (open ? "Hide reset credits" : "Show reset credits"),
  resetItemTitle: (title) => title ?? "Limit reset",
  resetItemExpires: (when) => (when === null ? "no expiry" : `expires ${when}`),
  resetUse: "Reset",
  resetConfirm: (n) => `Spend 1 of ${n}? It can't be undone.`,
  resetConfirmYes: "Spend",
  resetConfirmNo: "Cancel",
  resetting: "Resetting…",
  resetResult: (r) => {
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
  pollError: (m) => `Poll error: ${m}`,
  providerUsageNote: "The built-in «Provider usage» plugin can stay on.",
  previewHeader: "Header",
  previewSidebar: "Sidebar icon",
  previewBand: "Band above the composer",
  previewFloat: "Floating widget",
  previewCard: "Limits card",
  previewOff: "off",
  pushTitle: (provider, window, percent, left) => left ? `${provider}: ${window} limit, ${percent} left` : `${provider}: ${window} limit at ${percent}`,
  pushReachedTitle: (provider, window) => `${provider}: ${window} limit reached`,
  pushOnHosts: (title, hosts) => `${title} on ${hosts}`,
  pushPaceTitle: (provider, window) => `${provider}: ${window} limit won't last`,
  pushPaceBody: (runOutIn, beforeReset) => `At this pace it runs out in ${runOutIn}, ${beforeReset} before its reset.`,
  pushResetTitle: (provider, window) => `${provider}: ${window} limit is back`,
  pushResetBody: "The window has reset.",
  pushBody: (resetIn) => (resetIn === null ? "Usage limit is close." : `The limit ${resetIn}.`),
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
  tokensBreakdown: (inOut, cached) =>
    [inOut === null ? null : `вход ${inOut.in}`, inOut === null ? null : `выход ${inOut.out}`, cached === null ? null : `из кэша ${cached}`]
      .filter((p) => p !== null)
      .join(" · "),
  tokensOutFrom: (date) => `Вход и выход считаются с ${date}.`,
  tokensSince: (date) => `с ${date}`,
  tokensDaily: "По дням",
  tokensDay: (date, total, top) => [date, total ?? "нет токенов", top].filter((p) => p !== null).join(" · "),
  tokensNoDayData: "нет данных",
  tokensColumns: { agent: "Агент", cache: "Кэш", plan: "План" },
  tokensNoData: "Данных о токенах пока нет.",
  tokensCollecting: "Считаю прошлые треды…",
  tokensPlans: (plans) => `Планы: ${plans}`,
  tokensCost: (usd, from) => (from === null ? `≈ ${usd} по ценам API` : `≈ ${usd} по ценам API с ${from}`),
  tokensCostTitle: "Оценка по ценам моделей в API (таблица LiteLLM), а не счёт: подписка не платит за токены. Запись в кэш считается по цене входа.",
  tokensPayback: (name, usd, ratio, price) => `${name}: ${usd} · ${ratioText(ratio, ",")}× от ${price}/мес`,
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
  tokensWidgetToggle: (open) => (open ? "Свернуть" : "Развернуть"),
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
export const FORM: Record<Lang, FormStrings> = {
  en: {
    language: { label: "DISPLAY · Language", description: "Plugin text language." },
    percentMode: { label: "Percents",
      description: "Limits as the share left or used. Colours stay; context and the CLI always show used.",
      options: { left: "Left", used: "Used" },
    },
    headerShow: { label: "Header",
      description: "Limits at the top right; press for details. Forecast first: a window that runs out leads. All providers: each one's worst window. Phone: a dot and the worst percent.",
      options: { numbers: "Numbers", bars: "Numbers and bars", forecast: "Forecast first", providers: "All providers", off: "Off" },
    },
    sidebarShow: { label: "Sidebar icon",
      description: "Two rings: 5-hour outside, weekly inside. One ring: the worst window. To remove: More (…) → Customize footer.",
      options: { rings: "Two rings", ring: "One ring" },
    },
    showBand: { label: "Band above the composer", description: "Limits and context over the message field; opens by itself when a limit runs short or context passes 80%.", },
    showFloat: { label: "Floating widget", description: "A panel at the right edge. Press to fold it into a badge; drag to move." },
    floatStyle: { label: "Floating widget style",
      description: "Big numbers: the two percents in large type. Lines: name and both percents per provider.",
      options: { big: "Big numbers", lines: "Lines" },
    },
    cardStyle: { label: "Limits card style",
      description: "The card from the sidebar icon and the header. Rows: bar, percent, reset. Big numbers: percents only.",
      options: { rows: "Rows", big: "Big numbers" },
    },
    limitNotifyEnabled: { label: "LIMITS · Push notifications", description: "A push when a window reaches the threshold and when it runs out; once per window until its reset.", },
    limitNotifyPercent: { label: "Push at, % used", description: (min, max) => `${min}–${max}. Counted as used in both percent modes.` },
    limitNotifyPace: { label: "Push when a window won't last", description: "Earlier, once per window: at the current pace the limit runs out at least 15 min before its reset." },
    limitNotifyReset: { label: "Push when a limit is back", description: "Once, when a window that ran out resets or a reset credit clears it." },
    pollIntervalMinutes: { label: "Check every, min", description: (min, max) => `${min}–${max}.` },
    pollSlowWhenIdle: { label: "Check less when idle", description: "After 30 min with no turn in any thread, every 10 min; the next turn restores the interval. Turn off if you spend these limits outside bb too." },
    hiddenProviders: { label: "Hidden providers", description: "Ids to hide everywhere, pushes included, e.g. acp-opencode. A thread's own provider stays. Ids: bb usage-forecast status.", },
    accountPool: { label: "Account Pooler",
      description: "Limits of bb's account pool. First tab: the card opens on the pool and the band, header, ring and widget show its freest account. After machines: a last tab.",
      options: { off: "Off", first: "First tab", after: "After machines" },
    },
    contextLimitTokens: { label: "CONTEXT · Limit, tokens", description: (min, max) => `Working size for the bar and auto-compact, ${min}–${max}, when no provider limit applies.`, },
    claudeContextLimit: { label: "Claude Code context limit", description: "0 = where Claude Code compacts itself." },
    codexContextLimit: { label: "Codex context limit", description: "0 = the limit above. Best: your model_auto_compact_token_limit." },
    autoCompactEnabled: { label: "Auto-compact", description: "Compact an idle thread at the threshold." },
    autoCompactThresholdPercent: { label: "Auto-compact at, %", description: (min, max) => `${min}–${max}. Never above the provider's own compaction point.`, },
    autoCompactTiming: { label: "Auto-compact when",
      description: "Idle: once the thread stops. Before cache: minutes before Claude Code's prompt cache ends, skipped once it has; a thread you return to keeps it all. Codex: at once.",
      options: { idle: "Idle", cache: "Before cache" },
    },
    summaryClearEnabled: { label: "Summary and clear", description: "For agents that can't compact: summarise, clear, send the summary back. History stays.", },
    contextSection: "Context & auto compact",
    statusSection: { label: "Status", description: "Limits polling, providers and recent compacts." },
    homeTokens: "Tokens",
    showHomeTokens: { label: "Tokens on the home page", description: "The Tokens widget under the new-thread composer." },
    apiPrices: { label: "Cost at API prices", description: "An estimate of threads' cost from LiteLLM's public price table, downloaded once a day from GitHub. Off: no download, no costs." },
    subscriptionPrices: { label: "Subscription prices", description: "USD a month per provider, e.g. claude-code=200, codex=20. A provider not named: its plan's public price, if known. Ids: bb usage-forecast status." },
    previewSection: { label: "How it looks", description: "Header, sidebar icon, band, floating widget and limits card, live." },
    footerItem: en.indicatorLabel,
  },
  ru: {
    // The setting's English name stays beside it for whoever cannot read the rest.
    language: { label: "ВИД · Язык (Language)", description: "Язык текстов плагина." },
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
      description: "Лимиты пула аккаунтов bb. Первой вкладкой: карточка открывается на пуле, а полоса, шапка, кольцо и виджет берут его самый свободный аккаунт. После машин: последняя вкладка.",
      options: { off: "Выключено", first: "Первой вкладкой", after: "После машин" },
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
    apiPrices: { label: "Стоимость по ценам API", description: "Оценка стоимости тредов по публичной таблице цен LiteLLM, раз в сутки с GitHub. Выключено: ни загрузки, ни стоимости." },
    subscriptionPrices: { label: "Цены подписок", description: "Долларов в месяц по провайдерам, например claude-code=200, codex=20. Не указан — публичная цена тарифа, если известна. Id: bb usage-forecast status." },
    previewSection: { label: "Как это выглядит", description: "Шапка, значок в сайдбаре, полоса, плавающий виджет и карточка лимитов вживую." },
    footerItem: ru.indicatorLabel,
  },
};
