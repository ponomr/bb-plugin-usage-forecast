// The hint for a used-up limit: which other providers of the thread's source
// have quota to spare. It only informs; nothing here switches a provider or an
// account. The verdict and the order are `headroom`'s (`src/shared/headroom.ts`),
// asked about current numbers only: old ones, and those of a source that does
// not tell when it took them, are left out and said to be.
//
// A provider bb's Account Pooler serves is judged by the account a new chat
// would get (`newChats`), not by the one the widgets show.
//
// Only windows of all models count, on both sides: a thread's state does not
// name its model, so a used-up family window ("Fable") may not concern it.
//
// Pure: no SDK, no React, no clock.

import { POOL_PROVIDERS, type LimitsSnapshot, type LimitWindow, type PoolAccount, type PoolLimits, type ProviderLimits } from "../shared/contract";
import { hostName } from "../shared/accounts";
import { providerHeadroom, STALE_AFTER_MS } from "../shared/headroom";
import { isHidden } from "../shared/hidden-providers";
import { hostStale, threadHost } from "./model";
import { isPoolAccount, sourceHosts } from "./pool";

const MAX_CANDIDATES = 2;

export interface QuotaCandidate {
  providerId: string;
  /** The numbers are a pool account's: the one new chats get, the tightest when there are several. */
  pool: boolean;
  /** The tightest window: the percent and the reset are both its own. */
  label: string;
  usedPercent: number;
  resetsAt: number | null;
}

export interface QuotaHint {
  /** The thread's provider, whose limit is used up. */
  providerId: string;
  /** The used-up limit is a pool account's; the open chat may run on another. */
  pool: boolean;
  /** When every used-up window has reset, or null when one gives no time. */
  availableAt: number | null;
  /** The thread's host, or null while its name is not known. */
  host: string | null;
  /** The freest first, at most two. */
  candidates: QuotaCandidate[];
  /**
   * Why a provider that may have quota is not among the candidates: its
   * numbers are not current, or the pool does not tell which account a new chat
   * gets. Null when none was left out so.
   */
  leftOut: "stale" | "unpicked" | null;
}

/** A window of all models: no model tag, and no group before a colon ("Gemini Models: Weekly Limit"). */
const general = (w: LimitWindow) => !w.model && !w.label.includes(":");
const ahead = (w: LimitWindow, now: number) => w.resetsAt === null || w.resetsAt > now;

/**
 * With the pool first, whether the widgets show the thread's provider by
 * another account, or by the host's own sign-in, because the pool's account
 * for new chats did not answer (`poolReps`, `sourceHosts`).
 */
function standsIn(own: ProviderLimits, pool: LimitsSnapshot["pool"]): boolean {
  if (pool?.position !== "first") return false;
  const accounts = pool.accounts.filter((a) => a.providerId === own.providerId);
  if (!isPoolAccount(own)) return accounts.length > 0;
  return own.picked !== true && accounts.some((a) => a.picked === true);
}

/**
 * Whose numbers a new chat of a provider goes by: the host's own sign-in, or
 * the pool accounts it can start on, wherever the pool's tab stands. Else why
 * that is not known: the pool was not read lately, or it does not tell. `none`:
 * the pool serves it and has no quota.
 */
function newChatSource(pool: LimitsSnapshot["pool"], providerId: string, now: number): "host" | "none" | PoolAccount[] | "stale" | "unpicked" {
  if (!pool || !(Object.values(POOL_PROVIDERS) as string[]).includes(providerId)) return "host";
  const unread = pool.newChats === undefined && pool.pollError !== null;
  if (unread || pool.polledAt === null || now - pool.polledAt > STALE_AFTER_MS) return "stale";
  const route = pool.newChats?.[providerId] ?? "unknown";
  if (typeof route === "string") return route === "unknown" ? "unpicked" : route;
  const accounts = pool.accounts.filter((a) => a.providerId === providerId && route.includes(a.accountId));
  return accounts.length === route.length ? accounts : "unpicked";
}

