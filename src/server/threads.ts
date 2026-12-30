// Thread state for the `thread` RPC, the CLI and auto-compact: context fill
// from `threads.context`, the busy state from `threads.get`, the per-thread
// override from plugin metadata, and the effective auto-compact policy.
// Host answers are parsed here, at the boundary.

import { ACCOUNT_POOL, API_COST, AUTO_COMPACT, LANGUAGE, LIMIT_PUSHES, PERCENT_MODE, POLL_EVERY, resolveLang, type AccountPool, type ApiCost, type AutoCompact, type Lang, type LimitPushes, type PercentMode, type PollEvery } from "../shared/setting-enums";
import { readCacheLife } from "../shared/compact-timing";
import { z } from "zod";
import {
  CONTEXT_LIMIT_DEFAULT_TOKENS,
  CONTEXT_LIMIT_MAX_TOKENS,
  CONTEXT_LIMIT_MIN_TOKENS,
  contextCategorySchema,
  LIMIT_NOTIFY_DEFAULT_PERCENT,
  LIMIT_NOTIFY_MAX_PERCENT,
  LIMIT_NOTIFY_MIN_PERCENT,
  normalizeOverride,
  overrideSchema,
  PROVIDER_LIMIT_AUTO,
  PROVIDER_LIMIT_SETTINGS,
  THRESHOLD_DEFAULT_PERCENT,
  THRESHOLD_MAX_PERCENT,
  THRESHOLD_MIN_PERCENT,
  type ContextLimitSource,
  type ThreadContext,
  type ThreadOverride,
  type ThreadState,
} from "../shared/contract";
import { parseHiddenProviders } from "../shared/hidden-providers";
import type { TURN_LOG_TYPES } from "../shared/turn-proof";
import type { Storage } from "./storage";

type LimitProvider = keyof typeof PROVIDER_LIMIT_SETTINGS;

export interface PluginSettings {
  /** Off, or compact at once on idle, or shortly before the prompt cache expires. */
  autoCompact: AutoCompact;
  /** For a provider that cannot compact: summarise, clear the context and send the summary back. */
  summaryClearEnabled: boolean;
  autoCompactThresholdPercent: number;
  pollEvery: PollEvery;
  /** Unless off, costs are estimated at API prices from LiteLLM's table, downloaded at most daily. */
  apiCost: ApiCost;
  /** The global working context limit in tokens; the thread's window caps it. */
  contextLimitTokens: number;
  /** Per-provider working limit in tokens; PROVIDER_LIMIT_AUTO (0) is auto. */
  providerLimitTokens: Record<LimitProvider, number>;
  /** Push through the push-notifications plugin when a limit window nears its end. */
  limitPushes: LimitPushes;
  limitNotifyPercent: number;
  /** The texts' language: the setting, with `auto` resolved by the client's language. */
  language: Lang;
  /** What limit percents in push texts show. */
  percentMode: PercentMode;
  /** Provider ids left out of the band, the sign, limit pushes and `headroom`. */
  hiddenProviders: string[];
  /** Whether and where the widgets show bb's Account Pooler. */
  accountPool: AccountPool;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** A per-provider limit: zero, negative or not a number is auto; otherwise clamped to the range. */
function parseProviderLimit(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.round(value) <= 0) return PROVIDER_LIMIT_AUTO;
  return clampInt(value, CONTEXT_LIMIT_MIN_TOKENS, CONTEXT_LIMIT_MAX_TOKENS, PROVIDER_LIMIT_AUTO);
}

const LIMIT_PROVIDERS = Object.keys(PROVIDER_LIMIT_SETTINGS) as LimitProvider[];

function isLimitProvider(providerId: string | null): providerId is LimitProvider {
  return providerId !== null && Object.hasOwn(PROVIDER_LIMIT_SETTINGS, providerId);
}

