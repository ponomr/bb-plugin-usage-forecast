// RPC contract `usage-forecast.v1` and the shapes shared by server, app and CLI.
// Account identifiers (`accountEmail`, `accountKey`) never appear here: the
// server drops them before anything is stored or returned.

import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { PACE_STATES } from "./pace";
import { failureSchema, resetCreditsSummarySchema } from "./codex-resets";
import { CARD_STYLE, LANG } from "./setting-enums";

export const LIMITS_TAG = "limits";
export const threadTag = (threadId: string) => `thread:${threadId}`;
/** Invalidated after a token count grew a bucket. */
export const TOKENS_TAG = "tokens";

export const THRESHOLD_MIN_PERCENT = 50;
export const THRESHOLD_MAX_PERCENT = 95;
export const THRESHOLD_DEFAULT_PERCENT = 80;
/** Push when a limit window reaches this percent; 100 still pushes once at the limit. */
export const LIMIT_NOTIFY_MIN_PERCENT = 50;
export const LIMIT_NOTIFY_MAX_PERCENT = 100;
export const LIMIT_NOTIFY_DEFAULT_PERCENT = 90;
/**
 * The working context limit in tokens: the point the context bar and the
 * auto-compact threshold are measured against, capped by the model window.
 * Quality drops well before a large window is full, so the default follows
 * bb-plugin-context-meter: 150 000 tokens.
 */
export const CONTEXT_LIMIT_MIN_TOKENS = 10_000;
export const CONTEXT_LIMIT_MAX_TOKENS = 2_000_000;
export const CONTEXT_LIMIT_DEFAULT_TOKENS = 150_000;
/**
 * Providers with their own working-limit setting. `0` (the default) means
 * auto: the provider's own compaction point when bb reports it, else the
 * global `contextLimitTokens`.
 */
export const PROVIDER_LIMIT_SETTINGS = {
  "claude-code": "claudeCodeContextLimitTokens",
  codex: "codexContextLimitTokens",
} as const;
export const PROVIDER_LIMIT_AUTO = 0;
/** Auto-compact entries shown in the banner and in `status`. */
export const RECENT_COMPACTIONS = 5;

export const threadIdSchema = z.string().min(1).max(128);
export const thresholdSchema = z.number().int().min(THRESHOLD_MIN_PERCENT).max(THRESHOLD_MAX_PERCENT);
export const limitNotifySchema = z.number().int().min(LIMIT_NOTIFY_MIN_PERCENT).max(LIMIT_NOTIFY_MAX_PERCENT);
export const contextLimitSchema = z.number().int().min(CONTEXT_LIMIT_MIN_TOKENS).max(CONTEXT_LIMIT_MAX_TOKENS);
/** A per-provider limit: `0` for auto, else a working limit in tokens. */
export const providerLimitSchema = z.union([z.literal(PROVIDER_LIMIT_AUTO), contextLimitSchema]);

// --- Limits -----------------------------------------------------------------

const projectionSchema = z.object({
  projectedPercent: z.number(),
  runOutAt: z.number().nullable(),
});

export const windowForecastSchema = z.object({
  status: z.enum(["hit", "running"]),
  current: projectionSchema.nullable(),
  learned: projectionSchema.extend({ basedOnWindows: z.number().int() }).nullable(),
  /** Defaults keep a forecast from before these fields parsing. */
  main: z.enum(["current", "learned"]).nullable().default(null),
  early: z.boolean().default(false),
  warning: z.boolean(),
});

const costSchema = z.object({ usedUsdCents: z.number(), limitUsdCents: z.number() });

const limitWindowSchema = z.object({
  label: z.string(),
  usedPercent: z.number(),
  /** Epoch ms, or null when the host gives no reset time. */
  resetsAt: z.number().nullable(),
  /** The host's undocumented per-model tag, e.g. `fable`. */
  model: z.string().nullable(),
  cost: costSchema.nullable(),
  /** Null for a window whose duration is unknown: it then has no forecast. */
  durationMs: z.number().nullable(),
  forecast: windowForecastSchema.nullable(),
  /**
   * The pace state the server holds (see `src/shared/pace.ts`), or null with
   * no current pace. Absent in windows stored before 0.4.7.
   */
  pace: z.enum(PACE_STATES).nullable().default(null),
});
export type LimitWindow = z.infer<typeof limitWindowSchema>;

