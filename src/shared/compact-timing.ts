// When auto-compact runs once a thread at its threshold goes idle.
//
// `idle` compacts at once. `cache` waits until shortly before the provider's
// prompt cache expires: a user who comes back within the cache lifetime keeps
// the full context on a warm cache, and one who does not gets a compact that
// still reads cached tokens. Past the expiry the compact is skipped, as it
// would re-read the whole context at the uncached price. The lifetime comes
// from the thread's last `thread/tokenUsage/updated` event
// (`tokenUsage.promptCacheTtlMs`, Claude Code: 3 600 000, checked 2026-12-19);
// a provider that reports none (Codex) compacts at once, as with `idle`.

import { oneOf } from "./language";

export const COMPACT_TIMINGS = ["idle", "cache"] as const;
export type CompactTiming = (typeof COMPACT_TIMINGS)[number];
export const DEFAULT_COMPACT_TIMING: CompactTiming = "idle";

export const parseCompactTiming = (value: unknown): CompactTiming => oneOf(COMPACT_TIMINGS, value, DEFAULT_COMPACT_TIMING);

/** How long before the cache expires the planned compact runs; a compact turn takes seconds. */
export const CACHE_LEAD_MS = 3 * 60_000;

/** The end of the thread's last turn and its cache lifetime. */
export interface CacheLife {
  /** Epoch ms of the token usage event, written at the end of the turn. */
  at: number;
  ttlMs: number;
}

/** The cache lifetime from a `thread/tokenUsage/updated` row, or null when the provider reports none. */
export function readCacheLife(row: unknown): CacheLife | null {
  const r = row as { createdAt?: unknown; data?: { tokenUsage?: { promptCacheTtlMs?: unknown } } } | null;
  const at = r?.createdAt;
  const ttl = r?.data?.tokenUsage?.promptCacheTtlMs;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  if (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl <= 0) return null;
  return { at, ttlMs: ttl };
}

/** When the planned compact runs and when the cache expires. */
export function cachePlan(life: CacheLife, leadMs = CACHE_LEAD_MS): { runAt: number; expiresAt: number } {
  const expiresAt = life.at + life.ttlMs;
  return { runAt: Math.max(life.at, expiresAt - leadMs), expiresAt };
}