/**
 * Settings values are untrusted: out-of-range numbers are clamped, wrong types
 * fall back. `client` is the browser language an app reported last; it
 * decides the `auto` language.
 */
export function parseSettings(raw: Record<string, unknown> | null | undefined, client: Lang | null = null): PluginSettings {
  return {
    autoCompact: AUTO_COMPACT.parse(raw?.autoCompact),
    summaryClearEnabled: raw?.summaryClearEnabled === true,
    autoCompactThresholdPercent: clampInt(
      raw?.autoCompactThresholdPercent,
      THRESHOLD_MIN_PERCENT,
      THRESHOLD_MAX_PERCENT,
      THRESHOLD_DEFAULT_PERCENT,
    ),
    pollEvery: POLL_EVERY.parse(raw?.pollEvery),
    apiCost: API_COST.parse(raw?.apiCost),
    contextLimitTokens: clampInt(
      raw?.contextLimitTokens,
      CONTEXT_LIMIT_MIN_TOKENS,
      CONTEXT_LIMIT_MAX_TOKENS,
      CONTEXT_LIMIT_DEFAULT_TOKENS,
    ),
    providerLimitTokens: Object.fromEntries(
      LIMIT_PROVIDERS.map((id) => [id, parseProviderLimit(raw?.[PROVIDER_LIMIT_SETTINGS[id]])]),
    ) as Record<LimitProvider, number>,
    limitPushes: LIMIT_PUSHES.parse(raw?.limitPushes),
    limitNotifyPercent: clampInt(
      raw?.limitNotifyPercent,
      LIMIT_NOTIFY_MIN_PERCENT,
      LIMIT_NOTIFY_MAX_PERCENT,
      LIMIT_NOTIFY_DEFAULT_PERCENT,
    ),
    language: resolveLang(LANGUAGE.parse(raw?.language), client),
    percentMode: PERCENT_MODE.parse(raw?.percentMode),
    hiddenProviders: parseHiddenProviders(raw?.hiddenProviders),
    accountPool: ACCOUNT_POOL.parse(raw?.accountPool),
  };
}

/** The chosen working limit before the window caps it. */
interface ContextLimit {
  tokens: number;
  source: Exclude<ContextLimitSource, "window">;
}

/**
 * The working limit, in order of precedence: the thread's override, the
 * per-provider setting, the provider's own compaction point (`compactAtTokens`,
 * when known), then the global setting. The window caps it later.
 */
export function contextLimitOf(
  override: ThreadOverride,
  settings: PluginSettings,
  providerId: string | null,
  compactAtTokens: number | null,
): ContextLimit {
  if (override.limitTokens !== undefined) return { tokens: override.limitTokens, source: "thread" };
  const own = isLimitProvider(providerId) ? settings.providerLimitTokens[providerId] : PROVIDER_LIMIT_AUTO;
  if (own > 0) return { tokens: own, source: "provider" };
  if (compactAtTokens !== null && compactAtTokens > 0) return { tokens: compactAtTokens, source: "reported" };
  return { tokens: settings.contextLimitTokens, source: "settings" };
}

export const INHERIT: ThreadOverride = { autoCompact: "inherit" };

/** The stored override, or `inherit` when there is none or it is malformed. */
export function parseOverride(metadata: unknown): ThreadOverride {
  const value = (metadata as { override?: unknown } | null)?.override;
  const parsed = overrideSchema.safeParse(value);
  if (!parsed.success) return INHERIT;
  return normalizeOverride(parsed.data);
}

export function effectivePolicy(
  override: ThreadOverride,
  settings: PluginSettings,
): Omit<ThreadState["autoCompact"], "effectiveThresholdPercent" | "effectiveThresholdTokens"> {
  if (override.autoCompact === "inherit") {
    return {
      enabled: settings.autoCompact !== "off",
      thresholdPercent: settings.autoCompactThresholdPercent,
      source: "settings",
    };
  }
  return {
    enabled: override.autoCompact === "on",
    thresholdPercent: override.thresholdPercent ?? settings.autoCompactThresholdPercent,
    source: "thread",
  };
}