export const PROVIDER_STATUSES = ["ok", "not_installed", "unauthenticated", "expired", "error"] as const;
export type ProviderStatus = (typeof PROVIDER_STATUSES)[number];

const providerLimitsSchema = z.object({
  providerId: z.string(),
  /** Status of the latest poll. */
  status: z.enum(PROVIDER_STATUSES),
  /** Error text when `status` is `error`. */
  message: z.string().nullable(),
  planLabel: z.string().nullable(),
  /**
   * The plan's multiplier from the host's undocumented `plan` object when it
   * is a finite number above 1, kept like `planLabel` while later polls fail.
   * Null otherwise and in records stored before it existed.
   */
  planMultiplier: z.number().nullable().default(null),
  /** Epoch ms of the latest poll that reached this provider. */
  checkedAt: z.number(),
  /** Epoch ms of the latest `ok` answer; `windows` come from it. */
  measuredAt: z.number().nullable(),
  /**
   * Epoch ms when the numbers were taken at the provider. `measuredAt` can be
   * later: it is the time of the read when a source gives no time of its own.
   * Null when the source does not tell; absent in records from before the field.
   */
  observedAt: z.number().nullable().optional(),
  /** From the latest `ok` answer, kept while later polls fail. */
  windows: z.array(limitWindowSchema),
  /**
   * Ids of the other hosts signed in to the same account for this provider,
   * sorted; absent when none. Decided per poll; the account itself is never stored.
   */
  sharedWith: z.array(z.string()).optional(),
  /**
   * Codex only: the host's rate-limit reset credits, read through the host
   * entry. Absent when unknown, when Codex reports none and on other providers;
   * never stored.
   */
  resetCredits: resetCreditsSummarySchema.optional(),
});
export type ProviderLimits = z.infer<typeof providerLimitsSchema>;

/** One host's limits. */
const hostLimitsSchema = z.object({
  /** Null on an install where the plugin does not know the hosts yet: the record of the default host. */
  hostId: z.string().nullable(),
  name: z.string().nullable(),
  /** False when the host was not connected at the last poll; its values are stale. */
  connected: z.boolean(),
  /** The host whose data predates per-host polling (the default host). */
  primary: z.boolean(),
  /** Epoch ms of this host's latest poll. */
  polledAt: z.number().nullable(),
  /** Error of this host's latest poll as a whole. */
  pollError: z.string().nullable(),
  providers: z.array(providerLimitsSchema),
});
export type HostLimits = z.infer<typeof hostLimitsSchema>;

/** Where the pool tab stands: `first` also makes it the compact widgets' source. */
export const POOL_POSITIONS = ["first", "after"] as const;
export type PoolPosition = (typeof POOL_POSITIONS)[number];

/** One account of bb's Account Pooler; no e-mail, account key or resource id. */
const poolAccountSchema = providerLimitsSchema.extend({
  /** A short hash of the pool's resource id: stable, not reversible. */
  accountId: z.string(),
  /** 1-based number of the account among the pool's accounts of this provider, in pool order. */
  number: z.number().int(),
  /** How many pool accounts this provider has. */
  count: z.number().int(),
  /**
   * True when the pool gives this account to new chats (an open chat may run
   * on another); false when not; absent when the pool does not say.
   */
  picked: z.boolean().optional(),
});
export type PoolAccount = z.infer<typeof poolAccountSchema>;

/** The providers bb's Account Pooler can serve, by its own names. */
export const POOL_PROVIDERS = { claude: "claude-code", codex: "codex" } as const;

/**
 * Where a new chat of a provider starts: `host` on the machine's own sign-in;
 * a list of `accountId` on one of these pool accounts; `none` in the pool, which
 * has no account with quota; `unknown` in the pool, on an account whose limits
 * are not known here.
 */
const newChatRouteSchema = z.union([z.enum(["host", "none", "unknown"]), z.array(z.string()).min(1)]);
export type NewChatRoute = z.infer<typeof newChatRouteSchema>;
export const newChatsSchema = z.record(z.string(), newChatRouteSchema);

