// bb's Account Pooler as a limits source. While the `accountPool` setting is
// on, every schedule tick that is due asks the built-in `account-pool` plugin
// over its `provider-usage.v1` RPC (`bb plugin rpc inspect account-pool`):
// `provider-usage.v1.listResources` for the pool's accounts, then
// `provider-usage.v1.getResource` for each. bb reads the usage itself; this plugin calls
// no provider API and reads no credential.
//
// Each account is stored like a host, on the scope `pool~<accountId>`, so its
// windows keep their own history, forecast and pace (`applyAnswer`).
// `accountId` is a short SHA-256 of the pool's resource id. The resource id,
// `accountKey`, the account's e-mail and the pool's label are never stored or
// logged: the zod schemas below do not copy them.
//
// `getResource` with `refresh: false` lets bb answer from its cache while it
// is under 5 minutes old; a manual refresh passes `refresh: true`. Each
// account is measured at the `observedAt` bb reports.
//
// The same poll reads the pool's `status.get` (bb 0.52+): which accounts the
// pool gives new chats (`picked`), and the pool's own last readings of each
// account's windows (`observed`), shown only while the account has no
// windows of its own, never forecast and never written to its history. It also
// tells where a new chat of each provider starts (`newChatRoutes`). Its
// failure leaves `picked` and the routes unknown and keeps the previous
// readings; the limits poll goes on.
//
// After a poll that listed the accounts, `afterPoll` gets each account's fresh
// limits for the push notifications (`limit-notifier.ts`).

import { createHash } from "node:crypto";
import { z } from "zod";
import type { AccountPool } from "../shared/setting-enums";
import { POOL_PROVIDERS, PROVIDER_STATUSES, type LimitWindow, type NewChatRoute, type PoolAccount, type PoolLimits } from "../shared/contract";
import { DAY_MS } from "../shared/windows";
import { STALE_AFTER_MS } from "../shared/headroom";
import type { NotifyAccount } from "./limit-notifier";
import { cleanMessage } from "../shared/messages";
import { backoffMinutes, withTimeout } from "./poller";
import { applyAnswer } from "./provider-data";
import {
  EMPTY_LATEST,
  MAX_POOL_ACCOUNTS,
  poolScope,
  type ObservedWindows,
  type PoolEntry,
  type Storage,
  type StoredLatest,
  type StoredProvider,
} from "./storage";

export const ACCOUNT_POOL_PLUGIN_ID = "account-pool";
export const LIST_METHOD = "provider-usage.v1.listResources";
export const GET_METHOD = "provider-usage.v1.getResource";
const STATUS_METHOD = "status.get";
/** An account that has not answered by then counts as failed. */
const ACCOUNT_TIMEOUT_MS = 30_000;
const TICK_SLACK_MS = 5_000;

const resourcesOutput = z.object({
  resources: z.array(z.object({ id: z.string().min(1), providerId: z.string().min(1) })),
});

/** `usage` is checked field by field in `applyAnswer`; only the window fields are read here. */
const resourceOutput = z.object({
  observedAt: z.number().nullish(),
  usage: z.unknown(),
});

const usageInput = z.object({
  status: z.enum(PROVIDER_STATUSES),
  planLabel: z.string().nullish(),
  plan: z.unknown().optional(),
  message: z.string().nullish(),
  windows: z
    .array(
      z.object({
        label: z.string(),
        kind: z.unknown().optional(),
        model: z.unknown().optional(),
        usedPercent: z.number().finite(),
        resetsAt: z.string().nullish(),
      }),
    )
    .optional(),
});

/** One reading the pool keeps of a window: `utilization` is a share, 0–1; times are epoch ms. */
const quotaReading = z.object({
  utilization: z.number().finite().nullable(),
  resetAt: z.number().nullable(),
  /** The provider's own word, `rejected` when it refuses. */
  status: z.string().nullish().catch(null),
  observedAt: z.number(),
});

/**
 * The parts of `status.get` read here; zod drops the rest (e-mail, label,
 * tokens). `active` arrived in bb 0.52: without it the choice is unknown.
 * Malformed readings count as none.
 */
const statusOutput = z.object({
  accepting: z.boolean(),
  routing: z.record(z.string(), z.boolean()),
  accounts: z.array(
    z.object({
      id: z.string().min(1),
      provider: z.string(),
      enabled: z.boolean(),
      active: z.boolean().optional(),
      status: z.string().optional().catch(undefined),
      limitWindows: z.array(quotaReading.extend({ windowMinutes: z.number().nullable() })).catch([]),
      familyWeekly: z.record(z.string(), quotaReading.nullable()).catch({}),
    }),
  ),
  /** The pool of the bb server this one was started from; null without one. */
  parent: z
    .object({ mode: z.string(), availability: z.record(z.string(), z.boolean()) })
    .nullish()
    .catch(undefined),
});
type PoolStatus = z.infer<typeof statusOutput>;
type PoolStatusAccount = PoolStatus["accounts"][number];

