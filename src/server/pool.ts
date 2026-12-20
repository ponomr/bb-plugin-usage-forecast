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

import { createHash } from "node:crypto";
import { z } from "zod";
import type { AccountPool } from "../shared/setting-enums";
import { PROVIDER_STATUSES, type PoolAccount, type PoolLimits, type PoolPosition } from "../shared/contract";
import { STALE_AFTER_MS } from "../shared/headroom";
import { cleanMessage } from "./messages";
import { applyAnswer, backoffMinutes, withTimeout } from "./poller";
import { EMPTY_LATEST, MAX_POOL_ACCOUNTS, poolScope, type PoolEntry, type Storage, type StoredLatest } from "./storage";

export const ACCOUNT_POOL_PLUGIN_ID = "account-pool";
const LIST_METHOD = "provider-usage.v1.listResources";
const GET_METHOD = "provider-usage.v1.getResource";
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

/** What the pool poller calls; `server.ts` wraps `bb.sdk.plugins.callRpc`. */
export type PoolRpc = <T>(method: string, input: { [key: string]: string | boolean }, output: z.ZodType<T>) => Promise<T>;

export interface PoolPollerDeps {
  rpc: PoolRpc;
  storage: Storage;
  setting: () => Promise<AccountPool>;
  intervalMinutes: () => Promise<number>;
  invalidate: () => void;
  now?: () => number;
  accountTimeoutMs?: number;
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

export class PoolPoller {
  private failures = 0;
  private lastAttemptAt: number | null = null;
  private inFlight: Promise<void> | null = null;
  private warned: string | null = null;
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
   * usage again instead of its cache. Concurrent calls share one poll. Never throws.
   */
  async poll(fresh = true): Promise<void> {
    try {
      if ((await this.deps.setting()) === "off") return;
    } catch {
      return;
    }
    this.inFlight ??= this.run(fresh).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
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
    try {
      const previous = await storage.poolIndex();
      let listed: z.infer<typeof resourcesOutput>["resources"];
      try {
        listed = (await withTimeout(rpc(LIST_METHOD, {}, resourcesOutput), this.timeout)).resources;
      } catch (cause) {
        error = `Account Pooler: ${cleanMessage(cause)}`;
        await storage.setPoolIndex({ polledAt: now, pollError: error, accounts: previous?.accounts ?? [] });
        return;
      }
      const targets = new Map<string, { resourceId: string; providerId: string; accountId: string }>();
      for (const r of listed) {
        const accountId = poolAccountId(r.id);
        if (targets.size < MAX_POOL_ACCOUNTS && !targets.has(accountId)) targets.set(accountId, { resourceId: r.id, providerId: r.providerId, accountId });
      }
      const list = [...targets.values()];
      const results = await Promise.all(list.map((t) => this.fetch(t, fresh, now)));
      const accounts: PoolEntry[] = list.map(({ accountId, providerId }) => ({ accountId, providerId }));
      // One account's failure stays on its own row; the poll fails only when every account failed.
      const failed = results.filter((r) => r !== null);
      error = list.length > 0 && failed.length === list.length ? failed[0]! : null;
      await storage.setPoolIndex({ polledAt: now, pollError: error, accounts });
      const kept = new Set(accounts.map((a) => a.accountId));
      for (const gone of previous?.accounts ?? []) {
        if (!kept.has(gone.accountId)) await storage.removeHost(poolScope(gone.accountId));
      }
    } catch (cause) {
      error = cleanMessage(cause);
    } finally {
      this.failures = error === null ? 0 : this.failures + 1;
      this.warn(error);
      this.deps.invalidate();
    }
  }

  private get timeout(): number {
    return this.deps.accountTimeoutMs ?? ACCOUNT_TIMEOUT_MS;
  }

  /** Reads and stores one account; returns its error text, or null. */
  private async fetch(
    t: { resourceId: string; providerId: string; accountId: string },
    fresh: boolean,
    now: number,
  ): Promise<string | null> {
    const { rpc, storage } = this.deps;
    const scope = poolScope(t.accountId);
    let previous: StoredLatest;
    try {
      previous = await storage.latest(scope);
    } catch (cause) {
      return cleanMessage(cause);
    }
    let latest: StoredLatest;
    let error: string | null = null;
    try {
      const answer = await withTimeout(rpc(GET_METHOD, { resourceId: t.resourceId, refresh: fresh }, resourceOutput), this.timeout);
      // bb's cached reading is measured when bb took it; a clock ahead of ours counts as now.
      const at = typeof answer.observedAt === "number" ? Math.min(answer.observedAt, now) : now;
      const applied = await applyAnswer(storage, previous, { [t.providerId]: poolUsage(answer.usage) }, at, scope);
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
      return cleanMessage(cause);
    }
    return error;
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
  const position: PoolPosition = setting;
  const index = await storage.poolIndex();
  if (index === null) return { position, polledAt: null, pollError: null, accounts: [] };
  const counts = new Map<string, number>();
  for (const a of index.accounts) counts.set(a.providerId, (counts.get(a.providerId) ?? 0) + 1);
  const numbers = new Map<string, number>();
  const accounts: PoolAccount[] = [];
  for (const a of index.accounts) {
    const latest = await storage.latest(poolScope(a.accountId)).catch(() => EMPTY_LATEST);
    const number = (numbers.get(a.providerId) ?? 0) + 1;
    numbers.set(a.providerId, number);
    const stored = latest.providers.find((p) => p.providerId === a.providerId);
    const base = { accountId: a.accountId, number, count: counts.get(a.providerId) ?? 1 };
    if (stored === undefined) {
      accounts.push({
        ...base,
        providerId: a.providerId,
        status: "error",
        message: latest.pollError ?? "Not read yet",
        planLabel: null,
        planMultiplier: null,
        checkedAt: latest.polledAt ?? index.polledAt ?? now,
        measuredAt: null,
        windows: [],
      });
      continue;
    }
    const { open: _open, sharedWith: _shared, ...provider } = stored;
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
      planMultiplier: provider.planMultiplier ?? null,
      windows: provider.windows.map((w) =>
        stale || (w.resetsAt !== null && w.resetsAt <= now) ? { ...w, forecast: null, pace: null } : { ...w, pace: w.pace ?? null },
      ),
    });
  }
  return { position, polledAt: index.polledAt, pollError: index.pollError, accounts };
}