const usageInput = z.object({
  usedTokens: z.number(),
  modelContextWindow: z.number().nullish(),
  estimated: z.boolean().optional(),
  snapshot: z
    .object({
      contextWindowTokens: z.number(),
      autoCompactAtTokens: z.number().nullish(),
      usedTokens: z.number().optional(),
      categories: z.array(z.unknown()).optional(),
    })
    .nullish(),
});

/** A `threads.context` answer before a limit is applied. */
export interface Usage {
  usedTokens: number;
  windowTokens: number;
  estimated: boolean;
  /** Where the provider compacts on its own, from this answer's snapshot. */
  autoCompactAtTokens: number | null;
  categories: ThreadContext["categories"];
}

/**
 * The usage in a `threads.context` answer, or null when the host has no
 * measurement. Claude Code gives a snapshot (after a turn ends) with the
 * window, its own compaction point and a breakdown; Codex gives only
 * `usedTokens` and `modelContextWindow`.
 */
export function readUsage(answer: unknown): Usage | null {
  const parsed = usageInput.safeParse((answer as { usage?: unknown } | null)?.usage);
  if (!parsed.success) return null;
  const usage = parsed.data;
  const snapshot = usage.snapshot ?? null;
  const windowTokens = snapshot?.contextWindowTokens ?? usage.modelContextWindow ?? 0;
  if (!(windowTokens > 0)) return null;
  const categories = (snapshot?.categories ?? []).flatMap((c) => {
    const one = contextCategorySchema.safeParse(c);
    return one.success ? [one.data] : [];
  });
  const compactAt = snapshot?.autoCompactAtTokens ?? null;
  return {
    usedTokens: snapshot?.usedTokens ?? usage.usedTokens,
    windowTokens,
    estimated: usage.estimated ?? false,
    autoCompactAtTokens: compactAt !== null && compactAt > 0 ? compactAt : null,
    categories,
  };
}

/**
 * The context fill against a working limit, which the window caps.
 * `autoCompactAtTokens` is the provider's own compaction point when known.
 */
export function measure(usage: Usage, limit: ContextLimit, autoCompactAtTokens: number | null = usage.autoCompactAtTokens): ThreadContext {
  const limitTokens = Math.min(limit.tokens, usage.windowTokens);
  return {
    usedTokens: usage.usedTokens,
    windowTokens: usage.windowTokens,
    limitTokens,
    limitSource: limitTokens < limit.tokens ? "window" : limit.source,
    percent: (usage.usedTokens / limitTokens) * 100,
    estimated: usage.estimated,
    autoCompactAtTokens,
    categories: usage.categories,
  };
}

/**
 * Context fill from a `threads.context` answer with the thread's limit. A
 * compaction point in the answer is remembered per provider and window; an
 * answer without one (an answering Claude Code thread, or one whose snapshot
 * is gone) uses the remembered point, so the limit does not jump between
 * turns. Null when the host has no measurement.
 */
export async function measureThread(
  storage: Storage,
  answer: unknown,
  providerId: string | null,
  override: ThreadOverride,
  settings: PluginSettings,
  now: number,
): Promise<ThreadContext | null> {
  const usage = readUsage(answer);
  if (usage === null) return null;
  let compactAt = usage.autoCompactAtTokens;
  if (providerId !== null) {
    if (compactAt !== null) {
      try {
        await storage.rememberCompactPoint(providerId, usage.windowTokens, compactAt, now);
      } catch {
        // Remembering only steadies later reads; this reading stands.
      }
    } else {
      compactAt = await storage.compactPoint(providerId, usage.windowTokens);
    }
  }
  return measure(usage, contextLimitOf(override, settings, providerId, compactAt), compactAt);
}

