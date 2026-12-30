// KV keys and bounded buffers. Every buffer is trimmed before it is written,
// so no value comes near the host's 256 KB limit.

import type { PluginKvStorage } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { ClosedWindow } from "../shared/forecast";
import type { HeldPace } from "../shared/pace";
import { newChatsSchema, type CompactLogEntry, type NewChatRoute, type ProviderLimits } from "../shared/contract";
import { CARD_STYLE, LANG, type CardStyle, type Lang } from "../shared/setting-enums";
import { emptyCostState, type CostState, type Price } from "../shared/costs";
import { byteLength, emptyTokenState, type HourEntry, type ThreadEntry, TOKEN_VALUE_BYTES, type TokenState, threadsValue } from "../shared/tokens";

export const MAX_CLOSED_WINDOWS = 30;
const MAX_LOG_ENTRIES = 100;
/** An unsupported mark expires so a provider that gains compact, or a misread error, recovers on its own. */
export const UNSUPPORTED_TTL_MS = 24 * 60 * 60_000;
/** Remembered compaction points (one per provider and window size). */
const MAX_COMPACT_POINTS = 20;

/** Hosts kept in the host index; the ones polled longest ago are dropped first. */
export const MAX_HOSTS = 20;

const enc = encodeURIComponent;

/**
 * Limits keys. The legacy keys (no host id) belong to the host that owned
 * them before 0.4.6; every other host has its id in the key. Encoding removes
 * ":", so a scoped key never equals a legacy one.
 */
export const keys = {
  latest: "limits:latest",
  windows: (windowKey: string) => `limits:windows:${windowKey}`,
  hostLatest: (hostId: string) => `limits:latest:${enc(hostId)}`,
  hostWindows: (hostId: string, windowKey: string) => `limits:windows:${enc(hostId)}:${windowKey}`,
  hostIndex: "limits:hosts",
  /** bb's Account Pooler: its accounts in pool order; each account's limits are on `poolScope(accountId)`. */
  poolIndex: "limits:pool",
  log: "autocompact:log",
  cooldown: (threadId: string) => `autocompact:cooldown:${threadId}`,
  unsupported: "autocompact:unsupported",
  compactPoints: "context:compact-points",
  notified: "notify:sent",
  tokenHours: "tokens:hours",
  tokenThreads: "tokens:threads",
  tokenDays: "tokens:days",
  tokenCosts: "tokens:costs",
  prices: "prices:litellm",
  formLanguage: "settings:form-language",
  clientLanguage: "settings:client-language",
  cardStyle: "settings:card-style",
  /** Set once the settings of before 0.4.88 were moved (`settings-move.ts`). */
  settingsMoved: "settings:moved",
} as const;

/** A browser language an app reported and when it was stored. */
export interface ClientLanguage {
  lang: Lang;
  at: number;
}

/** The last compaction point bb reported for one provider and window size. */
interface CompactPoint {
  tokens: number;
  /** Epoch ms of the last read that reported it. */
  seenAt: number;
}

/** Remembered limit notifications (one per host, provider and window label). */
const MAX_NOTIFIED = 200;

/** The last push sent for one limit window: its period and how far it went. */
export interface Notified {
  resetsAt: number | null;
  /** `pace`: the window was going to run out before its reset. */
  level: "pace" | "threshold" | "reached";
  at: number;
}

const compactPointKey = (providerId: string, windowTokens: number) => `${providerId}|${windowTokens}`;

/** A window of the latest answer plus what the poller needs to close it later. */
export interface StoredWindow {
  /** Highest `usedPercent` seen in this window so far. */
  peakUsedPercent: number;
  /** Epoch ms of the first poll that saw this window. */
  firstSeenAt: number;
  /** The pace state and its hold; absent with no current pace or before 0.4.7. */
  pace?: HeldPace;
}

export interface StoredProvider extends ProviderLimits {
  /** Keyed by window label. */
  open: Record<string, StoredWindow>;
}