/** bb's Account Pooler as a limits source, when the `accountPool` setting is on. */
const poolSchema = z.object({
  position: z.enum(POOL_POSITIONS),
  /** Epoch ms of the latest pool poll, or null before the first one. */
  polledAt: z.number().nullable(),
  /** Why the latest pool poll failed as a whole (no pool plugin, no answer). */
  pollError: z.string().nullable(),
  /** In pool order. */
  accounts: z.array(poolAccountSchema),
  /** By provider id, whatever `position` is; absent when the pool did not say. */
  newChats: newChatsSchema.optional(),
});
export type PoolLimits = z.infer<typeof poolSchema>;

// --- Auto-compact log --------------------------------------------------------

const COMPACT_RESULTS = ["compacted", "failed", "unsupported", "cancelled"] as const;
/**
 * How the context was made smaller: `compact` is the provider's own
 * `/compact`; `summary` is the fallback for a provider that cannot compact:
 * the agent writes a summary, the plugin clears the context and sends the
 * summary back.
 */
const COMPACT_METHODS = ["compact", "summary"] as const;
export type CompactMethod = (typeof COMPACT_METHODS)[number];

const compactLogEntrySchema = z.object({
  threadId: z.string(),
  providerId: z.string().nullable(),
  at: z.number(),
  trigger: z.enum(["auto", "manual"]),
  /** Context fill before and after, in percent; null when unknown. */
  beforePercent: z.number().nullable(),
  afterPercent: z.number().nullable(),
  result: z.enum(COMPACT_RESULTS),
  message: z.string().nullable(),
  /** Absent in entries written before 0.4.5, which were all `compact`. */
  method: z.enum(COMPACT_METHODS).optional(),
});
export type CompactLogEntry = z.infer<typeof compactLogEntrySchema>;

export const snapshotSchema = z.object({
  /** Epoch ms of the newest host poll, or null before the first one. */
  polledAt: z.number().nullable(),
  /** The hosts' poll errors, each named by its host when there are several. */
  pollError: z.string().nullable(),
  /** The default host first. */
  hosts: z.array(hostLimitsSchema),
  /** Newest first, at most RECENT_COMPACTIONS. */
  recentCompactions: z.array(compactLogEntrySchema),
  /** bb's Account Pooler; absent or null while the `accountPool` setting is off. */
  pool: poolSchema.nullable().optional(),
  /** The limits card's style, set by the card's own switch; rows when absent. */
  cardStyle: z.enum(CARD_STYLE.values).optional(),
});
export type LimitsSnapshot = z.infer<typeof snapshotSchema>;

// --- Thread ------------------------------------------------------------------

export const overrideSchema = z.object({
  autoCompact: z.enum(["inherit", "off", "on"]),
  /** Used only with `on`; the server drops it otherwise. */
  thresholdPercent: thresholdSchema.optional(),
  /** This thread's working context limit in tokens; absent means the settings' limit. */
  limitTokens: contextLimitSchema.optional(),
});
export type ThreadOverride = z.infer<typeof overrideSchema>;

/** The stored shape: `thresholdPercent` only with `on`, `limitTokens` only when set. */
export function normalizeOverride(override: ThreadOverride): ThreadOverride {
  const out: ThreadOverride = { autoCompact: override.autoCompact };
  if (override.autoCompact === "on" && override.thresholdPercent !== undefined) out.thresholdPercent = override.thresholdPercent;
  if (override.limitTokens !== undefined) out.limitTokens = override.limitTokens;
  return out;
}

/** True when the override changes nothing and need not be stored. */
export function isInheritOverride(override: ThreadOverride): boolean {
  return override.autoCompact === "inherit" && override.limitTokens === undefined;
}

export const contextCategorySchema = z.object({
  id: z.string(),
  label: z.string(),
  tokens: z.number(),
  kind: z.enum(["used", "free", "reserved", "deferred"]),
});

/**
 * Where the working limit comes from, in order of precedence: `thread` (the
 * thread's override), `provider` (the per-provider setting), `reported` (the
 * provider's own compaction point as bb reports it), `settings` (the global
 * limit). `window` replaces any of them when the model window is smaller.
 */