/** The pool's default `switchThreshold`; `status.get` does not tell a changed one. */
const SWITCH_THRESHOLD = 0.98;

/** At most this many observed windows are kept per account. */
const MAX_OBSERVED_WINDOWS = 8;

/** What the pool poller calls; `server.ts` wraps `bb.sdk.plugins.callRpc`. */
export type PoolRpc = <T>(method: string, input: { [key: string]: string | boolean } | null, output: z.ZodType<T>) => Promise<T>;

export interface PoolPollerDeps {
  rpc: PoolRpc;
  storage: Storage;
  setting: () => Promise<AccountPool>;
  /** Whether bb's Account Pooler is disabled or not installed; asked only after its list failed. */
  poolerOff: () => Promise<boolean>;
  intervalMinutes: () => Promise<number>;
  invalidate: () => void;
  /** Called after a poll that listed the accounts; its failure does not fail the poll. */
  afterPoll?: (accounts: NotifyAccount[], now: number) => Promise<void>;
  now?: () => number;
  log?: { warn(message: string): void };
}

/** A stable, short id for a pool resource id; the resource id itself is never kept. */
export function poolAccountId(resourceId: string): string {
  return createHash("sha256").update(resourceId).digest("hex").slice(0, 12);
}

/**
 * The label a pool window is stored under, matching the host's labels so the
 * window table, the header's 5H/W and the history work the same: the 5-hour
 * window is «Current session», the weekly one «Weekly limit», a per-model
 * window its model's name («Fable»). Other windows keep the pool's label.
 */
export function poolWindowLabel(w: { label: string; kind?: unknown; model?: unknown }): string {
  if (typeof w.model === "string" && w.model !== "") return w.model.charAt(0).toUpperCase() + w.model.slice(1);
  if (w.kind === "five-hour") return "Current session";
  if (w.kind === "weekly") return "Weekly limit";
  return w.label;
}

/** The pool's `usage` in the shape `applyAnswer` reads, without `accountEmail` and `accountKey`. */
export function poolUsage(usage: unknown): unknown {
  const parsed = usageInput.safeParse(usage);
  if (!parsed.success) return null;
  const { windows, ...rest } = parsed.data;
  return {
    ...rest,
    windows: windows?.map((w) => ({ ...w, label: poolWindowLabel(w) })),
  };
}

/** `poolUsage`'s answer with the time its publisher took it (`observedAt` of `getResource`), null when it does not tell. */
export function withObservedAt(usage: unknown, observedAt: number | null | undefined): unknown {
  return { ...(usage as object | null), observedAt: observedAt ?? null };
}

/**
 * Whether the pool gives this account to new chats: it accepts requests,
 * routes its provider, and the account is enabled and active. Undefined when
 * the pool does not say (`active` absent).
 */
export function poolPicked(status: { accepting: boolean; routing: Record<string, boolean> }, a: PoolStatusAccount): boolean | undefined {
  if (a.active === undefined) return undefined;
  return status.accepting && a.enabled && a.active && status.routing[a.provider] === true;
}

/**
 * Where a new chat of each provider the pool can serve starts, by the pool's
 * own rules (bb 0.52, `docs/host-facts.md`): in the pool as soon as its routing
 * is on and one of its accounts is enabled, else on the machine's sign-in; the
 * same on every machine. `listed` are the accounts whose limits are read here:
 * API keys are not among them.
 *
 * The pool gives a new chat an active account while it is below the switch
 * threshold, else another one below it, else any the provider does not refuse.
 * The chat's model family counts there but is not known here: with a family of
 * the active account past the threshold it is any of the usable ones.
 */