export interface StoredLatest {
  polledAt: number | null;
  pollError: string | null;
  providers: StoredProvider[];
}

export const EMPTY_LATEST: StoredLatest = { polledAt: null, pollError: null, providers: [] };

/**
 * Which keys a host's limits live on: null means the legacy keys. The legacy
 * owner and a host id that is not known (no marker yet) map to null.
 */
export type HostScope = string | null;

export function scopeOf(hostId: string | null, legacyOwner: string | null): HostScope {
  if (hostId === null || legacyOwner === null || hostId === legacyOwner) return null;
  return hostId;
}

/** One known host. Names and state only; no account fields. */
export interface HostEntry {
  hostId: string;
  name: string;
  connected: boolean;
  polledAt: number | null;
  pollError: string | null;
}

/** Pool accounts kept; the pool's later accounts are dropped. */
export const MAX_POOL_ACCOUNTS = 20;

/**
 * The scope a pool account's limits live on, like a host's. Host ids never
 * contain "~" (they look like `host_bw9xvk997t`), so a pool scope never equals one.
 */
export const poolScope = (accountId: string): string => `pool~${accountId}`;

/** The pool's own last readings of an account's windows (`status.get`); numbers only. */
export interface ObservedWindows {
  /** Epoch ms of the oldest reading. */
  at: number;
  windows: { label: string; model: string | null; usedPercent: number; resetsAt: number | null; durationMs: number }[];
}

/** One pool account: a hash of the pool's resource id and its provider. No account field. */
export interface PoolEntry {
  accountId: string;
  providerId: string;
  /** Whether the pool gave it to new chats at the last poll; absent when unknown. */
  picked?: boolean;
  /** The pool's last readings, for an account without windows of its own. */
  observed?: ObservedWindows;
}

export interface PoolIndex {
  polledAt: number | null;
  pollError: string | null;
  /** In pool order. */
  accounts: PoolEntry[];
  /** Where new chats started at the last poll; absent when the pool did not say. */
  newChats?: Record<string, NewChatRoute>;
}

export interface HostIndex {
  /** The host that owns the legacy keys; written once and never changed. */
  legacyOwner: string;
  hosts: HostEntry[];
}

// --- Stored shapes -----------------------------------------------------------
//
// What an older or a broken version stored is read leniently: an entry in
// another shape is dropped, a field in another shape gets its default, and a
// field no version knows is left out. Every fallback is a new object, because
// callers change what they read.

const num = z.number();
const count = z.number().nonnegative();
const nonEmpty = (list: readonly unknown[]) => list.length > 0;
/** A field that is left undefined when it is missing or in another shape. */
const maybe = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

/** The entries of a list that fit `item`; anything but a list does not parse. */
const listOf = <T>(item: z.ZodType<T>) =>
  z.array(z.unknown()).transform((list) =>
    list.flatMap((v) => {
      const entry = item.safeParse(v);
      return entry.success ? [entry.data] : [];
    }),
  );

/** The entries of a record that fit `item`; anything but a record does not parse. */
const mapOf = <T>(item: z.ZodType<T>) =>
  z.record(z.string(), z.unknown()).transform((map) => {
    const out: Record<string, T> = {};
    for (const [key, v] of Object.entries(map)) {
      const entry = item.safeParse(v);
      if (entry.success) out[key] = entry.data;
    }
    return out;
  });