const CONTEXT_LIMIT_SOURCES = ["settings", "thread", "window", "provider", "reported"] as const;
export type ContextLimitSource = (typeof CONTEXT_LIMIT_SOURCES)[number];

const threadContextSchema = z.object({
  usedTokens: z.number(),
  /** The model's context window. */
  windowTokens: z.number(),
  /** The working limit, capped by the window; see CONTEXT_LIMIT_SOURCES. */
  limitTokens: z.number(),
  /** Where `limitTokens` comes from; `window` when the window is smaller than the chosen limit. */
  limitSource: z.enum(CONTEXT_LIMIT_SOURCES),
  /** Used tokens as a percent of `limitTokens`; above 100 past the limit. */
  percent: z.number(),
  estimated: z.boolean(),
  /**
   * Where the provider compacts on its own, in tokens: from this thread's
   * snapshot, or the last value bb reported for the same provider and
   * window. Null when unknown (Codex reports none).
   */
  autoCompactAtTokens: z.number().nullable(),
  /** Empty when the provider gives no breakdown (Codex). */
  categories: z.array(contextCategorySchema),
});
export type ThreadContext = z.infer<typeof threadContextSchema>;

const threadStateSchema = z.object({
  threadId: z.string(),
  providerId: z.string().nullable(),
  /** The host the thread runs on, or null when it could not be resolved. */
  hostId: z.string().nullable(),
  /** True while the agent is answering. */
  active: z.boolean(),
  /** Estimated Claude prompt cache expiry (epoch ms), independent of auto compact. */
  cacheExpiresAt: z.number().optional(),
  /** Null when the host has no measurement yet. */
  context: threadContextSchema.nullable(),
  override: overrideSchema,
  /** Effective auto-compact for this thread: the override applied to the settings. */
  autoCompact: z.object({
    enabled: z.boolean(),
    /** From the settings or the override. */
    thresholdPercent: z.number(),
    /**
     * What auto-compact acts on, in percent of the working limit:
     * `thresholdPercent`, capped below the point where the provider compacts
     * on its own when that point is known.
     */
    effectiveThresholdPercent: z.number(),
    /** The same point in tokens, or null while the context is not measured. */
    effectiveThresholdTokens: z.number().nullable(),
    source: z.enum(["settings", "thread"]),
    /** Epoch ms of a compact planned before the prompt cache expires (`autoCompact: cache`); absent when none. */
    plannedAt: z.number().optional(),
  }),
  /** False once a compact of this provider failed as unsupported. */
  compactSupported: z.boolean(),
  /**
   * True when the provider cannot compact and the `summaryClearEnabled`
   * setting is on: Compact and auto-compact then summarise and clear.
   */
  summaryClear: z.boolean(),
  /** Epoch ms until which auto-compact skips this thread, or null. */
  cooldownUntil: z.number().nullable(),
});
export type ThreadState = z.infer<typeof threadStateSchema>;

const compactResultSchema = z.object({
  ok: z.boolean(),
  message: z.string().nullable(),
  entry: compactLogEntrySchema.nullable(),
});
export type CompactResult = z.infer<typeof compactResultSchema>;

// --- Hidden providers --------------------------------------------------------

/** The provider the band's Hide button adds to the `hiddenProviders` setting; one id, no separators. */
const hideProviderInputSchema = z
  .object({ providerId: z.string().trim().min(1).max(128).regex(/^[^\s,]+$/, "One provider id") })
  .strict();
export type HideProviderInput = z.infer<typeof hideProviderInputSchema>;

/** The parsed `hiddenProviders` setting after the write. */
const hiddenProvidersSchema = z.object({ hiddenProviders: z.array(z.string()) });

// --- Limits card style --------------------------------------------------------

/** The style the limits card's style switch saves, and the stored one after the write. */
const cardStyleSchema = z.object({ cardStyle: z.enum(CARD_STYLE.values) }).strict();
/** The browser language an open app reports for the `auto` language. */
const clientLanguageSchema = z.object({ lang: z.enum(LANG.values) }).strict();
export type CardStyleInput = z.infer<typeof cardStyleSchema>;
export type HiddenProviders = z.infer<typeof hiddenProvidersSchema>;