export function newChatRoutes(status: PoolStatus, listed: ReadonlySet<string>, now: number): Record<string, NewChatRoute> {
  const past = (r: z.infer<typeof quotaReading> | null) =>
    r !== null && (r.resetAt === null || r.resetAt > now) && (r.status?.toLowerCase() === "rejected" || (r.utilization ?? 0) >= SWITCH_THRESHOLD);
  const familyPast = (a: PoolStatusAccount) => Object.values(a.familyWeekly).some(past);
  const route = (kind: keyof typeof POOL_PROVIDERS): NewChatRoute => {
    const { routing, parent } = status;
    if (routing[kind] === false) return "host";
    if (routing[kind] === undefined || parent === undefined) return "unknown";
    // The parent's accounts serve the chats; the ones here are not used.
    if (parent?.mode === "proxy") return parent.availability[kind] === false ? "host" : "unknown";
    const enabled = status.accounts.filter((a) => a.provider === kind && a.enabled);
    if (enabled.length === 0) return "host";
    if (!status.accepting) return "unknown";
    // The pool's word, not the percents: a restricted account can still show free windows.
    if (enabled.every((a) => a.status === "exhausted")) return "none";
    const usable = enabled.filter((a) => a.status !== "exhausted" && a.status !== "error");
    const below = usable.filter((a) => !a.limitWindows.some(past));
    const preferred = below.length > 0 ? below : usable;
    // Before its first chat the pool has no active account.
    const active = preferred.filter((a) => a.active === true);
    const first = active.length > 0 ? active : preferred;
    const starts = first.some(familyPast) ? usable : first;
    const ids = starts.map((a) => poolAccountId(a.id));
    return ids.length > 0 && ids.every((id) => listed.has(id)) && starts.every((a) => a.status === "ready") ? ids : "unknown";
  };
  return { [POOL_PROVIDERS.claude]: route("claude"), [POOL_PROVIDERS.codex]: route("codex") };
}

/**
 * The pool's own last readings of an account's 5-hour, weekly and per-model
 * weekly windows, under the labels its `getResource` windows get here
 * (`poolWindowLabel`); null without any. Measured at the oldest reading.
 */
export function observedWindows(a: PoolStatusAccount): ObservedWindows | null {
  const windows: ObservedWindows["windows"] = [];
  const at: number[] = [];
  const add = (r: z.infer<typeof quotaReading>, kind: string, model: string | null, durationMs: number) => {
    if (r.utilization === null) return;
    windows.push({
      label: poolWindowLabel({ label: kind, kind, model }),
      model,
      usedPercent: Math.max(0, Math.min(100, Math.round(r.utilization * 100))),
      resetsAt: r.resetAt,
      durationMs,
    });
    at.push(r.observedAt);
  };
  for (const w of a.limitWindows) {
    if (w.windowMinutes === 300) add(w, "five-hour", null, 5 * 60 * 60_000);
    else if (w.windowMinutes === 10080) add(w, "weekly", null, 7 * DAY_MS);
  }
  for (const [model, r] of Object.entries(a.familyWeekly)) if (r !== null) add(r, "weekly", model, 7 * DAY_MS);
  if (windows.length === 0) return null;
  return { at: Math.min(...at), windows: windows.slice(0, MAX_OBSERVED_WINDOWS) };
}

/**
 * An account's observed windows that have not reset by `now`, as windows
 * without forecast, pace or cost; null without any.
 */
export function observedLimitWindows(observed: ObservedWindows, now: number): LimitWindow[] | null {
  const open = observed.windows.filter((w) => w.resetsAt === null || w.resetsAt > now);
  if (open.length === 0) return null;
  return open.map((w) => ({ ...w, cost: null, forecast: null, pace: null }));
}

/** Each account's number among its provider's accounts, in pool order, and how many there are. */
function numbered<T extends { providerId: string }>(accounts: readonly T[]): { account: T; number: number; count: number }[] {
  const counts = new Map<string, number>();
  const numbers = accounts.map((a) => {
    const number = (counts.get(a.providerId) ?? 0) + 1;
    counts.set(a.providerId, number);
    return number;
  });
  return accounts.map((account, i) => ({ account, number: numbers[i]!, count: counts.get(account.providerId)! }));
}

export class PoolPoller {
  private failures = 0;
  private lastAttemptAt: number | null = null;
  private running: { fresh: boolean; result: Promise<void> } | null = null;
  private warned: string | null = null;
  private statusWarned: string | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: PoolPollerDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Schedule entry: polls when the setting is on and the pool is due. Never throws. */
  async tick(): Promise<void> {
    try {
      if ((await this.deps.setting()) === "off") return;
      const interval = await this.deps.intervalMinutes();
      const now = this.now();
      if (this.lastAttemptAt !== null && now - this.lastAttemptAt < backoffMinutes(this.failures, interval) * 60_000 - TICK_SLACK_MS) {
        return;
      }
      await this.poll(false);
    } catch (cause) {
      this.warn(cleanMessage(cause));
    }
  }

