// bb's Account Pooler in the app: the pool's card tab and, with the
// `accountPool` setting on `first`, the compact widgets' source. Each
// provider is drawn from the account the pool gives new chats (`picked`) or,
// when it names none or several, the freest of them (`poolReps`).
//
// Pure: no SDK, no React.

import type { HostLimits, LimitsSnapshot, PoolAccount, PoolLimits, ProviderLimits } from "../shared/contract";
import { STALE_AFTER_MS } from "../shared/headroom";

/** The pool's tab id; host ids never contain "~". */
export const POOL_GROUP_ID = "~pool";

export function isPoolAccount(p: ProviderLimits): p is PoolAccount {
  return "accountId" in p;
}

/** When a pool account's numbers are not current, the time they were measured; else null. */
export function poolStaleAt(account: PoolAccount, now: number): number | null {
  if (account.status === "ok" && account.measuredAt !== null && now - account.measuredAt <= STALE_AFTER_MS) return null;
  return account.measuredAt ?? account.checkedAt;
}

/** The highest used percent of the windows that have not reset; 0 without any. */
function usedNow(account: PoolAccount, now: number): number {
  const current = account.windows.filter((w) => w.resetsAt === null || w.resetsAt > now);
  return current.length === 0 ? 0 : Math.max(...current.map((w) => w.usedPercent));
}

/**
 * Per provider, the account the widgets show: one the pool gives new chats
 * before the others, then current numbers before old ones, then the lowest
 * used percent of its tightest window, then the newest reading. Only accounts
 * that answered `ok` with windows count. In pool order of the providers.
 */
export function poolReps(pool: PoolLimits | null | undefined, now: number): PoolAccount[] {
  const best = new Map<string, PoolAccount>();
  for (const a of pool?.accounts ?? []) {
    if (a.status !== "ok" || a.windows.length === 0) continue;
    const held = best.get(a.providerId);
    if (held === undefined) {
      best.set(a.providerId, a);
      continue;
    }
    const picked = (x: PoolAccount) => (x.picked === true ? 0 : 1);
    const fresh = (x: PoolAccount) => (poolStaleAt(x, now) === null ? 0 : 1);
    const order =
      picked(a) - picked(held) ||
      fresh(a) - fresh(held) ||
      usedNow(a, now) - usedNow(held, now) ||
      (held.measuredAt ?? -Infinity) - (a.measuredAt ?? -Infinity);
    if (order < 0) best.set(a.providerId, a);
  }
  return [...best.values()];
}

/**
 * The hosts the compact widgets (band, header, sidebar ring, floating
 * widget) draw from. With the pool first, each provider the pool has is
 * drawn from its freest pool account on every host that can be read, added
 * where the host lacks it; the account is shared by those hosts
 * (`sharedWith`), so it counts once. Otherwise the hosts as they are.
 */
export function sourceHosts(snapshot: LimitsSnapshot, now: number): readonly HostLimits[] {
  const pool = snapshot.pool;
  if (pool?.position !== "first") return snapshot.hosts;
  const reps = poolReps(pool, now);
  if (reps.length === 0) return snapshot.hosts;
  const readable = snapshot.hosts.filter((h) => h.connected && h.pollError === null);
  // With no host readable the pool still stands in on every host.
  const carriers = new Set(readable.length > 0 ? readable : snapshot.hosts);
  const ids = [...carriers].map((h) => h.hostId).filter((id): id is string => id !== null);
  return snapshot.hosts.map((h) => {
    if (!carriers.has(h)) return h;
    const others = ids.filter((id) => id !== h.hostId);
    const share = (rep: PoolAccount): PoolAccount => {
      const { sharedWith: _shared, ...rest } = rep;
      return others.length > 0 ? { ...rest, sharedWith: others } : rest;
    };
    const providers: ProviderLimits[] = h.providers.map((p) => {
      const rep = reps.find((r) => r.providerId === p.providerId);
      return rep === undefined ? p : share(rep);
    });
    for (const rep of reps) if (!providers.some((p) => p.providerId === rep.providerId)) providers.push(share(rep));
    return { ...h, providers };
  });
}