// --- Token totals ------------------------------------------------------------

/** Epoch ms of a local period start, computed by the caller's clock. */
const periodStartSchema = z.number().int().nonnegative();

const tokensInputSchema = z
  .object({ threadId: threadIdSchema.nullable().optional(), dayStart: periodStartSchema, monthStart: periodStartSchema })
  .strict();
export type TokensInput = z.infer<typeof tokensInputSchema>;

const tokenPairSchema = z.object({ work: z.number(), all: z.number() });

const threadCostSchema = z.object({
  /** The estimated USD cost at API prices. */
  usd: z.number(),
  /** Set when the thread used tokens before costs were counted: the cost is from this time on. */
  since: z.number().nullable(),
  /** Some of the thread's tokens were left out for good: `usd` is a part. */
  partial: z.literal(true).optional(),
  /** The part of `usd` that the last finished turn cost; only when that turn and the whole of `usd` are proven, and no newer turn began. */
  lastTurnUsd: z.number().optional(),
});
export type ThreadCost = z.infer<typeof threadCostSchema>;

const tokensSchema = z.object({
  /** The thread's own totals; null when the counter has not seen it. `cost` only with `apiCost` on and a priced turn. */
  thread: tokenPairSchema.extend({ cost: threadCostSchema.optional() }).nullable(),
  /** Providers with buckets this month, sorted by id. */
  providers: z.array(z.object({ providerId: z.string(), today: tokenPairSchema, month: tokenPairSchema })),
  backfillDone: z.boolean(),
});
export type Tokens = z.infer<typeof tokensSchema>;

/** At most 400 local day starts: a heatmap of 26 weeks plus the days around it. */
export const TOKEN_DAYS_MAX_BOUNDS = 400;

const tokenDaysInputSchema = z
  .object({
    /** Ascending epoch ms of local midnights; interval `i` is `[bounds[i], bounds[i + 1])`. */
    bounds: z.array(periodStartSchema).min(2).max(TOKEN_DAYS_MAX_BOUNDS),
  })
  .strict()
  .refine(({ bounds }) => bounds.every((b, i) => i === 0 || b > bounds[i - 1]!), { message: "bounds must ascend" });
export type TokenDaysInput = z.infer<typeof tokenDaysInputSchema>;

const tokenSumsSchema = z.object({ work: z.number(), all: z.number(), out: z.number() });

const tokenDaysSchema = z.object({
  /** Providers with any tokens, sorted by id. */
  providers: z.array(
    z.object({
      providerId: z.string(),
      /** `[work, all, out]` per interval of `bounds`. */
      days: z.array(z.tuple([z.number(), z.number(), z.number()])),
      /** Everything before `bounds[0]`. */
      before: tokenSumsSchema,
    }),
  ),
  /** Buckets from this time on hold output tokens in full; null before the counter decided. */
  outSince: z.number().nullable(),
  /** The start of the earliest bucket; null with none. */
  since: z.number().nullable(),
  backfillDone: z.boolean(),
  /** With `apiCost` on: per provider, the estimated USD cost in each interval of `bounds`. */
  costs: z.array(z.object({ providerId: z.string(), sums: z.array(z.number()), before: z.number() })).optional(),
  /** With `apiCost` on: costs are booked from this time on; null before the first. */
  costSince: z.number().nullable().optional(),
  /**
   * With `apiCost` on: the providers whose `costs` miss something, by interval
   * of `bounds` (-1 is before them): `[interval, tokens]` that wait for a
   * price, and intervals with growth left out for good.
   */
  costCoverage: z.array(z.object({ providerId: z.string(), pending: z.array(z.tuple([z.number().int(), z.number()])), missed: z.array(z.number().int()) })).optional(),
  /** With `apiCost` on: `costCoverage` tells everything missing from this time on, 0 for always; before it the costs may be too low without a mark. */
  costReliableFrom: z.number().nullable().optional(),
});
export type TokenDays = z.infer<typeof tokenDaysSchema>;

