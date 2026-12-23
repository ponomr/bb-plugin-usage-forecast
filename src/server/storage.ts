// KV keys and bounded buffers. Every buffer is trimmed before it is written,
// so no value comes near the host's 256 KB limit.

import type { PluginKvStorage } from "@get-bb/plugin-sdk";
import { fullWindows, type ClosedWindow } from "../shared/forecast";
import type { HeldPace } from "../shared/pace";
import type { CompactLogEntry, ProviderLimits } from "../shared/contract";
import { CARD_STYLE, LANG, type CardStyle, type Lang } from "../shared/setting-enums";
import { emptyCostState, type CostState, type ModelGrowth, type Price } from "../shared/costs";
import { emptyTokenState, type DayEntry, type HourEntry, type ThreadEntry, type TokenState, threadsValue } from "../shared/tokens";

/** Upper bound for any serialized value, in bytes. */
export const MAX_VALUE_BYTES = 200 * 1024;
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
  /** Set once the closed windows stored before 0.4.23 were checked (`dropEarlyClosedWindows`). */
  windowsChecked: "limits:windows-checked",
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

/** Stored observed readings, or undefined for anything in another shape. */
function parseObserved(v: unknown): ObservedWindows | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { at, windows } = v as { at?: unknown; windows?: unknown };
  if (!isNum(at) || !Array.isArray(windows)) return undefined;
  const ok = windows.filter(
    (w): w is ObservedWindows["windows"][number] =>
      typeof w === "object" &&
      w !== null &&
      typeof w.label === "string" &&
      (w.model === null || typeof w.model === "string") &&
      isNum(w.usedPercent) &&
      (w.resetsAt === null || isNum(w.resetsAt)) &&
      isNum(w.durationMs),
  );
  return ok.length === 0 ? undefined : { at, windows: ok.map(({ label, model, usedPercent, resetsAt, durationMs }) => ({ label, model, usedPercent, resetsAt, durationMs })) };
}

/** A stored pool entry with only the fields it may have, or null for another shape. */
function parsePoolEntry(v: unknown): PoolEntry | null {
  if (typeof v !== "object" || v === null) return null;
  const { accountId, providerId, picked, observed } = v as Record<string, unknown>;
  if (typeof accountId !== "string" || typeof providerId !== "string") return null;
  const entry: PoolEntry = { accountId, providerId };
  if (typeof picked === "boolean") entry.picked = picked;
  const readings = parseObserved(observed);
  if (readings !== undefined) entry.observed = readings;
  return entry;
}

export interface PoolIndex {
  polledAt: number | null;
  pollError: string | null;
  /** In pool order. */
  accounts: PoolEntry[];
}

export interface HostIndex {
  /** The host that owns the legacy keys; written once and never changed. */
  legacyOwner: string;
  hosts: HostEntry[];
}