// A provider compacts on its own at `autoCompactAtTokens` when it reports one
// (Claude Code: its window minus a 33 000-token buffer, 167 000 of a 200 000
// window, 300 000 of a 333 000 one; Codex reports none). A
// threshold at or above that never fires, so the effective threshold is
// capped PROVIDER_MARGIN_PERCENT of the window below it: the plugin then
// compacts between turns, before the provider does it in the middle of one.
// When the limit is that point itself, the cap sits above the highest
// threshold (95 %) and never applies; it matters for a thread or
// per-provider limit above the provider's point.
const PROVIDER_MARGIN_PERCENT = 2;

/** Where the provider compacts on its own, as a percent of its window. */
export function providerCompactsAtPercent(context: ThreadContext | null): number | null {
  if (!context?.autoCompactAtTokens || context.windowTokens <= 0) return null;
  return (context.autoCompactAtTokens / context.windowTokens) * 100;
}

/** The threshold the plugin acts on, as a percent of the working limit. */
export function effectiveThreshold(thresholdPercent: number, context: ThreadContext | null): number {
  if (!context?.autoCompactAtTokens || context.limitTokens <= 0) return thresholdPercent;
  const capTokens = context.autoCompactAtTokens - (PROVIDER_MARGIN_PERCENT / 100) * context.windowTokens;
  const capPercent = (capTokens / context.limitTokens) * 100;
  if (thresholdPercent < capPercent) return thresholdPercent;
  return Math.max(THRESHOLD_MIN_PERCENT, Math.floor(capPercent));
}

/** The same threshold in tokens, or null without a measurement. */
export function effectiveThresholdTokens(thresholdPercent: number, context: ThreadContext | null): number | null {
  if (context === null) return null;
  return Math.round((effectiveThreshold(thresholdPercent, context) / 100) * context.limitTokens);
}

const IDLE_STATUSES = new Set(["idle", "error"]);

interface ThreadInfo {
  providerId: string | null;
  /** True while the agent is answering or the thread is starting or stopping. */
  active: boolean;
  /** True when the last turn failed (status `error`). */
  failed: boolean;
}

export function readThreadInfo(answer: unknown): ThreadInfo {
  const thread = (answer ?? {}) as { providerId?: unknown; status?: unknown };
  return {
    providerId: typeof thread.providerId === "string" ? thread.providerId : null,
    active: typeof thread.status === "string" ? !IDLE_STATUSES.has(thread.status) : false,
    failed: thread.status === "error",
  };
}

export interface ThreadsSdk {
  get(args: { threadId: string }): Promise<unknown>;
  context(args: { threadId: string }): Promise<unknown>;
  getPluginMetadata(args: { threadId: string }): Promise<unknown>;
  updatePluginMetadata(args: { threadId: string; set?: Record<string, unknown>; remove?: string[] }): Promise<unknown>;
  compact(args: { threadId: string }): Promise<unknown>;
  /** Starts a turn (`start`) or queues behind a running one (`queue-if-active`). */
  send(args: {
    threadId: string;
    input: Array<{ type: "text"; text: string }>;
    mode: "start" | "queue-if-active";
  }): Promise<unknown>;
  /** The thread's last agent answer, as `{ output }`. */
  output(args: { threadId: string }): Promise<unknown>;
  /** Drops the model context of an idle thread; its history stays visible. */
  clearContext(args: { threadId: string }): Promise<unknown>;
  /** `environments.get`: the environment a thread runs in, with its `hostId`. */
  environment(args: { environmentId: string }): Promise<unknown>;
  /** `threads.list`: `includeHidden` lists active, archived and hidden threads. */
  list(args: { includeHidden?: boolean; limit?: number; offset?: number }): Promise<unknown>;
  /** `threads.events.list`: `limit` is a string, at most "100"; the next page starts after a seq. */
  events(args: {
    threadId: string;
    types: ["thread/tokenUsage/updated"] | ["client/turn/requested"] | typeof TURN_LOG_TYPES | typeof CACHE_EVENTS;
    order: "asc" | "desc";
    limit: string;
    afterSeq?: string;
  }): Promise<unknown>;
}