/** At most this many providers in `windows`: a bound on one request, far above the providers of an install. */
export const TOKEN_WINDOWS_MAX = 64;

/**
 * Per provider id, the start of its current limit window (epoch ms). With it,
 * a thread counts from its provider's start, by the hour, and threads of
 * other providers are left out; `from` is then ignored.
 */
const tokenWindowsSchema = z
  .record(z.string().min(1).max(128), periodStartSchema)
  .refine((w) => Object.keys(w).length <= TOKEN_WINDOWS_MAX, { message: `at most ${TOKEN_WINDOWS_MAX} providers` });

/** Providers to leave out before the answer is cut to its length. */
const hiddenProviderIdsSchema = z.array(z.string().min(1).max(128)).max(TOKEN_WINDOWS_MAX);

const tokenThreadsInputSchema = z
  .object({
    /** Epoch ms of the period's start (a local midnight); null for everything the counter saw. */
    from: periodStartSchema.nullable(),
    limit: z.number().int().min(1).max(20),
    windows: tokenWindowsSchema.optional(),
    hidden: hiddenProviderIdsSchema.optional(),
  })
  .strict();

const tokenThreadsSchema = z.object({
  /** Most tokens first. `title` is bb's title (or its fallback), null when the thread could not be read. */
  threads: z.array(
    z.object({
      threadId: z.string(),
      providerId: z.string(),
      title: z.string().nullable(),
      all: z.number(),
      updatedAt: z.number(),
      /** True when `all` holds the thread's growth from before `daysSince`: an estimate. */
      estimated: z.boolean(),
      /** For the runs of one automation shown as one row: how many; `threadId` is the newest run. Absent for one thread. */
      runs: z.number().int().optional(),
      /** With `apiCost` on: the estimated USD cost of `all`; absent when none of its growth was priced. */
      cost: z.number().optional(),
    }),
  ),
  /** Threads' per-day sums are complete from this time on; null before the counter decided. */
  daysSince: z.number().nullable(),
  /** With `windows`: threads' per-hour sums are complete from this time on. */
  hoursSince: z.number().nullable().optional(),
});
export type TokenThreads = z.infer<typeof tokenThreadsSchema>;

const tokenProjectsSchema = z.object({
  /**
   * Most tokens first. `projectId` is null for threads bb no longer lists;
   * `name` is null when bb did not list the project; `personal` marks bb's
   * personal project, which holds the threads outside any project.
   */
  projects: z.array(
    z.object({
      projectId: z.string().nullable(),
      name: z.string().nullable(),
      personal: z.boolean(),
      providers: z.array(z.object({ providerId: z.string(), all: z.number(), estimated: z.boolean(), threads: z.number() })),
      threads: z.number(),
    }),
  ),
  daysSince: z.number().nullable(),
  /** With `windows`: threads' per-hour sums are complete from this time on. */
  hoursSince: z.number().nullable().optional(),
});

export type TokenProjects = z.infer<typeof tokenProjectsSchema>;

/** The most threads of one project an answer carries. */
export const PROJECT_THREADS_MAX = 200;

const tokenProjectThreadsInputSchema = tokenThreadsInputSchema
  .extend({
    /** null for the threads bb no longer lists. */
    projectId: z.string().min(1).max(128).nullable(),
    limit: z.number().int().min(1).max(PROJECT_THREADS_MAX),
  })
  .strict();
export type TokenProjectThreadsInput = z.infer<typeof tokenProjectThreadsInputSchema>;

const tokenProjectThreadsSchema = z.object({
  /** Most tokens first, each automation run by itself. `listed` is false for a thread bb no longer lists: it has no page. */
  threads: z.array(
    z.object({
      threadId: z.string(),
      providerId: z.string(),
      title: z.string().nullable(),
      all: z.number(),
      estimated: z.boolean(),
      automated: z.boolean(),
      listed: z.boolean(),
    }),
  ),
  /** All of the project's threads in the period, before `limit`: how many, and their tokens. */
  count: z.number(),
  all: z.number(),
});
export type TokenProjectThreads = z.infer<typeof tokenProjectThreadsSchema>;

/** At most this many marks: the app sends one per provider's weekly window. */
export const TOKEN_MARKS_MAX = 64;