function isHostEntry(value: unknown): value is HostEntry {
  const v = value as HostEntry | null;
  return (
    typeof v === "object" &&
    v !== null &&
    typeof v.hostId === "string" &&
    typeof v.name === "string" &&
    typeof v.connected === "boolean" &&
    (v.polledAt === null || typeof v.polledAt === "number") &&
    (v.pollError === null || typeof v.pollError === "string")
  );
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A bucket `[start, work, all, out]`; a 3-tuple from before 0.4.36 reads with `out` 0, anything else as null. */
function bucketEntry(value: unknown): HourEntry | DayEntry | null {
  if (!Array.isArray(value) || (value.length !== 3 && value.length !== 4) || !value.every(isNum)) return null;
  return [value[0], value[1], value[2], value[3] ?? 0];
}

function parseBuckets(value: unknown): Record<string, HourEntry[]> {
  const out: Record<string, HourEntry[]> = {};
  if (!isRecord(value)) return out;
  for (const [providerId, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue;
    const kept = list.map(bucketEntry).filter((e): e is HourEntry => e !== null).sort((a, b) => a[0] - b[0]);
    if (kept.length > 0) out[providerId] = kept;
  }
  return out;
}

function isThreadEntry(value: unknown): value is ThreadEntry {
  const v = value as ThreadEntry | null;
  return (
    typeof v === "object" &&
    v !== null &&
    typeof v.providerId === "string" &&
    isNum(v.work) &&
    isNum(v.all) &&
    isNum(v.updatedAt) &&
    isNum(v.seq)
  );
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `tokens:hours`, `tokens:days` and `tokens:threads` read back into one state; parts in another shape read as empty. */
function parseTokenState(hoursValue: unknown, threadsStored: unknown, daysValue: unknown): TokenState {
  const state = emptyTokenState();
  state.hours = parseBuckets(hoursValue);
  state.days = parseBuckets(daysValue);
  if (isRecord(threadsStored)) {
    if (isRecord(threadsStored.threads)) {
      for (const [threadId, entry] of Object.entries(threadsStored.threads)) {
        if (!isThreadEntry(entry)) continue;
        const e = entry as ThreadEntry;
        const hours = numberPairs(e.hours);
        state.threads[threadId] = {
          providerId: e.providerId,
          work: e.work,
          all: e.all,
          out: isNum(e.out) ? e.out : null,
          sumWork: isNum(e.sumWork) ? e.sumWork : e.work,
          sumAll: isNum(e.sumAll) ? e.sumAll : e.all,
          updatedAt: e.updatedAt,
          seq: e.seq,
          days: numberPairs(e.days),
          ...(isNum(e.firstDay) ? { firstDay: e.firstDay } : {}),
          ...(isNum(e.lastBefore) ? { lastBefore: e.lastBefore } : {}),
          ...(hours.length > 0 ? { hours } : {}),
        };
      }
    }
    const b = threadsStored.backfill as Partial<TokenState["backfill"]> | undefined;
    if (isRecord(b)) {
      state.backfill = {
        done: b.done === true,
        threadsRead: isNum(b.threadsRead) ? b.threadsRead : 0,
        threadsFailed: isNum(b.threadsFailed) ? b.threadsFailed : 0,
        startedAt: isNum(b.startedAt) ? b.startedAt : null,
      };
    }
    if (isNum(threadsStored.evictedBefore)) state.evictedBefore = threadsStored.evictedBefore;
    if (isNum(threadsStored.outSince)) state.outSince = threadsStored.outSince;
    if (isNum(threadsStored.threadDaysSince)) state.threadDaysSince = threadsStored.threadDaysSince;
    if (isNum(threadsStored.threadHoursSince)) state.threadHoursSince = threadsStored.threadHoursSince;
    state.oldThreadsDone = threadsStored.oldThreadsDone === true;
  }
  return state;
}

/** The `[number, number]` entries of a stored list; anything else is dropped. */
function numberPairs(value: unknown): Array<[number, number]> {
  return Array.isArray(value) ? value.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every(isNum)) : [];
}

function isLatest(value: unknown): value is StoredLatest {
  const v = value as StoredLatest | null;
  return typeof v === "object" && v !== null && Array.isArray(v.providers);
}

export function byteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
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
    const v = await this.kv.get<{ lang?: unknown; at?: unknown }>(keys.clientLanguage);
    if (typeof v !== "object" || v === null || (v.lang !== "en" && v.lang !== "ru")) return null;
    return { lang: v.lang, at: isNum(v.at) ? v.at : 0 };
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

  /** Deletes the per-poll samples written before 0.4.16; nothing ever read them. */
  async dropSamples(): Promise<void> {
    for (const key of await this.kv.list("limits:samples:")) await this.kv.delete(key);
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

  /**
   * Once per install: drops the closed windows that ended early, stored
   * before 0.4.23 (see `fullWindows`); they drag the learned pace down.
   * The last one is checked against the window open now, from the host's
   * latest poll. Returns how many it dropped.
   */
  async dropEarlyClosedWindows(now: number): Promise<number> {
    if ((await this.kv.get<unknown>(keys.windowsChecked)) === true) return 0;
    const prefix = "limits:windows:";
    let dropped = 0;
    for (const key of await this.kv.list(prefix)) {
      // `<provider>:<label>` on the legacy keys, `<host>:<provider>:<label>` on a host's.
      const parts = key.slice(prefix.length).split(":");
      if (parts.length !== 2 && parts.length !== 3) continue;
      const list = await this.kv.get<unknown>(key);
      if (!Array.isArray(list)) continue;
      const [providerId, label] = parts.slice(-2).map(decodeURIComponent) as [string, string];
      const latest = await this.latest(parts.length === 3 ? decodeURIComponent(parts[0]!) : null);
      const open = latest.providers.find((p) => p.providerId === providerId)?.windows.find((w) => w.label === label);
      const nextStart = open && open.resetsAt !== null && open.durationMs !== null ? open.resetsAt - open.durationMs : null;
      const kept = fullWindows(list as ClosedWindow[], nextStart, now);
      if (kept.length < list.length) {
        await this.kv.set(key, kept);
        dropped += list.length - kept.length;
      }
    }
    await this.kv.set(keys.windowsChecked, true);
    return dropped;
  }

  /** Null until the legacy owner is known. Entries in another shape are dropped. */
  async hostIndex(): Promise<HostIndex | null> {
    const value = await this.kv.get<unknown>(keys.hostIndex);
    const v = value as HostIndex | null;
    if (typeof v !== "object" || v === null || typeof v.legacyOwner !== "string" || !Array.isArray(v.hosts)) return null;
    return { legacyOwner: v.legacyOwner, hosts: v.hosts.filter(isHostEntry) };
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
    const v = (await this.kv.get<unknown>(keys.poolIndex)) as PoolIndex | null;
    if (typeof v !== "object" || v === null || !Array.isArray(v.accounts)) return null;
    return {
      polledAt: isNum(v.polledAt) ? v.polledAt : null,
      pollError: typeof v.pollError === "string" ? v.pollError : null,
      accounts: v.accounts.map(parsePoolEntry).filter((a): a is PoolEntry => a !== null),
    };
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

  async prependLog(entry: CompactLogEntry): Promise<void> {
    const all = [entry, ...(await this.log())];
    await this.kv.set(keys.log, all.slice(0, MAX_LOG_ENTRIES));
  }

  /** Replaces the newest entry of a thread written at `at`; used to add the after-fill. */
  async updateLog(threadId: string, at: number, patch: Partial<CompactLogEntry>): Promise<void> {
    const all = await this.log();
    const index = all.findIndex((e) => e.threadId === threadId && e.at === at);
    if (index === -1) return;
    all[index] = { ...all[index]!, ...patch };
    await this.kv.set(keys.log, all);
  }

  async cooldownUntil(threadId: string): Promise<number | null> {
    return (await this.kv.get<number>(keys.cooldown(threadId))) ?? null;
  }

  async setCooldownUntil(threadId: string, until: number): Promise<void> {
    await this.kv.set(keys.cooldown(threadId), until);
  }

  /** Epoch ms of each provider's unsupported mark. A value in another shape (0.1.0 stored a list) reads as no marks. */
  private async unsupportedMarks(): Promise<Record<string, number>> {
    const value = await this.kv.get<unknown>(keys.unsupported);
    if (!isRecord(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === "number"),
    );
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
    const value = await this.kv.get<unknown>(keys.compactPoints);
    if (!isRecord(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, CompactPoint] =>
          typeof (entry[1] as CompactPoint | null)?.tokens === "number" && typeof (entry[1] as CompactPoint).seenAt === "number",
      ),
    );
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
    const value = await this.kv.get<unknown>(keys.notified);
    if (!isRecord(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, Notified] => typeof (entry[1] as Notified | null)?.at === "number",
      ),
    );
  }

  /** Keeps the MAX_NOTIFIED most recent entries. */
  async setNotified(notified: Record<string, Notified>): Promise<void> {
    const kept = Object.entries(notified)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_NOTIFIED);
    await this.kv.set(keys.notified, Object.fromEntries(kept));
  }

  /** Token totals: the hourly and daily buckets and the thread table. */
  async tokenState(): Promise<TokenState> {
    const [hours, threads, days] = await Promise.all([
      this.kv.get<unknown>(keys.tokenHours),
      this.kv.get<unknown>(keys.tokenThreads),
      this.kv.get<unknown>(keys.tokenDays),
    ]);
    return parseTokenState(hours, threads, days);
  }

  /** The caller trims first; the byte bound is checked again here. */
  async setTokenDays(days: TokenState["days"]): Promise<void> {
    if (byteLength(days) > MAX_VALUE_BYTES) throw new Error("token days exceed the value limit");
    await this.kv.set(keys.tokenDays, days);
  }

  /** The caller trims first (`trimTokenState`); the byte bound is checked again here. */
  async setTokenHours(hours: TokenState["hours"]): Promise<void> {
    if (byteLength(hours) > MAX_VALUE_BYTES) throw new Error("token hours exceed the value limit");
    await this.kv.set(keys.tokenHours, hours);
  }

  async setTokenThreads(state: TokenState): Promise<void> {
    const value = threadsValue(state);
    if (byteLength(value) > MAX_VALUE_BYTES) throw new Error("token threads exceed the value limit");
    await this.kv.set(keys.tokenThreads, value);
  }

  /** The cost ledger; another shape reads as empty. */
  async costState(): Promise<CostState> {
    return parseCostState(await this.kv.get<unknown>(keys.tokenCosts));
  }

  async setCostState(state: CostState): Promise<void> {
    if (byteLength(state) > MAX_VALUE_BYTES) throw new Error("token costs exceed the value limit");
    await this.kv.set(keys.tokenCosts, state);
  }

  /** The prices of the models seen, from the last LiteLLM download; null before one. */
  async prices(): Promise<StoredPrices | null> {
    return parseStoredPrices(await this.kv.get<unknown>(keys.prices));
  }

  async setPrices(prices: StoredPrices): Promise<void> {
    if (byteLength(prices) > MAX_VALUE_BYTES) throw new Error("prices exceed the value limit");
    await this.kv.set(keys.prices, prices);
  }
}

