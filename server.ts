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
import { hostContract } from "./src/shared/codex-resets";
import { ClaudePlans, PLAN_TIMEOUT_MS } from "./src/server/claude-plan";
import { createCli } from "./src/server/cli";
import { LimitNotifier } from "./src/server/limit-notifier";
import { AUTO_POLL_MINUTES, IDLE_POLL_MINUTES, Poller, pollMinutes, TICK_CRON } from "./src/server/poller";
import { ACCOUNT_POOL_PLUGIN_ID, PoolPoller } from "./src/server/pool";
import { ExtraSources } from "./src/server/extra-sources";
import { ACCOUNT_POOL, API_COST, AUTO_COMPACT, COMPOSER_LIMITS, FLOAT_WIDGET, HEADER_SHOW, LANGUAGE, LIMIT_PUSHES, PERCENT_MODE, POLL_EVERY, resolveLang } from "./src/shared/setting-enums";
import { createService, hideProvider, setCardStyle } from "./src/server/rpc";
import { moveSettings } from "./src/server/settings-move";
import { Storage } from "./src/server/storage";
import { TokenCounter } from "./src/server/token-counter";
import { parseSettings, type ThreadsSdk } from "./src/server/threads";
import { FORM } from "./src/app/i18n";
import { formRelabeler, takesClientLanguage } from "./src/server/form-language";
import { TurnPoll } from "./src/server/turn-poll";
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

/** A settings field that takes one value of a fixed list: its texts in the form and its values. */
function select<V extends string>(texts: { label: string; description: string; options: Record<V, string> }, setting: { values: readonly V[]; default: V }) {
  return {
    type: "select" as const,
    label: texts.label,
    description: texts.description,
    options: [...setting.values],
    experimental_optionLabels: texts.options,
    default: setting.default,
  };
}