const tokenMarksInputSchema = z.object({ marks: z.array(periodStartSchema).min(1).max(TOKEN_MARKS_MAX) }).strict();

const tokenMarksSchema = z.object({
  /**
   * Per provider, from the hour that holds each mark up to now, in mark
   * order: the tokens (`all`), those without cache reads (`work`) and the
   * estimated USD cost, null with `apiCost` off or when not all of it is priced.
   */
  providers: z.array(z.object({ providerId: z.string(), sums: z.array(z.number()), work: z.array(z.number()), usd: z.array(z.number().nullable()) })),
  /** The start of the earliest bucket; null with none. A mark before it has no full sum. */
  since: z.number().nullable(),
  backfillDone: z.boolean(),
});
export type TokenMarks = z.infer<typeof tokenMarksSchema>;

// --- Contract ----------------------------------------------------------------

const threadInput = z.object({ threadId: threadIdSchema });

// --- Codex reset credits ----------------------------------------------------------

export const codexResetResultSchema = z.union([
  z.object({
    status: z.literal("ok"),
    /** Codex's outcome: `reset`, `nothingToReset`, `noCredit`, `alreadyRedeemed`, or a newer one. */
    outcome: z.string(),
    /** The credits left after the call, or null when the re-read failed. */
    available: z.number().int().nullable(),
  }),
  failureSchema,
]);
export type CodexResetResult = z.infer<typeof codexResetResultSchema>;

export const usageForecastContract = defineRpcContract({
  snapshot: {
    input: z.null(),
    output: snapshotSchema,
    tags: () => [LIMITS_TAG],
  },
  thread: {
    input: threadInput,
    output: threadStateSchema,
    tags: ({ threadId }) => [threadTag(threadId)],
  },
  refresh: {
    input: z.null(),
    output: snapshotSchema,
  },
  compact: {
    input: threadInput,
    output: compactResultSchema,
  },
  setThreadOverride: {
    input: z.object({ threadId: threadIdSchema, override: overrideSchema }),
    output: z.object({ override: overrideSchema }),
  },
  hideProvider: {
    input: hideProviderInputSchema,
    output: hiddenProvidersSchema,
  },
  /** Saves the limits card's style; the card's style switch calls it. */
  setCardStyle: {
    input: cardStyleSchema,
    output: cardStyleSchema,
  },
  /**
   * The app's browser language, reported while the `language` setting is
   * `auto`; the server's texts (pushes, the settings form) follow it.
   */
  setClientLanguage: {
    input: clientLanguageSchema,
    output: z.null(),
  },
  tokens: {
    input: tokensInputSchema,
    output: tokensSchema,
    tags: () => [TOKENS_TAG],
  },
  /** Token sums per local day for the Tokens tab and the home page widget. */
  tokenDays: {
    input: tokenDaysInputSchema,
    output: tokenDaysSchema,
    tags: () => [TOKENS_TAG],
  },
  /** The threads with the most tokens over a period, for the home page widget. */
  tokenThreads: {
    input: tokenThreadsInputSchema,
    output: tokenThreadsSchema,
    tags: () => [TOKENS_TAG],
  },
  /** The period's tokens by project, for the home widget's top list. */
  tokenProjects: {
    input: tokenThreadsInputSchema.omit({ limit: true }),
    output: tokenProjectsSchema,
    tags: () => [TOKENS_TAG],
  },
  /** The threads behind one row of `tokenProjects`, for the same period, windows and hidden providers. */
  tokenProjectThreads: {
    input: tokenProjectThreadsInputSchema,
    output: tokenProjectThreadsSchema,
    tags: () => [TOKENS_TAG],
  },
  /** Tokens since given times, hour-exact: the home widget's tokens per percent of a weekly window. */
  tokenMarks: {
    input: tokenMarksInputSchema,
    output: tokenMarksSchema,
    tags: () => [TOKENS_TAG],
  },
  /** Redeems one Codex reset credit on the host. Spends the credit: call it only on the user's explicit request. */
  codexReset: {
    input: z.object({ hostId: z.string().min(1).max(128) }),
    output: codexResetResultSchema,
  },
});