/** `schema`'s reading of a stored value, or `fallback` for another shape. */
function read<T, F>(schema: z.ZodType<T>, value: unknown, fallback: F): T | F {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

const clientLanguageSchema = z.object({ lang: z.enum(["en", "ru"]), at: num.catch(0) });

const hostIndexSchema = z.object({
  legacyOwner: z.string(),
  hosts: listOf(
    z.object({
      hostId: z.string(),
      name: z.string(),
      connected: z.boolean(),
      polledAt: num.nullable(),
      pollError: z.string().nullable(),
    }),
  ),
});

const observedSchema = z.object({
  at: num,
  windows: listOf(
    z.object({ label: z.string(), model: z.string().nullable(), usedPercent: num, resetsAt: num.nullable(), durationMs: num }),
  ).refine(nonEmpty),
});

const poolIndexSchema = z.object({
  polledAt: num.nullable().catch(null),
  pollError: z.string().nullable().catch(null),
  newChats: maybe(newChatsSchema),
  accounts: listOf(z.object({ accountId: z.string(), providerId: z.string(), picked: maybe(z.boolean()), observed: maybe(observedSchema) })),
});

const compactPointsSchema = mapOf(z.object({ tokens: num, seenAt: num }));
const notifiedSchema = mapOf(z.object({ resetsAt: num.nullable(), level: z.enum(["pace", "threshold", "reached"]), at: num }));

/** A bucket `[start, work, all, out]`; a 3-tuple from before 0.4.36 reads with `out` 0. */
const bucketSchema = z.union([
  z.tuple([num, num, num, num]),
  z.tuple([num, num, num]).transform(([start, work, all]): HourEntry => [start, work, all, 0]),
]);
const bucketsSchema = mapOf(listOf(bucketSchema).refine(nonEmpty).transform((list) => list.sort((a, b) => a[0] - b[0])));

const pairsSchema = listOf(z.tuple([num, num]));
const threadEntrySchema = z
  .object({
    providerId: z.string(),
    work: num,
    all: num,
    out: num.nullable().catch(null),
    sumWork: maybe(num),
    sumAll: maybe(num),
    updatedAt: num,
    seq: num,
    days: pairsSchema.catch(() => []),
    firstDay: maybe(num),
    lastBefore: maybe(num),
    hours: maybe(pairsSchema.refine(nonEmpty)),
  })
  .transform((e): ThreadEntry => ({ ...e, sumWork: e.sumWork ?? e.work, sumAll: e.sumAll ?? e.all }));

/** `tokens:threads`: the thread table and what the counter keeps with it. */
const tokenThreadsSchema = z.object({
  threads: mapOf(threadEntrySchema).catch(() => ({})),
  backfill: z
    .object({ done: z.boolean().catch(false), threadsRead: num.catch(0), threadsFailed: num.catch(0), startedAt: num.nullable().catch(null) })
    .catch(() => emptyTokenState().backfill),
  evictedBefore: num.nullable().catch(null),
  outSince: num.nullable().catch(null),
  oldThreadsDone: z.boolean().catch(false),
  threadDaysSince: num.nullable().catch(null),
  threadHoursSince: num.nullable().catch(null),
});

const priceSchema = z.object({ input: count, output: count, cacheRead: count });
const pricesSchema = z.object({ fetchedAt: count, models: mapOf(priceSchema.nullable().catch(null)) });

const costEntriesSchema = mapOf(listOf(z.tuple([count, count])).refine(nonEmpty)).catch(() => ({}));
const costStateSchema = z.object({
  since: count.nullable().catch(null),
  hours: costEntriesSchema,
  days: costEntriesSchema,
  threads: mapOf(count).catch(() => ({})),
  unpriced: maybe(
    listOf(z.object({ model: z.string(), providerId: z.string(), threadId: z.string(), at: count, work: count, all: count, out: count })),
  ),
  // Before 0.4.102 only the last gap's time was kept.
  gaps: maybe(mapOf(z.union([count.transform((at) => [at]), listOf(count).refine(nonEmpty)]))),
  reliableFrom: maybe(count),
  counted: maybe(mapOf(count)),
  covered: maybe(mapOf(z.tuple([count, count]))),
  partial: maybe(listOf(z.string())),
});

function isLatest(value: unknown): value is StoredLatest {
  const v = value as StoredLatest | null;
  return typeof v === "object" && v !== null && Array.isArray(v.providers);
}

export class Storage {
  constructor(private readonly kv: PluginKvStorage) {}

  /** The language the settings form was last defined in (see `src/server/form-language.ts`). */
  async formLanguage(): Promise<Lang> {
    return LANG.parse(await this.kv.get<unknown>(keys.formLanguage));
  }

  async setFormLanguage(lang: Lang): Promise<void> {
    await this.kv.set(keys.formLanguage, lang);
  }

  /** The browser language an open app reported last, for the `auto` language; null before any report. */
  async clientLanguage(): Promise<ClientLanguage | null> {
    return read(clientLanguageSchema, await this.kv.get<unknown>(keys.clientLanguage), null);
  }

  async setClientLanguage(value: ClientLanguage): Promise<void> {
    await this.kv.set(keys.clientLanguage, value);
  }

  /** The limits card's style, set by the card's own switch. */
  async cardStyle(): Promise<CardStyle> {
    return CARD_STYLE.parse(await this.kv.get<unknown>(keys.cardStyle));
  }

  async setCardStyle(style: CardStyle): Promise<void> {
    await this.kv.set(keys.cardStyle, style);
  }

  async settingsMoved(): Promise<boolean> {
    return (await this.kv.get<unknown>(keys.settingsMoved)) === true;
  }

  async setSettingsMoved(): Promise<void> {
    await this.kv.set(keys.settingsMoved, true);
  }

  /** True before the plugin has stored anything: a new install. */
  async isEmpty(): Promise<boolean> {
    return (await this.kv.list()).length === 0;
  }

  async latest(scope: HostScope = null): Promise<StoredLatest> {
    const value = await this.kv.get<unknown>(scope === null ? keys.latest : keys.hostLatest(scope));
    return isLatest(value) ? value : EMPTY_LATEST;
  }

  async setLatest(latest: StoredLatest, scope: HostScope = null): Promise<void> {
    await this.kv.set(scope === null ? keys.latest : keys.hostLatest(scope), latest);
  }

  private windowsKey(windowKey: string, scope: HostScope): string {
    return scope === null ? keys.windows(windowKey) : keys.hostWindows(scope, windowKey);
  }

  async closedWindows(windowKey: string, scope: HostScope = null): Promise<ClosedWindow[]> {
    const value = await this.kv.get<unknown>(this.windowsKey(windowKey, scope));
    return Array.isArray(value) ? (value as ClosedWindow[]) : [];
  }

  /** Returns the stored list. */
  async appendClosedWindow(windowKey: string, closed: ClosedWindow, scope: HostScope = null): Promise<ClosedWindow[]> {
    const kept = [...(await this.closedWindows(windowKey, scope)), closed].slice(-MAX_CLOSED_WINDOWS);
    await this.kv.set(this.windowsKey(windowKey, scope), kept);
    return kept;
  }

  /** Null until the legacy owner is known. Entries in another shape are dropped. */
  async hostIndex(): Promise<HostIndex | null> {
    return read(hostIndexSchema, await this.kv.get<unknown>(keys.hostIndex), null);
  }

  /**
   * Keeps at most MAX_HOSTS hosts: the legacy owner always, then the most
   * recently polled. Returns the ids it dropped; their keys are the caller's
   * to remove.
   */
  async setHostIndex(index: HostIndex): Promise<string[]> {
    const owner = index.hosts.filter((h) => h.hostId === index.legacyOwner);
    const others = index.hosts
      .filter((h) => h.hostId !== index.legacyOwner)
      .sort((a, b) => (b.polledAt ?? -Infinity) - (a.polledAt ?? -Infinity));
    const room = MAX_HOSTS - owner.length;
    const kept = [...owner, ...others.slice(0, room)];
    const keptIds = new Set(kept.map((h) => h.hostId));
    await this.kv.set(keys.hostIndex, { legacyOwner: index.legacyOwner, hosts: index.hosts.filter((h) => keptIds.has(h.hostId)) });
    return others.slice(room).map((h) => h.hostId);
  }

  /** Null before the first pool poll. Entries in another shape are dropped. */
  async poolIndex(): Promise<PoolIndex | null> {
    return read(poolIndexSchema, await this.kv.get<unknown>(keys.poolIndex), null);
  }

  async setPoolIndex(index: PoolIndex): Promise<void> {
    await this.kv.set(keys.poolIndex, { ...index, accounts: index.accounts.slice(0, MAX_POOL_ACCOUNTS) });
  }

  /** Deletes one host's scoped keys. The legacy keys are never touched. */
  async removeHost(hostId: string): Promise<void> {
    const host = enc(hostId);
    const windows = `limits:windows:${host}:`;
    // A legacy window key is `limits:windows:<provider>:<label>`; a provider id
    // equal to this host id would match the prefix, but its rest has no ":".
    const doomed = [
      keys.hostLatest(hostId),
      ...(await this.kv.list(windows)).filter((k) => k.slice(windows.length).includes(":")),
    ];
    for (const key of doomed) await this.kv.delete(key);
  }

  /** Newest first. */
  async log(): Promise<CompactLogEntry[]> {
    return (await this.kv.get<CompactLogEntry[]>(keys.log)) ?? [];
  }

  /** The last write of the log: two threads may compact at once, and each write rewrites the whole list. */
  private logWrite: Promise<void> = Promise.resolve();

  private changeLog(change: (all: CompactLogEntry[]) => CompactLogEntry[]): Promise<void> {
    const write = this.logWrite.then(async () => {
      await this.kv.set(keys.log, change(await this.log()));
    });
    this.logWrite = write.catch(() => {});
    return write;
  }

  prependLog(entry: CompactLogEntry): Promise<void> {
    return this.changeLog((all) => [entry, ...all].slice(0, MAX_LOG_ENTRIES));
  }

  /** Replaces the newest entry of a thread written at `at`; used to add the after-fill. */
  updateLog(threadId: string, at: number, patch: Partial<CompactLogEntry>): Promise<void> {
    return this.changeLog((all) => {
      const index = all.findIndex((e) => e.threadId === threadId && e.at === at);
      return all.map((e, i) => (i === index ? { ...e, ...patch } : e));
    });
  }

  async cooldownUntil(threadId: string): Promise<number | null> {
    return (await this.kv.get<number>(keys.cooldown(threadId))) ?? null;
  }

  async setCooldownUntil(threadId: string, until: number): Promise<void> {
    await this.kv.set(keys.cooldown(threadId), until);
  }

  /** Epoch ms of each provider's unsupported mark. A value in another shape (0.1.0 stored a list) reads as no marks. */
  private async unsupportedMarks(): Promise<Record<string, number>> {
    return read(mapOf(num), await this.kv.get<unknown>(keys.unsupported), {});
  }

  /** Providers whose compact failed as unsupported within the last UNSUPPORTED_TTL_MS. */
  async unsupportedProviders(now: number): Promise<string[]> {
    const marks = await this.unsupportedMarks();
    return Object.keys(marks).filter((id) => now - marks[id]! < UNSUPPORTED_TTL_MS);
  }

  async markUnsupported(providerId: string, at: number): Promise<void> {
    const marks = await this.unsupportedMarks();
    const kept = Object.entries({ ...marks, [providerId]: at })
      .filter(([, markedAt]) => at - markedAt < UNSUPPORTED_TTL_MS)
      .slice(-100);
    await this.kv.set(keys.unsupported, Object.fromEntries(kept));
  }

  async clearUnsupported(providerId: string): Promise<void> {
    const marks = await this.unsupportedMarks();
    if (!(providerId in marks)) return;
    delete marks[providerId];
    await this.kv.set(keys.unsupported, marks);
  }

  /** Keyed by `compactPointKey`. A value in another shape reads as empty. */
  async compactPoints(): Promise<Record<string, CompactPoint>> {
    return read(compactPointsSchema, await this.kv.get<unknown>(keys.compactPoints), {});
  }

  async compactPoint(providerId: string, windowTokens: number): Promise<number | null> {
    return (await this.compactPoints())[compactPointKey(providerId, windowTokens)]?.tokens ?? null;
  }

  /**
   * Stores the point when it changed, or when the stored one is older than an
   * hour; keeps the MAX_COMPACT_POINTS most recently seen.
   */
  async rememberCompactPoint(providerId: string, windowTokens: number, tokens: number, at: number): Promise<void> {
    const points = await this.compactPoints();
    const key = compactPointKey(providerId, windowTokens);
    const old = points[key];
    if (old !== undefined && old.tokens === tokens && at - old.seenAt < 60 * 60_000) return;
    points[key] = { tokens, seenAt: at };
    const kept = Object.entries(points)
      .sort((a, b) => b[1].seenAt - a[1].seenAt)
      .slice(0, MAX_COMPACT_POINTS);
    await this.kv.set(keys.compactPoints, Object.fromEntries(kept));
  }

  /** Keyed by `windowKey`. A value in another shape reads as empty. */
  async notified(): Promise<Record<string, Notified>> {
    return read(notifiedSchema, await this.kv.get<unknown>(keys.notified), {});
  }

  /** Keeps the MAX_NOTIFIED most recent entries. */
  async setNotified(notified: Record<string, Notified>): Promise<void> {
    const kept = Object.entries(notified)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_NOTIFIED);
    await this.kv.set(keys.notified, Object.fromEntries(kept));
  }

  /** Token totals: the hourly and daily buckets and the thread table; parts in another shape read as empty. */
  async tokenState(): Promise<TokenState> {
    const [hours, threads, days] = await Promise.all([
      this.kv.get<unknown>(keys.tokenHours),
      this.kv.get<unknown>(keys.tokenThreads),
      this.kv.get<unknown>(keys.tokenDays),
    ]);
    return { ...emptyTokenState(), hours: read(bucketsSchema, hours, {}), days: read(bucketsSchema, days, {}), ...read(tokenThreadsSchema, threads, {}) };
  }

  /** The caller trims first; the byte bound is checked again here. */
  async setTokenDays(days: TokenState["days"]): Promise<void> {
    if (byteLength(days) > TOKEN_VALUE_BYTES) throw new Error("token days exceed the value limit");
    await this.kv.set(keys.tokenDays, days);
  }

  /** The caller trims first (`trimTokenState`); the byte bound is checked again here. */
  async setTokenHours(hours: TokenState["hours"]): Promise<void> {
    if (byteLength(hours) > TOKEN_VALUE_BYTES) throw new Error("token hours exceed the value limit");
    await this.kv.set(keys.tokenHours, hours);
  }

  async setTokenThreads(state: TokenState): Promise<void> {
    const value = threadsValue(state);
    if (byteLength(value) > TOKEN_VALUE_BYTES) throw new Error("token threads exceed the value limit");
    await this.kv.set(keys.tokenThreads, value);
  }

  /** The cost ledger; another shape reads as empty. */
  async costState(): Promise<CostState> {
    return read(costStateSchema, await this.kv.get<unknown>(keys.tokenCosts), emptyCostState());
  }

  async setCostState(state: CostState): Promise<void> {
    if (byteLength(state) > TOKEN_VALUE_BYTES) throw new Error("token costs exceed the value limit");
    await this.kv.set(keys.tokenCosts, state);
  }

  /** The prices of the models seen, from the last LiteLLM download; null before one. */
  async prices(): Promise<StoredPrices | null> {
    return read(pricesSchema, await this.kv.get<unknown>(keys.prices), null);
  }

  async setPrices(prices: StoredPrices): Promise<void> {
    if (byteLength(prices) > TOKEN_VALUE_BYTES) throw new Error("prices exceed the value limit");
    await this.kv.set(keys.prices, prices);
  }
}

/** Seen models' prices; a model LiteLLM does not list is stored as null. */
export interface StoredPrices {
  /** Epoch ms of the download they come from. */
  fetchedAt: number;
  models: Record<string, Price | null>;
}
