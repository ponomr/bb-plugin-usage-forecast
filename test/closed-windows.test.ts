import { describe, expect, it } from "vitest";
import { Poller } from "../src/server/poller";
import type { StoredLatest } from "../src/server/storage";
import { EARLY_RESET_MARGIN_MS, fullWindows, type ClosedWindow } from "../src/shared/forecast";
import { HOUR_MS, windowKey } from "../src/shared/windows";
import { claudeLimits, Clock, makeStorage, NOW } from "./helpers";

const MINUTE = 60_000;
const DAY = 24 * HOUR_MS;
const WEEK = 7 * DAY;
const week = (start: number, peak: number): ClosedWindow => ({ startedAt: start, resetAt: start + WEEK, peakUsedPercent: peak });

describe("fullWindows", () => {
  it("keeps windows that follow one another", () => {
    const list = [week(NOW - 3 * WEEK, 80), week(NOW - 2 * WEEK, 90)];
    expect(fullWindows(list, NOW - WEEK, NOW)).toEqual(list);
  });

  it("drops a window the next one started inside (it ended early)", () => {
    const cut = week(NOW - 3 * WEEK, 91);
    const next = week(NOW - 3 * WEEK + 5 * DAY, 68);
    expect(fullWindows([cut, next], null, NOW)).toEqual([next]);
  });

  it("drops the last window when the open one started inside it", () => {
    const cut = week(NOW - WEEK - DAY, 11);
    expect(fullWindows([cut], NOW - 2 * DAY, NOW)).toEqual([]);
    // Without the open window's start there is nothing to compare with.
    expect(fullWindows([cut], null, NOW)).toEqual([cut]);
  });

  it("drops a window whose reset is still ahead", () => {
    const ahead = week(NOW - 2 * DAY, 82);
    expect(fullWindows([ahead], null, NOW)).toEqual([]);
  });

  it("tolerates resets a few minutes apart", () => {
    const first = week(NOW - 2 * WEEK, 84);
    const second = week(NOW - WEEK - MINUTE, 90);
    expect(fullWindows([first, second], null, NOW)).toEqual([first, second]);
    const late = week(NOW - WEEK - EARLY_RESET_MARGIN_MS - MINUTE, 90);
    expect(fullWindows([first, late], null, NOW)).toEqual([late]);
  });
});

function latestWith(providerId: string, label: string, resetsAt: number, durationMs: number): StoredLatest {
  return {
    polledAt: NOW,
    pollError: null,
    providers: [
      {
        providerId,
        status: "ok",
        message: null,
        planLabel: null,
        planMultiplier: null,
        checkedAt: NOW,
        measuredAt: NOW,
        windows: [{ label, usedPercent: 10, resetsAt, model: null, cost: null, durationMs, forecast: null, pace: null }],
        open: {},
      },
    ],
  } as unknown as StoredLatest;
}

describe("dropEarlyClosedWindows", () => {
  it("cleans legacy and host keys once, checking the last window against the open one", async () => {
    const storage = makeStorage();
    const key = windowKey("codex", "Weekly limit");
    // Legacy host: the last window was cut by the window open now.
    await storage.appendClosedWindow(key, week(NOW - 3 * WEEK, 79));
    await storage.appendClosedWindow(key, week(NOW - 2 * WEEK, 86));
    await storage.appendClosedWindow(key, week(NOW - WEEK, 11));
    await storage.setLatest(latestWith("codex", "Weekly limit", NOW + 5 * DAY, WEEK));
    // Another host: windows of two accounts interleaved, and one reset still ahead.
    await storage.appendClosedWindow(key, week(NOW - 3 * WEEK, 60), "host_b");
    await storage.appendClosedWindow(key, week(NOW - 3 * WEEK + 2 * DAY, 76), "host_b");
    await storage.appendClosedWindow(key, week(NOW - 2 * WEEK + 2 * DAY, 8), "host_b");
    await storage.appendClosedWindow(key, week(NOW - 2 * DAY, 82), "host_b");

    expect(await storage.dropEarlyClosedWindows(NOW)).toBe(3);
    expect((await storage.closedWindows(key)).map((w) => w.peakUsedPercent)).toEqual([79, 86]);
    expect((await storage.closedWindows(key, "host_b")).map((w) => w.peakUsedPercent)).toEqual([76, 8]);

    // Once: a later early window stays for the poller's own check (since 0.4.23 none is stored).
    await storage.appendClosedWindow(key, week(NOW, 50));
    expect(await storage.dropEarlyClosedWindows(NOW)).toBe(0);
    expect(await storage.closedWindows(key)).toHaveLength(3);
  });
});

describe("account switch on a host", () => {
  it("stores no closed window when another account's window replaces the open one and back", async () => {
    const clock = new Clock();
    const storage = makeStorage();
    // Account A: the session resets in 4 hours. Account B: in 1 hour.
    let answer = claudeLimits(70, 10, NOW + 4 * HOUR_MS);
    const poller = new Poller({ usageLimits: async () => answer, storage, intervalMinutes: async () => 2, invalidate: () => {}, now: clock.now });
    await poller.poll();
    clock.advance(10 * MINUTE);
    answer = claudeLimits(20, 10, NOW + HOUR_MS);
    await poller.poll();
    clock.advance(10 * MINUTE);
    answer = claudeLimits(72, 10, NOW + 4 * HOUR_MS);
    await poller.poll();
    expect(await storage.closedWindows(windowKey("claude-code", "Current session"))).toEqual([]);
    // A's window is tracked again; its peak is the provider's own running total.
    const latest = await storage.latest();
    expect(latest.providers[0]!.open["Current session"]!.peakUsedPercent).toBe(72);
  });
});