/** Seen models' prices; a model LiteLLM does not list is stored as null. */
export interface StoredPrices {
  /** Epoch ms of the download they come from. */
  fetchedAt: number;
  models: Record<string, Price | null>;
}

const isUsd = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

function parsePrice(value: unknown): Price | null {
  const p = value as Partial<Price> | null;
  return p !== null && typeof p === "object" && isUsd(p.input) && isUsd(p.output) && isUsd(p.cacheRead)
    ? { input: p.input, output: p.output, cacheRead: p.cacheRead }
    : null;
}

function parseStoredPrices(value: unknown): StoredPrices | null {
  const v = value as { fetchedAt?: unknown; models?: unknown } | null;
  if (v === null || typeof v !== "object" || !isUsd(v.fetchedAt) || typeof v.models !== "object" || v.models === null) return null;
  const models: Record<string, Price | null> = {};
  for (const [model, price] of Object.entries(v.models)) models[model] = parsePrice(price);
  return { fetchedAt: v.fetchedAt, models };
}

function parseCostEntries(value: unknown): Record<string, Array<[number, number]>> {
  const out: Record<string, Array<[number, number]>> = {};
  if (value === null || typeof value !== "object") return out;
  for (const [id, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue;
    const entries = list.filter((e): e is [number, number] => Array.isArray(e) && isUsd(e[0]) && isUsd(e[1])).map(([a, b]): [number, number] => [a, b]);
    if (entries.length > 0) out[id] = entries;
  }
  return out;
}

function parseCostState(value: unknown): CostState {
  const v = value as Partial<Record<keyof CostState, unknown>> | null;
  if (v === null || typeof v !== "object") return emptyCostState();
  const threads: Record<string, number> = {};
  if (typeof v.threads === "object" && v.threads !== null) for (const [id, usd] of Object.entries(v.threads)) if (isUsd(usd)) threads[id] = usd;
  return { since: isUsd(v.since) ? v.since : null, hours: parseCostEntries(v.hours), days: parseCostEntries(v.days), threads, ...(Array.isArray(v.unpriced) ? { unpriced: v.unpriced.filter(isModelGrowth) } : {}) };
}

function isModelGrowth(value: unknown): value is ModelGrowth {
  const g = value as Partial<ModelGrowth> | null;
  return typeof g === "object" && g !== null && [g.model, g.providerId, g.threadId].every((s) => typeof s === "string") && [g.at, g.work, g.all, g.out].every(isUsd);
}