  /**
   * Polls the pool now when the setting is on; `fresh` asks bb to read the
   * usage again instead of its cache. Concurrent calls share one poll, but a
   * `fresh` one waits for a poll of the cache to end and runs. Never throws.
   */
  async poll(fresh = true): Promise<void> {
    try {
      if ((await this.deps.setting()) === "off") return;
    } catch {
      return;
    }
    while (this.running !== null) {
      const { fresh: covers, result } = this.running;
      await result;
      if (covers || !fresh) return;
    }
    const result = this.run(fresh).finally(() => {
      this.running = null;
    });
    this.running = { fresh, result };
    return result;
  }

  private warn(text: string | null): void {
    if (text === this.warned) return;
    this.warned = text;
    if (text !== null) this.deps.log?.warn(`account pool poll: ${text}`);
  }

  private async run(fresh: boolean): Promise<void> {
    const { rpc, storage } = this.deps;
    const now = this.now();
    this.lastAttemptAt = now;
    let error: string | null = null;
    let polled: NotifyAccount[] | null = null;
    try {
      const previous = await storage.poolIndex();
      let listed: z.infer<typeof resourcesOutput>["resources"];
      try {
        listed = (await withTimeout(rpc(LIST_METHOD, {}, resourcesOutput), ACCOUNT_TIMEOUT_MS)).resources;
      } catch (cause) {
        error = `Account Pooler: ${cleanMessage(cause)}`;
        // Without the pooler every new chat starts on the machine's sign-in.
        const off = await this.deps.poolerOff().catch(() => false);
        const newChats = off ? { newChats: Object.fromEntries(Object.values(POOL_PROVIDERS).map((id) => [id, "host" as const])) } : {};
        await storage.setPoolIndex({ polledAt: now, pollError: error, accounts: previous?.accounts ?? [], ...newChats });
        return;
      }
      const targets = new Map<string, { resourceId: string; providerId: string; accountId: string }>();
      for (const r of listed) {
        const accountId = poolAccountId(r.id);
        if (targets.size < MAX_POOL_ACCOUNTS && !targets.has(accountId)) targets.set(accountId, { resourceId: r.id, providerId: r.providerId, accountId });
      }
      const list = [...targets.values()];
      const [results, status] = await Promise.all([
        Promise.all(list.map((t) => this.fetch(t, fresh, now))),
        this.status(),
      ]);
      const before = new Map((previous?.accounts ?? []).map((a) => [a.accountId, a]));
      const accounts: PoolEntry[] = list.map(({ accountId, providerId }) => {
        const entry: PoolEntry = { accountId, providerId };
        const known = status?.accounts.get(accountId);
        if (known?.picked !== undefined) entry.picked = known.picked;
        // A failed status read keeps the readings it had: they carry their own time.
        const observed = status === null ? before.get(accountId)?.observed : known?.observed;
        if (observed != null) entry.observed = observed;
        return entry;
      });
      // One account's failure stays on its own row; the poll fails only when every account failed.
      const failed = results.flatMap((r) => (r.error === null ? [] : [r.error]));
      error = list.length > 0 && failed.length === list.length ? failed[0]! : null;
      const newChats = status === null ? {} : { newChats: newChatRoutes(status.answer, new Set(targets.keys()), now) };
      await storage.setPoolIndex({ polledAt: now, pollError: error, accounts, ...newChats });
      const kept = new Set(accounts.map((a) => a.accountId));
      for (const gone of previous?.accounts ?? []) {
        if (!kept.has(gone.accountId)) await storage.removeHost(poolScope(gone.accountId));
      }
      polled = numbered(accounts).map(({ account, number, count }, i) => ({
        accountId: account.accountId,
        number,
        count,
        picked: account.picked === true || before.get(account.accountId)?.picked === true,
        provider: results[i]!.provider,
      }));
    } catch (cause) {
      error = cleanMessage(cause);
    } finally {
      this.failures = error === null ? 0 : this.failures + 1;
      this.warn(error);
      this.deps.invalidate();
    }
    if (polled === null) return;
    try {
      await this.deps.afterPoll?.(polled, now);
    } catch (cause) {
      this.deps.log?.warn(`account pool pushes: ${cleanMessage(cause)}`);
    }
  }

  /**
   * The pool's answer and, per account id (hashed), its choice and its last
   * readings; null when `status.get` failed. Never throws.
   */
  private async status(): Promise<{ answer: PoolStatus; accounts: Map<string, { picked: boolean | undefined; observed: ObservedWindows | null }> } | null> {
    try {
      const answer = await withTimeout(this.deps.rpc(STATUS_METHOD, null, statusOutput), ACCOUNT_TIMEOUT_MS);
      this.statusWarned = null;
      return { answer, accounts: new Map(answer.accounts.map((a) => [poolAccountId(a.id), { picked: poolPicked(answer, a), observed: observedWindows(a) }])) };
    } catch (cause) {
      const text = cleanMessage(cause);
      if (text !== this.statusWarned) this.deps.log?.warn(`account pool status: ${text}`);
      this.statusWarned = text;
      return null;
    }
  }

