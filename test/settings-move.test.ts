// The settings of before 0.4.88 move to the merged ones once: the mapping, and
// server.ts through the fake host with old values in bb's store.

import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { describe, expect, it, vi } from "vitest";
import plugin from "../server";
import { RELOAD_DELAY_MS } from "../src/server/form-language";
import { moved } from "../src/server/settings-move";

const settle = (ms = RELOAD_DELAY_MS + 20) => new Promise((r) => setTimeout(r, ms));

describe("moved", () => {
  it("leaves the defaults for someone who changed nothing", () => {
    expect(moved({})).toEqual({
      settings: { floatWidget: "off", apiCost: "header", limitPushes: "all", pollEvery: "auto", autoCompact: "off" },
      cardStyle: "rows",
    });
  });

  it.each([
    ["the widget's style only while it is on", { showFloat: true, floatStyle: "lines" }, { floatWidget: "lines" }],
    ["big numbers, the old default style", { showFloat: true }, { floatWidget: "big" }],
    ["a style of a widget that was off", { showFloat: false, floatStyle: "lines" }, { floatWidget: "off" }],
    ["no prices, so no download", { apiPrices: false, showThreadCost: true }, { apiCost: "off" }],
    ["costs without the header", { showThreadCost: false }, { apiCost: "home" }],
    ["pushes off", { limitNotifyEnabled: false }, { limitPushes: "off" }],
    ["neither of the extra pushes", { limitNotifyPace: false, limitNotifyReset: false }, { limitPushes: "low" }],
    ["one extra push off: the other one is not worth turning it on", { limitNotifyPace: false }, { limitPushes: "low" }],
    ["the same for the reset push", { limitNotifyReset: false }, { limitPushes: "low" }],
    ["3 minutes, slower when idle", { pollIntervalMinutes: 3, pollSlowWhenIdle: true }, { pollEvery: "auto" }],
    ["10 minutes, which idling did not change", { pollIntervalMinutes: 10 }, { pollEvery: "10" }],
    ["a fixed interval", { pollIntervalMinutes: 1, pollSlowWhenIdle: false }, { pollEvery: "1" }],
    ["the nearest fixed interval, the shorter one on a tie", { pollIntervalMinutes: 2, pollSlowWhenIdle: false }, { pollEvery: "1" }],
    ["the nearest fixed interval", { pollIntervalMinutes: 5, pollSlowWhenIdle: false }, { pollEvery: "3" }],
    ["auto-compact on", { autoCompactEnabled: true }, { autoCompact: "idle" }],
    ["auto-compact before the cache ends", { autoCompactEnabled: true, autoCompactTiming: "cache" }, { autoCompact: "cache" }],
    ["a timing of auto-compact that was off", { autoCompactTiming: "cache" }, { autoCompact: "off" }],
  ])("%s", (_name, old, expected) => {
    expect(moved(old).settings).toMatchObject(expected);
  });
});

describe("server.ts moves the settings", () => {
  const KEEP = { autoCompactEnabled: true, autoCompactTiming: "cache", apiPrices: false, limitNotifyPercent: 80, cardStyle: "big" };

  async function start(settings: Record<string, string | number | boolean>, used: boolean) {
    const reload = vi.fn(async () => ({ ok: true, plugins: [] }));
    const { bb, harness } = createFakePluginHost({
      pluginId: "usage-forecast",
      settings,
      sdk: { subscribe: (() => () => undefined) as never, plugins: { reload } as never },
    });
    if (used) await bb.storage.kv.set("limits:latest", { polledAt: null, pollError: null, providers: [] });
    return { bb, harness, reload };
  }

  /** Runs one load and gives the names of the settings its form lists. */
  async function load(run: (factory: (b: Parameters<typeof plugin>[0]) => Promise<void>) => Promise<unknown>) {
    let names: string[] = [];
    let read = async (): Promise<Record<string, unknown>> => ({});
    await run(async (b) => {
      const define = vi.spyOn(b.settings, "define");
      await plugin(b);
      names = define.mock.calls.flatMap(([defs]) => Object.keys(defs));
      read = async () => (await define.mock.results[0]!.value.get()) as Record<string, unknown>;
    });
    return { names, values: await read() };
  }

  it("once, keeps what is not merged, and reloads into a form without the old ones", async () => {
    const { bb, harness, reload } = await start(KEEP, true);
    const first = await load((f) => f(bb));
    expect(first.values).toMatchObject({ autoCompact: "cache", apiCost: "off", limitNotifyPercent: 80, floatWidget: "off", limitPushes: "all" });
    expect(first.names).toContain("autoCompactTiming");
    expect(await harness.callRpc("snapshot", null)).toMatchObject({ cardStyle: "big" });
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);

    let next = harness;
    const second = await load(async (f) => {
      next = (await harness.lifecycle.reload(f)).harness;
    });
    expect(second.names).toHaveLength(19);
    expect(second.names).not.toContain("autoCompactTiming");
    expect(second.values).toMatchObject({ autoCompact: "cache", apiCost: "off" });
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);

    // A later choice stands: the old values are not read again.
    await next.setSettings({ autoCompact: "off" });
    const third = await load(async (f) => {
      next = (await next.lifecycle.reload(f)).harness;
    });
    expect(third.values).toMatchObject({ autoCompact: "off", apiCost: "off" });
    await next.lifecycle.dispose();
  });

  it("does nothing on a new install", async () => {
    const { bb, harness, reload } = await start({}, false);
    expect((await load((f) => f(bb))).names).toHaveLength(19);
    await settle();
    expect(reload).not.toHaveBeenCalled();
    await harness.lifecycle.dispose();
  });
});