/** The tightest of a provider's pool accounts: a new chat can start on any of them. */
function tightest(accounts: PoolAccount[], snapshot: LimitsSnapshot, pool: PoolLimits, now: number): PoolAccount {
  const last = providerHeadroom({ ...snapshot, hosts: [], pool: { ...pool, accounts } }, now).at(-1);
  return accounts.find((a) => a.number === last?.pool?.number) ?? accounts[0]!;
}

/** Null unless the thread's own provider has, by a current reading, used up a window of all models. */
export function quotaHint(
  snapshot: LimitsSnapshot | undefined,
  thread: { providerId: string | null; hostId: string | null } | undefined,
  now: number,
  hidden: readonly string[] = [],
): QuotaHint | null {
  if (snapshot === undefined || thread === undefined || thread.providerId === null) return null;
  const host = threadHost(sourceHosts(snapshot, now), thread.hostId);
  if (typeof host === "string" || hostStale(host)) return null;

  const poolRead = (snapshot.pool?.pollError ?? null) === null;
  const current = (p: ProviderLimits) =>
    p.status === "ok" && p.observedAt != null && now - p.observedAt <= STALE_AFTER_MS && (poolRead || !isPoolAccount(p));

  // The host's own list: a chat needs the provider there, in the pool or not.
  const local = threadHost(snapshot.hosts, thread.hostId);
  const here = typeof local === "string" ? [] : local.providers;
  // With the pool first the widgets can show an account that serves no chat.
  const onHost = newChatSource(snapshot.pool, thread.providerId, now) === "host";
  const own = (onHost ? here : host.providers).find((p) => p.providerId === thread.providerId);
  if (own === undefined || !current(own) || (!onHost && standsIn(own, snapshot.pool))) return null;
  const hit = own.windows.filter((w) => general(w) && w.usedPercent >= 100 && ahead(w, now));
  if (hit.length === 0) return null;
  const resets = hit.map((w) => w.resetsAt).filter((at): at is number => at !== null);

  const missing = new Set<"stale" | "unpicked">();
  const known = new Map<string, ProviderLimits>();
  for (const p of here) {
    if (p.providerId === own.providerId || isHidden(hidden, p.providerId) || p.status === "not_installed") continue;
    const source = newChatSource(snapshot.pool, p.providerId, now);
    if (source === "stale" || source === "unpicked") {
      missing.add(source);
      continue;
    }
    if (source === "none") continue;
    const pooled = source !== "host";
    if (!pooled) {
      // Not signed in here, or no limits to read: nothing is missing.
      if (p.status === "unauthenticated") continue;
      if (!p.windows.some(general) && (p.status === "ok" || p.windows.length > 0)) continue;
    }
    // After a window's reset its percent belongs to the finished window.
    const usable = (a: ProviderLimits) => current(a) && (!pooled || a.windows.length > 0) && a.windows.every((w) => ahead(w, now));
    const accounts = (pooled ? source : [p]).map((a) => ({ ...a, windows: a.windows.filter(general) }));
    if (!accounts.every(usable)) missing.add("stale");
    else known.set(p.providerId, pooled ? tightest(accounts as PoolAccount[], snapshot, snapshot.pool!, now) : accounts[0]!);
  }

  const candidates: QuotaCandidate[] = [];
  const ranked = providerHeadroom({ ...snapshot, hosts: [{ ...host, providers: [...known.values()] }], pool: null }, now);
  for (const { providerId, verdict, worstWindow } of ranked) {
    if (verdict !== "headroom" || worstWindow === null) continue;
    const p = known.get(providerId)!;
    candidates.push({ providerId, pool: isPoolAccount(p), label: worstWindow.label, usedPercent: worstWindow.usedPercent, resetsAt: worstWindow.resetsAt });
  }

  return {
    providerId: own.providerId,
    pool: isPoolAccount(own),
    availableAt: resets.length === hit.length ? Math.max(...resets) : null,
    host: hostName(host) || null,
    candidates: candidates.slice(0, MAX_CANDIDATES),
    leftOut: missing.has("stale") ? "stale" : missing.has("unpicked") ? "unpicked" : null,
  };
}