export interface ThreadReaderDeps {
  threads: ThreadsSdk;
  storage: Storage;
  settings: () => Promise<PluginSettings>;
  now?: () => number;
}

/** The id of the environment in a `threads.get` answer; null when it has none. */
export function environmentIdOf(info: unknown): string | null {
  const id = (info as { environmentId?: unknown } | null)?.environmentId;
  return typeof id === "string" && id !== "" ? id : null;
}

/** The host of an environment, from `environments.get`; null when it names none. Throws when the call fails. */
export async function environmentHostId(threads: Pick<ThreadsSdk, "environment">, environmentId: string): Promise<string | null> {
  const hostId = ((await threads.environment({ environmentId })) as { hostId?: unknown } | null)?.hostId;
  return typeof hostId === "string" && hostId !== "" ? hostId : null;
}

/** The host a thread runs on. Null when it is not known or the call fails, so a failure never fails the thread state. */
export async function threadHostId(threads: ThreadsSdk, info: unknown): Promise<string | null> {
  const environmentId = environmentIdOf(info);
  if (environmentId === null) return null;
  return environmentHostId(threads, environmentId).catch(() => null);
}

// A newer turn or context reset invalidates the previous usage even after reload.
// Never search backwards for a row with a TTL.
const CACHE_EVENTS = ["thread/tokenUsage/updated", "turn/started", "thread/context/cleared", "thread/compacted"] as const;

async function cacheExpiry(threads: ThreadsSdk, threadId: string, now: number) {
  try {
    const page = await threads.events({ threadId, types: CACHE_EVENTS, order: "desc", limit: "1" });
    const row = Array.isArray(page) ? page[0] : null;
    if (row?.type !== "thread/tokenUsage/updated") return undefined;
    const life = readCacheLife(row);
    if (!life || life.at > now || life.at <= 0 || !Number.isSafeInteger(life.ttlMs)) return undefined;
    const end = life.at + life.ttlMs;
    return Number.isSafeInteger(end) && end > now ? end : undefined;
  } catch {
    return undefined;
  }
}

export async function readThreadState(deps: ThreadReaderDeps, threadId: string): Promise<ThreadState> {
  const now = (deps.now ?? Date.now)();
  const [info, context, metadata, settings, unsupported, cooldown] = await Promise.all([
    deps.threads.get({ threadId }),
    deps.threads.context({ threadId }),
    deps.threads.getPluginMetadata({ threadId }),
    deps.settings(),
    deps.storage.unsupportedProviders(now),
    deps.storage.cooldownUntil(threadId),
  ]);
  const { providerId, active } = readThreadInfo(info);
  const override = parseOverride(metadata);
  const [ctx, hostId, cacheExpiresAt] = await Promise.all([
    measureThread(deps.storage, context, providerId, override, settings, now),
    threadHostId(deps.threads, info),
    providerId === "claude-code" && (info as { status?: unknown } | null)?.status === "idle" ? cacheExpiry(deps.threads, threadId, now) : undefined,
  ]);
  const policy = effectivePolicy(override, settings);
  const compactSupported = providerId === null || !unsupported.includes(providerId);
  return {
    threadId,
    providerId,
    hostId,
    active,
    ...(cacheExpiresAt === undefined ? {} : { cacheExpiresAt }),
    context: ctx,
    override,
    autoCompact: {
      ...policy,
      effectiveThresholdPercent: effectiveThreshold(policy.thresholdPercent, ctx),
      effectiveThresholdTokens: effectiveThresholdTokens(policy.thresholdPercent, ctx),
    },
    compactSupported,
    summaryClear: !compactSupported && settings.summaryClearEnabled,
    cooldownUntil: cooldown !== null && cooldown > now ? cooldown : null,
  };
}