  /** Reads and stores one account; returns its error text or null, and its limits when this read got them. */
  private async fetch(
    t: { resourceId: string; providerId: string; accountId: string },
    fresh: boolean,
    now: number,
  ): Promise<{ error: string | null; provider: StoredProvider | null }> {
    const { rpc, storage } = this.deps;
    const scope = poolScope(t.accountId);
    let previous: StoredLatest;
    try {
      previous = await storage.latest(scope);
    } catch (cause) {
      return { error: cleanMessage(cause), provider: null };
    }
    let latest: StoredLatest;
    let error: string | null = null;
    try {
      const answer = await withTimeout(rpc(GET_METHOD, { resourceId: t.resourceId, refresh: fresh }, resourceOutput), ACCOUNT_TIMEOUT_MS);
      // bb's cached reading is measured when bb took it; a clock ahead of ours counts as now.
      const at = typeof answer.observedAt === "number" ? Math.min(answer.observedAt, now) : now;
      const applied = await applyAnswer(storage, previous, { [t.providerId]: withObservedAt(poolUsage(answer.usage), answer.observedAt) }, at, scope);
      latest = { polledAt: now, pollError: null, providers: applied.providers.map((p) => ({ ...p, checkedAt: now })) };
      const p = latest.providers[0];
      if (p?.status === "error") error = p.message;
    } catch (cause) {
      error = cleanMessage(cause);
      latest = { ...previous, polledAt: now, pollError: error };
    }
    try {
      await storage.setLatest(latest, scope);
    } catch (cause) {
      return { error: cleanMessage(cause), provider: null };
    }
    return { error, provider: error === null ? (latest.providers.find((p) => p.providerId === t.providerId) ?? null) : null };
  }
}

/**
 * The pool part of the snapshot, or null while the setting is off. An
 * account whose last read failed, whose provider did not answer `ok` or
 * whose numbers are older than 30 minutes keeps its windows without forecast
 * and pace, like a host that is not connected; so does a window whose reset
 * has passed.
 */
export async function readPool(storage: Storage, setting: AccountPool, now: number): Promise<PoolLimits | null> {
  if (setting === "off") return null;
  const index = await storage.poolIndex();
  if (index === null) return { position: setting, polledAt: null, pollError: null, accounts: [] };
  const accounts: PoolAccount[] = [];
  for (const { account: a, number, count } of numbered(index.accounts)) {
    const latest = await storage.latest(poolScope(a.accountId)).catch(() => EMPTY_LATEST);
    const stored = latest.providers.find((p) => p.providerId === a.providerId);
    const base = { accountId: a.accountId, number, count, ...(a.picked === undefined ? {} : { picked: a.picked }) };
    // Without windows of its own (a first poll that failed), the pool's last readings, dated.
    const lacking = stored === undefined || (stored.status !== "ok" && stored.windows.length === 0);
    const observed = lacking && a.observed !== undefined ? observedLimitWindows(a.observed, now) : null;
    const fallback = observed === null ? null : { windows: observed, measuredAt: a.observed!.at };
    if (stored === undefined) {
      accounts.push({
        ...base,
        providerId: a.providerId,
        status: "error",
        message: latest.pollError ?? "Not read yet",
        planLabel: null,
        planMultiplier: null,
        checkedAt: latest.polledAt ?? index.polledAt ?? now,
        measuredAt: fallback?.measuredAt ?? null,
        windows: fallback?.windows ?? [],
      });
      continue;
    }
    const { open: _open, sharedWith: _shared, ...provider } = stored;
    if (fallback !== null) {
      accounts.push({ ...base, ...provider, ...fallback });
      continue;
    }
    const stale =
      latest.pollError !== null ||
      provider.status !== "ok" ||
      provider.measuredAt === null ||
      now - provider.measuredAt > STALE_AFTER_MS;
    accounts.push({
      ...base,
      ...provider,
      status: latest.pollError !== null && provider.status === "ok" ? "error" : provider.status,
      message: latest.pollError !== null && provider.status === "ok" ? latest.pollError : provider.message,
      windows: provider.windows.map((w) =>
        stale || (w.resetsAt !== null && w.resetsAt <= now) ? { ...w, forecast: null, pace: null } : w,
      ),
    });
  }
  return { position: setting, polledAt: index.polledAt, pollError: index.pollError, accounts, ...(index.newChats === undefined ? {} : { newChats: index.newChats }) };
}
