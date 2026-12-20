import { describe, expect, it } from "vitest";
import { COMPACT_TIMING } from "../src/shared/setting-enums";
import { CACHE_LEAD_MS, cachePlan, readCacheLife } from "../src/shared/compact-timing";

const HOUR = 3_600_000;

describe("compact timing", () => {
  it("parses the setting with idle as the default", () => {
    expect(COMPACT_TIMING.parse("cache")).toBe("cache");
    expect(COMPACT_TIMING.parse("idle")).toBe("idle");
    expect(COMPACT_TIMING.parse("soon")).toBe("idle");
    expect(COMPACT_TIMING.parse(undefined)).toBe("idle");
  });

  it("reads the cache lifetime of a Claude Code token usage row", () => {
    const row = { seq: 5, createdAt: 1000, data: { tokenUsage: { total: {}, promptCacheTtlMs: HOUR } } };
    expect(readCacheLife(row)).toEqual({ at: 1000, ttlMs: HOUR });
  });

  it("has no lifetime for a Codex row, a bad value or no row", () => {
    expect(readCacheLife({ createdAt: 1000, data: { tokenUsage: { total: {} } } })).toBeNull();
    expect(readCacheLife({ createdAt: 1000, data: { tokenUsage: { promptCacheTtlMs: 0 } } })).toBeNull();
    expect(readCacheLife({ createdAt: "x", data: { tokenUsage: { promptCacheTtlMs: HOUR } } })).toBeNull();
    expect(readCacheLife(undefined)).toBeNull();
    expect(readCacheLife(null)).toBeNull();
  });

  it("plans the compact the lead before the expiry, never before the turn ended", () => {
    expect(cachePlan({ at: 0, ttlMs: HOUR })).toEqual({ runAt: HOUR - CACHE_LEAD_MS, expiresAt: HOUR });
    expect(cachePlan({ at: 100, ttlMs: 60_000 })).toEqual({ runAt: 100, expiresAt: 60_100 });
  });
});
