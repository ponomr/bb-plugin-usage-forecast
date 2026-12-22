// Server entry: settings, the limits poller, storage, auto-compact, RPC
// `usage-forecast.v1` and the `bb usage-forecast` CLI.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  CONTEXT_LIMIT_DEFAULT_TOKENS,
  CONTEXT_LIMIT_MAX_TOKENS,
  CONTEXT_LIMIT_MIN_TOKENS,
  contextLimitSchema,
  LIMIT_NOTIFY_DEFAULT_PERCENT,
  LIMIT_NOTIFY_MAX_PERCENT,
  LIMIT_NOTIFY_MIN_PERCENT,
  limitNotifySchema,
  LIMITS_TAG,
  PROVIDER_LIMIT_AUTO,
  PROVIDER_LIMIT_SETTINGS,
  providerLimitSchema,
  pollIntervalSchema,
  POLL_DEFAULT_MINUTES,
  POLL_MAX_MINUTES,
  POLL_MIN_MINUTES,
  thresholdSchema,
  threadTag,
  TOKENS_TAG,
  THRESHOLD_DEFAULT_PERCENT,
  THRESHOLD_MAX_PERCENT,
  THRESHOLD_MIN_PERCENT,
  usageForecastContract,
} from "./src/shared/contract";
import { AutoCompactor } from "./src/server/auto-compact";
import { CodexResets, codexHosts, HOST_CALL_TIMEOUT_MS } from "./src/server/codex-resets";
import { codexHostContract } from "./src/shared/codex-resets";
import { createCli } from "./src/server/cli";
import { LimitNotifier } from "./src/server/limit-notifier";
import { Poller, pollMinutes, TICK_CRON } from "./src/server/poller";
import { ACCOUNT_POOL_PLUGIN_ID, PoolPoller } from "./src/server/pool";
import { ExtraSources } from "./src/server/extra-sources";
import { ACCOUNT_POOL, CARD_STYLE, COMPACT_TIMING, FLOAT_STYLE, HEADER_SHOW, LANGUAGE, NOTIFY_POOL, PERCENT_MODE, resolveLang, SIDEBAR_SHOW } from "./src/shared/setting-enums";
import { createService, hideProvider, setCardStyle } from "./src/server/rpc";
import { Storage } from "./src/server/storage";
import { TokenCounter } from "./src/server/token-counter";
import { parseSettings, type ThreadsSdk } from "./src/server/threads";
import { FORM } from "./src/app/i18n";
import { formRelabeler, takesClientLanguage } from "./src/server/form-language";
import { TurnPoll } from "./src/server/turn-poll";
import { cleanMessage } from "./src/server/messages";
import { downloadText, Prices } from "./src/server/prices";

export const POLL_SCHEDULE = "poll-limits";

/** The bb plugin that delivers pushes, and the answer of its `notifications.send`. */
export const PUSH_PLUGIN_ID = "push-notifications";
const pushSendOutput = z.object({
  ok: z.literal(true),
  channels: z.array(z.enum(["web", "desktop", "mobile"])),
});

/** Thread events after which the context fill is re-read. */
export const CONTEXT_EVENT_TYPES: ReadonlySet<string> = new Set([
  "thread/contextWindowUsage/updated",
  "thread/tokenUsage/updated",
  "thread/compacted",
  "thread/context/cleared",
]);

/** Shortest gap between two invalidations of one thread from context events. */
export const CONTEXT_INVALIDATE_MIN_MS = 2_000;

