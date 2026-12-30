import { describe, expect, it } from "vitest";
import { Poller } from "../src/server/poller";
import { HOUR_MS, windowKey } from "../src/shared/windows";
import { claudeLimits, Clock, hostsUnknown, makeStorage, MIN, NOW } from "./helpers";

describe("account switch on a host", () => {
  it("stores no closed window when another account's window replaces the open one and back", async () => {
    const clock = new Clock();
    const storage = makeStorage();
    // Account A: the session resets in 4 hours. Account B: in 1 hour.
    let answer = claudeLimits(70, 10, NOW + 4 * HOUR_MS);
    const poller = new Poller({ usageLimits: async () => answer, storage, intervalMinutes: async () => 2, invalidate: () => {}, now: clock.now, ...hostsUnknown });
    await poller.poll();
    clock.advance(10 * MIN);
    answer = claudeLimits(20, 10, NOW + HOUR_MS);
    await poller.poll();
    clock.advance(10 * MIN);
    answer = claudeLimits(72, 10, NOW + 4 * HOUR_MS);
    await poller.poll();
    expect(await storage.closedWindows(windowKey("claude-code", "Current session"))).toEqual([]);
    // A's window is tracked again; its peak is the provider's own running total.
    const latest = await storage.latest();
    expect(latest.providers[0]!.open["Current session"]!.peakUsedPercent).toBe(72);
  });
});