export default async function plugin(bb: BbPluginApi) {
  const storage = new Storage(bb.storage.kv);
  // bb takes the form's labels only here; a new language reloads the plugin
  // (src/server/form-language.ts).
  const formLang = await storage.formLanguage();
  const f = FORM[formLang];
  const settingsHandle = bb.settings.define({
    language: select(f.language, LANGUAGE),
    percentMode: select(f.percentMode, PERCENT_MODE),
    headerShow: select(f.headerShow, HEADER_SHOW),
    showBand: { type: "boolean", label: f.showBand.label, description: f.showBand.description, default: true },
    composerLimits: select(f.composerLimits, COMPOSER_LIMITS),
    floatWidget: select(f.floatWidget, FLOAT_WIDGET),
    showHomeTokens: { type: "boolean", label: f.showHomeTokens.label, description: f.showHomeTokens.description, default: true },
    apiCost: select(f.apiCost, API_COST),
    subscriptionPrices: { type: "string", label: f.subscriptionPrices.label, description: f.subscriptionPrices.description, default: "" },
    limitPushes: select(f.limitPushes, LIMIT_PUSHES),
    limitNotifyPercent: {
      type: "number",
      label: f.limitNotifyPercent.label,
      description: f.limitNotifyPercent.description(LIMIT_NOTIFY_MIN_PERCENT, LIMIT_NOTIFY_MAX_PERCENT),
      default: LIMIT_NOTIFY_DEFAULT_PERCENT,
      experimental_schema: limitNotifySchema,
    },
    pollEvery: select({ ...f.pollEvery, description: f.pollEvery.description(AUTO_POLL_MINUTES, IDLE_POLL_MINUTES) }, POLL_EVERY),
    hiddenProviders: { type: "string", label: f.hiddenProviders.label, description: f.hiddenProviders.description, default: "" },
    accountPool: select(f.accountPool, ACCOUNT_POOL),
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
    autoCompact: select(f.autoCompact, AUTO_COMPACT),
    autoCompactThresholdPercent: {
      type: "number",
      label: f.autoCompactThresholdPercent.label,
      description: f.autoCompactThresholdPercent.description(THRESHOLD_MIN_PERCENT, THRESHOLD_MAX_PERCENT),
      default: THRESHOLD_DEFAULT_PERCENT,
      experimental_schema: thresholdSchema,
    },
    summaryClearEnabled: {
      type: "boolean",
      label: f.summaryClearEnabled.label,
      description: f.summaryClearEnabled.description,
      default: false,
    },
  });
  // First of all: everything below reads the settings.
  const formStale = await moveSettings({
    define: (old) => bb.settings.define(old),
    write: (values) => settingsHandle.experimental_set(values),
    storage,
    log: bb.log,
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
  }, formStale);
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

  // Codex reset credits and the Claude plan's multiplier come from the host entry (`host.ts`) on each host.
  const hostEntry = bb.hosts.experimental_client({ contract: hostContract });
  const resets = new CodexResets({
    host: {
      credits: (hostId) => hostEntry.call("codexResetCredits", {}, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS }),
      consume: (hostId, idempotencyKey) => hostEntry.call("codexResetConsume", { idempotencyKey }, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS }),
    },
    invalidate: invalidateLimits,
    log: bb.log,
  });

  // bb's last thread activity: a turn starting or ending. Idle long enough, polls slow down.
  let lastActivityAt = Date.now();
  const intervalMinutes = async () => pollMinutes((await settings()).pollEvery, lastActivityAt, Date.now());
  // Providers that other plugins publish over `provider-usage.v1` (Kimi, Gemini…), added to each host's answer.
  const extraSources = new ExtraSources({
    discover: (method) => bb.sdk.plugins.experimental_discoverRpc({ method }),
    rpc: (pluginId, method, input, outputSchema) => bb.sdk.plugins.callRpc({ pluginId, method, input, outputSchema }),
    primaryHostId: async () => (await bb.sdk.system.config()).primaryHostId,
    log: bb.log,
  });
  const claudePlans = new ClaudePlans({
    read: (hostId) => hostEntry.call("claudePlan", {}, { hostId, timeoutMs: PLAN_TIMEOUT_MS }),
    log: bb.log,
  });
  const poller = new Poller({
    usageLimits: async (args) => extraSources.merge(await claudePlans.complete(bb.sdk.system.usageLimits(args), args.hostId), args.hostId),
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
    poolerOff: async () => !(await bb.sdk.plugins.list()).plugins.some((p) => p.id === ACCOUNT_POOL_PLUGIN_ID && p.enabled),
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

  // API prices for the cost estimate: LiteLLM's table, downloaded at most daily unless `apiCost` is off.
  const prices = new Prices({ download: downloadText, storage, log: bb.log });
  const counter = new TokenCounter({
    threads,
    projects: { list: (args) => bb.sdk.projects.list(args) },
    storage,
    costs: { enabled: async () => (await settings()).apiCost !== "off", priceOf: (model) => prices.priceOf(model) },
    invalidate: () => bb.rpc.experimental_invalidate([TOKENS_TAG]),
    log: bb.log,
  });
  bb.onDispose(() => counter.dispose());

  const service = createService({ threads, storage, settings, poller, pool, compactor, invalidateThread, resets, invalidateLimits });

  bb.background.schedule(POLL_SCHEDULE, TICK_CRON, async () => {
    // The pool never throws; the hosts' tick may, to mark the schedule failed.
    await pool.tick();
    await poller.tick();
  });

  bb.events.on("thread.active", ({ thread }) => {
    lastActivityAt = Date.now();
    compactor.onActive(thread.id);
    counter.onActive(thread.id);
    bb.rpc.experimental_invalidate([threadTag(thread.id)]);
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
    bb.rpc.experimental_invalidate([threadTag(thread.id)]);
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
    setCardStyle: (input) => setCardStyle(storage, invalidateLimits, input),
    setClientLanguage: async ({ lang }) => {
      const now = Date.now();
      if (takesClientLanguage(await storage.clientLanguage(), lang, now)) await storage.setClientLanguage({ lang, at: now });
      await relabel(await formLangOf(await settingsHandle.get()));
      return null;
    },
    tokens: ({ threadId, dayStart, monthStart }) => counter.view(threadId ?? null, dayStart, monthStart),
    tokenDays: ({ bounds }) => counter.days(bounds),
    tokenThreads: (input) => counter.topThreads(input),
    tokenProjects: (input) => counter.topProjects(input),
    tokenProjectThreads: (input) => counter.projectThreads(input),
    tokenMarks: ({ marks }) => counter.marks(marks),
    codexReset: ({ hostId }) => service.codexReset(hostId),
  });

  bb.cli.register(createCli(service, Date.now, async () => (await settings()).hiddenProviders, { counter }));

  bb.log.info("usage-forecast loaded");
  // The first token collection runs once, in the background, then the count
  // of the threads that ended before it; each returns at once when storage
  // says it is done.
  void counter.backfill().then(() => counter.collectOld());
  // The first load after an upgrade, or a change made while the plugin was
  // off: the form was defined in another language or with the old settings. Last, so the reload never
  // starts while this load is still registering.
  void relabel(await formLangOf(await settingsHandle.get()));
}