/** 10000 → "10k", 2000000 → "2M". */
const tokensShort = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1_000}k`);

export default async function plugin(bb: BbPluginApi) {
  const storage = new Storage(bb.storage.kv);
  // bb takes the form's labels only here; a new language reloads the plugin
  // (src/server/form-language.ts).
  const formLang = await storage.formLanguage();
  const f = FORM[formLang];
  const settingsHandle = bb.settings.define({
    language: {
      type: "select",
      label: f.language.label,
      description: f.language.description,
      options: [...LANGUAGE.values],
      experimental_optionLabels: f.language.options,
      default: LANGUAGE.default,
    },
    percentMode: {
      type: "select",
      label: f.percentMode.label,
      description: f.percentMode.description,
      options: [...PERCENT_MODE.values],
      experimental_optionLabels: f.percentMode.options,
      default: PERCENT_MODE.default,
    },
    headerShow: {
      type: "select",
      label: f.headerShow.label,
      description: f.headerShow.description,
      options: [...HEADER_SHOW.values],
      experimental_optionLabels: f.headerShow.options,
      default: HEADER_SHOW.default,
    },
    sidebarShow: {
      type: "select",
      label: f.sidebarShow.label,
      description: f.sidebarShow.description,
      options: [...SIDEBAR_SHOW.values],
      experimental_optionLabels: f.sidebarShow.options,
      default: SIDEBAR_SHOW.default,
    },
    showBand: { type: "boolean", label: f.showBand.label, description: f.showBand.description, default: true },
    showFloat: { type: "boolean", label: f.showFloat.label, description: f.showFloat.description, default: false },
    showHomeTokens: { type: "boolean", label: f.showHomeTokens.label, description: f.showHomeTokens.description, default: true },
    showThreadCost: { type: "boolean", label: f.showThreadCost.label, description: f.showThreadCost.description, default: true },
    apiPrices: { type: "boolean", label: f.apiPrices.label, description: f.apiPrices.description, default: true },
    subscriptionPrices: { type: "string", label: f.subscriptionPrices.label, description: f.subscriptionPrices.description, default: "" },
    floatStyle: {
      type: "select",
      label: f.floatStyle.label,
      description: f.floatStyle.description,
      options: [...FLOAT_STYLE.values],
      experimental_optionLabels: f.floatStyle.options,
      default: FLOAT_STYLE.default,
    },
    cardStyle: {
      type: "select",
      label: f.cardStyle.label,
      description: f.cardStyle.description,
      options: [...CARD_STYLE.values],
      experimental_optionLabels: f.cardStyle.options,
      default: CARD_STYLE.default,
    },
    limitNotifyEnabled: {
      type: "boolean",
      label: f.limitNotifyEnabled.label,
      description: f.limitNotifyEnabled.description,
      default: true,
    },
    limitNotifyPercent: {
      type: "number",
      label: f.limitNotifyPercent.label,
      description: f.limitNotifyPercent.description(LIMIT_NOTIFY_MIN_PERCENT, LIMIT_NOTIFY_MAX_PERCENT),
      default: LIMIT_NOTIFY_DEFAULT_PERCENT,
      experimental_schema: limitNotifySchema,
    },
    limitNotifyPace: { type: "boolean", label: f.limitNotifyPace.label, description: f.limitNotifyPace.description, default: true },
    limitNotifyReset: { type: "boolean", label: f.limitNotifyReset.label, description: f.limitNotifyReset.description, default: true },
    pollIntervalMinutes: {
      type: "number",
      label: f.pollIntervalMinutes.label,
      description: f.pollIntervalMinutes.description(POLL_MIN_MINUTES, POLL_MAX_MINUTES),
      default: POLL_DEFAULT_MINUTES,
      experimental_schema: pollIntervalSchema,
    },
    pollSlowWhenIdle: { type: "boolean", label: f.pollSlowWhenIdle.label, description: f.pollSlowWhenIdle.description, default: true },
    hiddenProviders: { type: "string", label: f.hiddenProviders.label, description: f.hiddenProviders.description, default: "" },
    accountPool: {
      type: "select",
      label: f.accountPool.label,
      description: f.accountPool.description,
      options: [...ACCOUNT_POOL.values],
      experimental_optionLabels: f.accountPool.options,
      default: ACCOUNT_POOL.default,
    },
    limitNotifyPool: {
      type: "select",
      label: f.limitNotifyPool.label,
      description: f.limitNotifyPool.description,
      options: [...NOTIFY_POOL.values],
      experimental_optionLabels: f.limitNotifyPool.options,
      default: NOTIFY_POOL.default,
    },
    contextLimitTokens: {
      type: "number",
      label: f.contextLimitTokens.label,
      description: f.contextLimitTokens.description(tokensShort(CONTEXT_LIMIT_MIN_TOKENS), tokensShort(CONTEXT_LIMIT_MAX_TOKENS)),
      default: CONTEXT_LIMIT_DEFAULT_TOKENS,
      experimental_schema: contextLimitSchema,
    },
    [PROVIDER_LIMIT_SETTINGS["claude-code"]]: {
      type: "number",
      label: f.claudeContextLimit.label,
      description: f.claudeContextLimit.description,
      default: PROVIDER_LIMIT_AUTO,
      experimental_schema: providerLimitSchema,
    },
    [PROVIDER_LIMIT_SETTINGS.codex]: {
      type: "number",
      label: f.codexContextLimit.label,
      description: f.codexContextLimit.description,
      default: PROVIDER_LIMIT_AUTO,
      experimental_schema: providerLimitSchema,
    },
    autoCompactEnabled: { type: "boolean", label: f.autoCompactEnabled.label, description: f.autoCompactEnabled.description, default: false },
    autoCompactThresholdPercent: {
      type: "number",
      label: f.autoCompactThresholdPercent.label,
      description: f.autoCompactThresholdPercent.description(THRESHOLD_MIN_PERCENT, THRESHOLD_MAX_PERCENT),
      default: THRESHOLD_DEFAULT_PERCENT,
      experimental_schema: thresholdSchema,
    },
    autoCompactTiming: {
      type: "select",
      label: f.autoCompactTiming.label,
      description: f.autoCompactTiming.description,
      options: [...COMPACT_TIMING.values],
      experimental_optionLabels: f.autoCompactTiming.options,
      default: COMPACT_TIMING.default,
    },
    summaryClearEnabled: {
      type: "boolean",
      label: f.summaryClearEnabled.label,
      description: f.summaryClearEnabled.description,
      default: false,
    },
  });
  const clientLang = async () => (await storage.clientLanguage())?.lang ?? null;
  const settings = async () => parseSettings(await settingsHandle.get(), await clientLang());

  const invalidateLimits = () => bb.rpc.experimental_invalidate([LIMITS_TAG]);
  const invalidateThread = (threadId: string) => bb.rpc.experimental_invalidate([LIMITS_TAG, threadTag(threadId)]);
  // A new threshold or switch changes every thread's effective policy.
  settingsHandle.onChange(() => bb.rpc.experimental_invalidateAll());
  const relabel = formRelabeler(formLang, {
    stored: () => storage.formLanguage(),
    store: (lang) => storage.setFormLanguage(lang),
    reload: () => bb.sdk.plugins.reload({ pluginId: bb.pluginId }),
    log: bb.log,
  });
  /** The form's language for these settings values: `auto` follows the client's language. */
  const formLangOf = async (values: Record<string, unknown>) =>
    resolveLang(LANGUAGE.parse(values.language), await clientLang());
  settingsHandle.onChange((next) => void formLangOf(next).then(relabel));

  // `bb.sdk` is bind-gated, so it is read inside each call.
  const threads: ThreadsSdk = {
    get: (args) => bb.sdk.threads.get(args),
    context: (args) => bb.sdk.threads.context(args),
    getPluginMetadata: (args) => bb.sdk.threads.getPluginMetadata(args),
    updatePluginMetadata: (args) =>
      bb.sdk.threads.updatePluginMetadata(args as Parameters<typeof bb.sdk.threads.updatePluginMetadata>[0]),
    compact: (args) => bb.sdk.threads.compact(args),
    send: ({ input, ...rest }) => bb.sdk.threads.send({ ...rest, input: input.map((item) => ({ ...item, mentions: [] })) }),
    output: (args) => bb.sdk.threads.output(args),
    clearContext: (args) => bb.sdk.threads.clearContext(args),
    environment: (args) => bb.sdk.environments.get(args),
    list: (args) => bb.sdk.threads.list(args),
    events: (args) => bb.sdk.threads.events.list(args),
  };

  const notifier = new LimitNotifier({
    storage,
    settings,
    send: async ({ title, body }) =>
      (
        await bb.sdk.plugins.callRpc({
          pluginId: PUSH_PLUGIN_ID,
          method: "notifications.send",
          input: { title, body },
          outputSchema: pushSendOutput,
        })
      ).channels,
    log: bb.log,
  });

  // Codex reset credits come from the host entry (`host.ts`) on each host.
  const codexHost = bb.hosts.experimental_client({ contract: codexHostContract });
  const resets = new CodexResets({
    host: {
      credits: (hostId) => codexHost.call("codexResetCredits", {}, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS }),
      consume: (hostId, idempotencyKey) => codexHost.call("codexResetConsume", { idempotencyKey }, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS }),
    },
    invalidate: invalidateLimits,
    log: bb.log,
  });

  // bb's last thread activity: a turn starting or ending. Idle long enough, polls slow down.
  let lastActivityAt = Date.now();
  const intervalMinutes = async () => {
    const s = await settings();
    return pollMinutes(s.pollIntervalMinutes, s.pollSlowWhenIdle, lastActivityAt, Date.now());
  };
  // Providers that other plugins publish over `provider-usage.v1` (Kimi, Gemini…), added to each host's answer.
  const extraSources = new ExtraSources({
    discover: (method) => bb.sdk.plugins.experimental_discoverRpc({ method }),
    rpc: (pluginId, method, input, outputSchema) => bb.sdk.plugins.callRpc({ pluginId, method, input, outputSchema }),
    primaryHostId: async () => (await bb.sdk.system.config()).primaryHostId,
    log: bb.log,
  });
  const poller = new Poller({
    usageLimits: async (args) => extraSources.merge(await bb.sdk.system.usageLimits(args), args.hostId),
    hosts: () => bb.sdk.hosts.list(),
    primaryHostId: async () => (await bb.sdk.system.config()).primaryHostId,
    storage,
    intervalMinutes,
    invalidate: invalidateLimits,
    afterPoll: async (hosts, now) => {
      // Not awaited: a cold `codex app-server` must not hold up the poll.
      void resets.refresh(codexHosts(hosts));
      await notifier.checkHosts(hosts, now);
    },
    log: bb.log,
  });

  // bb's Account Pooler, read over its own RPC while the `accountPool` setting is on.
  const pool = new PoolPoller({
    rpc: (method, input, outputSchema) =>
      bb.sdk.plugins.callRpc({ pluginId: ACCOUNT_POOL_PLUGIN_ID, method, input, outputSchema }),
    storage,
    setting: async () => (await settings()).accountPool,
    intervalMinutes,
    invalidate: invalidateLimits,
    afterPoll: (accounts, now) => notifier.checkPool(accounts, now),
    log: bb.log,
  });
  // Turning the pool on reads it at once instead of on the next due tick.
  let poolSetting = (await settings()).accountPool;
  settingsHandle.onChange(() => {
    void settings().then((next) => {
      const was = poolSetting;
      poolSetting = next.accountPool;
      if (was === "off" && next.accountPool !== "off") void pool.poll(false);
    });
  });

  const compactor = new AutoCompactor({ threads, storage, settings, invalidate: invalidateThread, log: bb.log });
  bb.onDispose(() => compactor.dispose());

  // API prices for the cost estimate: LiteLLM's table, downloaded at most daily while `apiPrices` is on.
  const prices = new Prices({ download: downloadText, storage, log: bb.log });
  const counter = new TokenCounter({
    threads,
    projects: { list: (args) => bb.sdk.projects.list(args) },
    storage,
    costs: { enabled: async () => (await settings()).apiPrices, priceOf: (model) => prices.priceOf(model) },
    invalidate: () => bb.rpc.experimental_invalidate([TOKENS_TAG]),
    log: bb.log,
  });
  bb.onDispose(() => counter.dispose());

  const service = createService({ threads, storage, settings, poller, pool, compactor, invalidateThread, resets, invalidateLimits });

  // Before the first poll, so no poll writes a list while it is checked.
  try {
    const dropped = await storage.dropEarlyClosedWindows(Date.now());
    if (dropped > 0) bb.log.info(`dropped ${dropped} closed windows that ended early`);
  } catch (err) {
    bb.log.warn(`closed windows check failed: ${cleanMessage(err)}`);
  }
  bb.background.schedule(POLL_SCHEDULE, TICK_CRON, async () => {
    // The pool never throws; the hosts' tick may, to mark the schedule failed.
    await pool.tick();
    await poller.tick();
  });

  bb.events.on("thread.active", ({ thread }) => {
    lastActivityAt = Date.now();
    compactor.onActive(thread.id);
  });
  // A turn that moved the context number, or a compaction, invalidates the
  // thread's RPC cache so an open app re-reads at once instead of on its
  // backstop poll (after bb-plugin-context-meter). The host reports a usage
  // event on every tool call of a turn, so invalidations of one thread are
  // coalesced to one per CONTEXT_INVALIDATE_MIN_MS.
  const contextTimers = new Map<string, { timer: ReturnType<typeof setTimeout> | null; lastAt: number }>();
  const invalidateThreadSoon = (threadId: string) => {
    const now = Date.now();
    const entry = contextTimers.get(threadId) ?? { timer: null, lastAt: 0 };
    if (entry.timer !== null) return;
    entry.timer = setTimeout(
      () => {
        entry.timer = null;
        entry.lastAt = Date.now();
        invalidateThread(threadId);
      },
      Math.max(0, entry.lastAt + CONTEXT_INVALIDATE_MIN_MS - now),
    );
    contextTimers.set(threadId, entry);
    for (const [id, e] of contextTimers) if (e.timer === null && e.lastAt + CONTEXT_INVALIDATE_MIN_MS <= now) contextTimers.delete(id);
  };
  const unsubscribe = bb.sdk.subscribe({
    event: "thread:changed",
    callback: (event) => {
      if (typeof event.id !== "string" || event.id === "") return;
      const types = event.metadata?.eventTypes;
      if (!Array.isArray(types) || !types.some((t) => CONTEXT_EVENT_TYPES.has(t))) return;
      invalidateThreadSoon(event.id);
    },
  });
  bb.onDispose(() => {
    unsubscribe();
    for (const e of contextTimers.values()) if (e.timer !== null) clearTimeout(e.timer);
    contextTimers.clear();
  });
  // Not awaited: a check reads the thread several times and must not hold up
  // other listeners. `onIdle` never throws.
  bb.events.on("thread.idle", ({ thread }) => {
    void compactor.onIdle(thread.id);
  });
  // A separate listener, so a failing count never touches auto-compact.
  bb.events.on("thread.idle", ({ thread }) => {
    void counter.onIdle(thread.id);
  });
  // Fresh limits shortly after a turn, from the thread's host only.
  const turnPoll = new TurnPoll({
    thread: (threadId) => threads.get({ threadId }),
    environment: (environmentId) => threads.environment({ environmentId }),
    pollHost: (hostId) => poller.pollHost(hostId),
    log: bb.log,
  });
  bb.onDispose(() => turnPoll.dispose());
  bb.events.on("thread.idle", ({ thread }) => {
    lastActivityAt = Date.now();
    void turnPoll.onIdle(thread.id);
  });

  bb.rpc.register(usageForecastContract, {
    snapshot: () => service.snapshot(),
    thread: ({ threadId }) => service.thread(threadId),
    refresh: () => service.refresh(),
    compact: ({ threadId }) => service.compact(threadId),
    setThreadOverride: ({ threadId, override }) => service.setThreadOverride(threadId, override),
    hideProvider: (input) =>
      hideProvider({ read: () => settingsHandle.get(), write: (values) => settingsHandle.experimental_set(values) }, input),
    setCardStyle: (input) => setCardStyle((values) => settingsHandle.experimental_set(values), input),
    setClientLanguage: async ({ lang }) => {
      const now = Date.now();
      if (takesClientLanguage(await storage.clientLanguage(), lang, now)) await storage.setClientLanguage({ lang, at: now });
      await relabel(await formLangOf(await settingsHandle.get()));
      return null;
    },
    tokens: ({ threadId, dayStart, monthStart }) => counter.view(threadId ?? null, dayStart, monthStart),
    tokenDays: ({ bounds }) => counter.days(bounds),
    tokenThreads: ({ from, limit, windows }) => counter.topThreads(from, limit, windows),
    tokenProjects: ({ from, windows }) => counter.topProjects(from, windows),
    tokenMarks: ({ marks }) => counter.marks(marks),
    codexReset: ({ hostId }) => service.codexReset(hostId),
  });

  bb.cli.register(createCli(service, Date.now, async () => (await settings()).hiddenProviders, { counter }));

  bb.log.info("usage-forecast loaded");
  // The first token collection runs once, in the background, then the count
  // of the threads that ended before it; each returns at once when storage
  // says it is done.
  void counter.backfill().then(() => counter.collectOld());
  // Samples written before 0.4.16 were never read; free their storage.
  void storage.dropSamples().catch(() => {});
  // The first load after an upgrade, or a change made while the plugin was
  // off: the form was defined in another language. Last, so the reload never
  // starts while this load is still registering.
  void relabel(await formLangOf(await settingsHandle.get()));
}
