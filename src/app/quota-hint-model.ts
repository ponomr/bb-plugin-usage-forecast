// The hint for a used-up limit: which other providers of the thread's source
// have quota to spare. It only informs; nothing here switches a provider or an
// account. The verdict and the order are `headroom`'s (`src/shared/headroom.ts`),
// asked about current numbers only: old ones, and those of a source that does
// not tell when it took them, are left out and said to be.
//
// Only windows of all models count, on both sides: a thread's state does not
// name its model, so a used-up family window ("Fable") may not concern it.
//
// Pure: no SDK, no React, no clock.

import type { LimitsSnapshot, LimitWindow, ProviderLimits } from "../shared/contract";
import { hostName } from "../shared/accounts";
import { providerHeadroom, STALE_AFTER_MS } from "../shared/headroom";
import { isHidden } from "../shared/hidden-providers";
import { hostStale, threadHost } from "./model";
import { isPoolAccount, sourceHosts } from "./pool";

const MAX_CANDIDATES = 2;

export interface QuotaCandidate {
  providerId: string;
  /** The numbers are those of the account bb's Account Pooler gives new chats. */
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
   * numbers are not current, or the pool names no account for new chats. Null
   * when none was left out so.
   */
  leftOut: "stale" | "unpicked" | null;
}

/** A window of all models: no model tag, and no group before a colon ("Gemini Models: Weekly Limit"). */
const general = (w: LimitWindow) => !w.model && !w.label.includes(":");
const ahead = (w: LimitWindow, now: number) => w.resetsAt === null || w.resetsAt > now;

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

  const own = host.providers.find((p) => p.providerId === thread.providerId);
  if (own === undefined || !current(own)) return null;
  const hit = own.windows.filter((w) => general(w) && w.usedPercent >= 100 && ahead(w, now));
  if (hit.length === 0) return null;
  const resets = hit.map((w) => w.resetsAt).filter((at): at is number => at !== null);

  let leftOut: QuotaHint["leftOut"] = null;
  const known = new Map<string, ProviderLimits>();
  for (const p of host.providers) {
    if (p === own || isHidden(hidden, p.providerId)) continue;
    // Not set up here, or no limits to read: nothing is missing.
    if (p.status === "not_installed" || p.status === "unauthenticated") continue;
    const windows = p.windows.filter(general);
    if (windows.length === 0 && (p.status === "ok" || p.windows.length > 0)) continue;
    // After a window's reset its percent belongs to the finished window.
    if (!current(p) || !windows.every((w) => ahead(w, now))) leftOut = "stale";
    else known.set(p.providerId, { ...p, windows });
  }

  const candidates: QuotaCandidate[] = [];
  const ranked = providerHeadroom({ ...snapshot, hosts: [{ ...host, providers: [...known.values()] }], pool: null }, now);
  for (const { providerId, verdict, worstWindow } of ranked) {
    if (verdict !== "headroom" || worstWindow === null) continue;
    const p = known.get(providerId)!;
    const pool = isPoolAccount(p);
    if (pool && p.picked !== true) {
      leftOut ??= "unpicked";
      continue;
    }
    candidates.push({ providerId, pool, label: worstWindow.label, usedPercent: worstWindow.usedPercent, resetsAt: worstWindow.resetsAt });
  }

  return {
    providerId: own.providerId,
    pool: isPoolAccount(own),
    availableAt: resets.length === hit.length ? Math.max(...resets) : null,
    host: hostName(host) || null,
    candidates: candidates.slice(0, MAX_CANDIDATES),
    leftOut,
  };
}
