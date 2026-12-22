import { describe, expect, it } from "vitest";
import { LimitNotifier, type NotifyAccount, type PushMessage } from "../src/server/limit-notifier";
import type { StoredProvider } from "../src/server/storage";
import type { PluginSettings } from "../src/server/threads";
import { HOUR_MS } from "../src/shared/windows";
import { makeStorage, NOW, settingsOf } from "./helpers";

function provider(windows: { label: string; usedPercent: number; resetsAt: number | null }[], status: StoredProvider["status"] = "ok"): StoredProvider {
  return {
    providerId: "claude-code",
    status,
    message: null,
    planLabel: null,
    planMultiplier: null,
    checkedAt: NOW,
    measuredAt: NOW,
    windows: windows.map((w) => ({ ...w, model: null, cost: null, durationMs: 5 * HOUR_MS, forecast: null, pace: null })),
    open: {},
  };
}

const session = (usedPercent: number, resetsAt: number | null = NOW + 2 * HOUR_MS) =>
  provider([{ label: "Current session", usedPercent, resetsAt }]);

function setup(over: Partial<PluginSettings> = {}, send?: (m: PushMessage) => Promise<readonly string[]>) {
  const sent: PushMessage[] = [];
  const logs: string[] = [];
  const storage = makeStorage();
  const notifier = new LimitNotifier({
    storage,
    settings: settingsOf(over),
    send:
      send ??
      (async (m) => {
        sent.push(m);
        return ["mobile"];
      }),
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(`warn: ${m}`) },
  });
  return { notifier, sent, logs, storage };
}

describe("limit push notifications", () => {
  it("pushes once when a window crosses the threshold", async () => {
    const { notifier, sent } = setup();
    await notifier.check([session(85)], NOW);
    expect(sent).toEqual([]);
    await notifier.check([session(91)], NOW);
    await notifier.check([session(95)], NOW + 60_000);
    expect(sent).toEqual([{ title: "Claude Code: 5 Hour limit at 91%", body: "The limit resets in 2h." }]);
  });

  it("pushes again when the window runs out, then stays quiet", async () => {
    const { notifier, sent } = setup();
    await notifier.check([session(92)], NOW);
    await notifier.check([session(100)], NOW);
    await notifier.check([session(100)], NOW);
    expect(sent.map((m) => m.title)).toEqual(["Claude Code: 5 Hour limit at 92%", "Claude Code: 5 Hour limit reached"]);
  });

  it("re-arms in a new window period", async () => {
    const { notifier, sent } = setup();
    await notifier.check([session(95)], NOW);
    // The next period starts with a high reading (no low poll in between).
    await notifier.check([session(93, NOW + 7 * HOUR_MS)], NOW + 3 * HOUR_MS);
    expect(sent).toHaveLength(2);
  });

  it("re-arms when the fill drops below the threshold", async () => {
    const { notifier, sent } = setup();
    await notifier.check([session(95, null)], NOW);
    await notifier.check([session(10, null)], NOW);
    await notifier.check([session(95, null)], NOW);
    expect(sent).toHaveLength(2);
  });

  it("remembers what was sent across restarts", async () => {
    const first = setup();
    await first.notifier.check([session(95)], NOW);
    const again = new LimitNotifier({
      storage: first.storage,
      settings: settingsOf(),
      send: async () => {
        throw new Error("must not send");
      },
      log: { info: () => {}, warn: () => {} },
    });
    await again.check([session(96)], NOW);
    expect(first.sent).toHaveLength(1);
  });

  it("respects the switch, the threshold, the language and skips stale or failing providers", async () => {
    const off = setup({ limitNotifyEnabled: false });
    await off.notifier.check([session(99)], NOW);
    expect(off.sent).toEqual([]);

    const ru = setup({ limitNotifyPercent: 60, language: "ru" });
    await ru.notifier.check([session(61)], NOW);
    expect(ru.sent).toEqual([{ title: "Claude Code: лимит «5 часов» — 61%", body: "Лимит: сброс через 2ч." }]);

    const skip = setup();
    await skip.notifier.check([session(99, NOW - 1), provider([{ label: "Weekly limit", usedPercent: 99, resetsAt: null }], "error")], NOW);
    expect(skip.sent).toEqual([]);
  });

  it("logs a failed or undelivered push and does not retry it", async () => {
    let calls = 0;
    const failing = setup({}, async () => {
      calls += 1;
      throw new Error("plugin push-notifications is not running");
    });
    await failing.notifier.check([session(95)], NOW);
    await failing.notifier.check([session(96)], NOW);
    expect(calls).toBe(1);
    expect(failing.logs).toEqual([expect.stringContaining("warn: limit push failed (claude-code Current session threshold)")]);

    const empty = setup({}, async () => []);
    await empty.notifier.check([session(95)], NOW);
    expect(empty.logs).toEqual(["warn: limit push not delivered (claude-code Current session threshold)"]);
  });
});

describe("hidden providers (UF-11)", () => {
  function hiddenSetup(hidden: string[]) {
    const sent: PushMessage[] = [];
    const logs: string[] = [];
    const storage = makeStorage();
    const current = { hidden };
    const base = settingsOf();
    const notifier = new LimitNotifier({
      storage,
      settings: async () => ({ ...(await base()), hiddenProviders: current.hidden }),
      send: async (m) => {
        sent.push(m);
        return ["mobile"];
      },
      log: { info: (m) => logs.push(m), warn: (m) => logs.push(`warn: ${m}`) },
    });
    return { notifier, sent, logs, storage, current };
  }
  const codexSession = (usedPercent: number) => ({ ...session(usedPercent), providerId: "codex" });

  it("sends no push for a hidden provider past the threshold, and sends for the others (AE4)", async () => {
    const { notifier, sent, logs } = hiddenSetup(["codex"]);
    await notifier.check([session(50), codexSession(95)], NOW);
    expect(sent).toEqual([]);
    expect(logs).toEqual(["limit push skipped, provider hidden (codex Current session threshold)"]);
    await notifier.check([session(92), codexSession(95)], NOW + 60_000);
    expect(sent.map((m) => m.title)).toEqual(["Claude Code: 5 Hour limit at 92%"]);
  });

  it("sends nothing late after un-hiding in the same period; the next step sends (R8)", async () => {
    const { notifier, sent, current } = hiddenSetup(["codex"]);
    await notifier.check([codexSession(95)], NOW);
    current.hidden = [];
    await notifier.check([codexSession(96)], NOW + 60_000);
    expect(sent).toEqual([]);
    await notifier.check([codexSession(100)], NOW + 120_000);
    expect(sent.map((m) => m.title)).toEqual(["Codex: 5 Hour limit reached"]);
  });

  it("re-arms a hidden provider below the threshold as usual", async () => {
    const { notifier, sent, current, storage } = hiddenSetup(["codex"]);
    await notifier.check([codexSession(95)], NOW);
    expect(Object.keys(await storage.notified())).toHaveLength(1);
    await notifier.check([codexSession(40)], NOW + 60_000);
    expect(await storage.notified()).toEqual({});
    current.hidden = [];
    await notifier.check([codexSession(93)], NOW + 120_000);
    expect(sent.map((m) => m.title)).toEqual(["Codex: 5 Hour limit at 93%"]);
  });
});

describe("pace and reset pushes", () => {
  /** A 5-hour window at `used` % with its held pace and a current run-out `runOutIn` ms from NOW. */
  const paced = (used: number, pace: "calm" | "short" | "critical", runOutIn: number | null, resetsAt = NOW + 2 * HOUR_MS): StoredProvider => {
    const p = session(used, resetsAt);
    p.windows[0] = {
      ...p.windows[0]!,
      pace,
      forecast: {
        status: "running",
        current: { projectedPercent: runOutIn === null ? 60 : 130, runOutAt: runOutIn === null ? null : NOW + runOutIn },
        learned: null,
        main: "current",
        early: false,
        warning: runOutIn !== null,
      },
    };
    return p;
  };

  it("pushes once when the pace says the window will not last", async () => {
    const { notifier, sent } = setup();
    await notifier.check([paced(50, "short", HOUR_MS)], NOW);
    await notifier.check([paced(55, "critical", HOUR_MS)], NOW + 60_000);
    expect(sent).toEqual([{ title: "Claude Code: 5 Hour limit won't last", body: "At this pace it runs out in 1h, 1h before its reset." }]);
  });

  it("still pushes at the threshold after a pace push", async () => {
    const { notifier, sent } = setup();
    await notifier.check([paced(50, "short", HOUR_MS)], NOW);
    await notifier.check([paced(91, "short", 10 * 60_000)], NOW);
    expect(sent.map((m) => m.title)).toEqual(["Claude Code: 5 Hour limit won't last", "Claude Code: 5 Hour limit at 91%"]);
  });

  it("does not repeat a pace push when the pace calms and turns again in the same period", async () => {
    const { notifier, sent } = setup();
    await notifier.check([paced(50, "short", HOUR_MS)], NOW);
    await notifier.check([paced(52, "calm", null)], NOW + 30 * 60_000);
    await notifier.check([paced(60, "short", HOUR_MS)], NOW + 40 * 60_000);
    expect(sent).toHaveLength(1);
  });

  it("stays quiet for a run-out less than 15 minutes before the reset, a calm pace or the setting off", async () => {
    const quiet = setup();
    await quiet.notifier.check([paced(50, "short", 2 * HOUR_MS - 10 * 60_000)], NOW);
    await quiet.notifier.check([paced(50, "calm", null)], NOW);
    expect(quiet.sent).toEqual([]);
    const off = setup({ limitNotifyPace: false });
    await off.notifier.check([paced(50, "short", HOUR_MS)], NOW);
    expect(off.sent).toEqual([]);
  });

  it("pushes once when a window that ran out starts its next period", async () => {
    const { notifier, sent } = setup();
    await notifier.check([session(100)], NOW);
    // The reset at NOW + 2h passed; the next period starts at a low reading.
    await notifier.check([session(3, NOW + 7 * HOUR_MS)], NOW + 2 * HOUR_MS + 60_000);
    await notifier.check([session(5, NOW + 7 * HOUR_MS)], NOW + 2 * HOUR_MS + 120_000);
    expect(sent.map((m) => m.title)).toEqual(["Claude Code: 5 Hour limit reached", "Claude Code: 5 Hour limit is back"]);
    expect(sent[1]!.body).toBe("The window has reset.");
  });

  it("pushes the reset after a redeemed credit, before the planned reset", async () => {
    const { notifier, sent } = setup();
    await notifier.check([session(100)], NOW);
    await notifier.check([session(0, NOW + 5 * HOUR_MS)], NOW + 60_000);
    expect(sent.map((m) => m.title).at(-1)).toBe("Claude Code: 5 Hour limit is back");
  });

  it("skips the reset push for a window that only reached the threshold, a late poll or the setting off", async () => {
    const threshold = setup();
    await threshold.notifier.check([session(95)], NOW);
    await threshold.notifier.check([session(3, NOW + 7 * HOUR_MS)], NOW + 2 * HOUR_MS + 60_000);
    expect(threshold.sent).toHaveLength(1);

    const late = setup();
    await late.notifier.check([session(100)], NOW);
    await late.notifier.check([session(3, NOW + 9 * HOUR_MS)], NOW + 4 * HOUR_MS);
    expect(late.sent).toHaveLength(1);

    const off = setup({ limitNotifyReset: false });
    await off.notifier.check([session(100)], NOW);
    await off.notifier.check([session(3, NOW + 7 * HOUR_MS)], NOW + 2 * HOUR_MS + 60_000);
    expect(off.sent).toHaveLength(1);
  });

  it("writes the Russian texts", async () => {
    const { notifier, sent } = setup({ language: "ru" });
    await notifier.check([paced(50, "short", HOUR_MS)], NOW);
    await notifier.check([session(100)], NOW);
    await notifier.check([session(1, NOW + 7 * HOUR_MS)], NOW + 2 * HOUR_MS + 60_000);
    expect(sent.map((m) => m.title)).toEqual([
      "Claude Code: лимит «5 часов» не дотянет до сброса",
      "Claude Code: лимит «5 часов» исчерпан",
      "Claude Code: лимит «5 часов» снова доступен",
    ]);
    expect(sent[0]!.body).toBe("При таком темпе кончится через 1ч, за 1ч до сброса.");
  });
});

describe("limit pushes for pool accounts", () => {
  const codex = (usedPercent: number, resetsAt: number | null = NOW + 2 * HOUR_MS, at = NOW): StoredProvider => ({
    ...session(usedPercent, resetsAt),
    providerId: "codex",
    measuredAt: at,
  });
  const account = (number: number, provider: StoredProvider | null, over: Partial<NotifyAccount> = {}): NotifyAccount => ({
    accountId: `acc${number}`,
    number,
    count: 2,
    picked: false,
    provider,
    ...over,
  });

  it("pushes for the account the pool gives new chats and names it by number only", async () => {
    const { notifier, sent, storage } = setup();
    const accounts = [account(1, codex(95)), account(2, codex(92), { picked: true })];
    await notifier.checkPool(accounts, NOW);
    await notifier.checkPool(accounts, NOW + 60_000);
    expect(sent).toEqual([{ title: "Codex 2 (pool): 5 Hour limit at 92%", body: "The limit resets in 2h." }]);
    expect(Object.keys(await storage.notified())).toEqual(["pool~acc2|codex:Current%20session"]);
  });

  it("pushes for every account or none, by the setting", async () => {
    const accounts = [account(1, codex(95)), account(2, codex(100), { picked: true })];
    const all = setup({ limitNotifyPool: "all" });
    await all.notifier.checkPool(accounts, NOW);
    expect(all.sent.map((m) => m.title)).toEqual(["Codex 1 (pool): 5 Hour limit at 95%", "Codex 2 (pool): 5 Hour limit reached"]);

    const silent: Partial<PluginSettings>[] = [
      { limitNotifyPool: "off" },
      { limitNotifyPool: "all", limitNotifyEnabled: false },
      { limitNotifyPool: "all", hiddenProviders: ["codex"] },
    ];
    for (const over of silent) {
      const quiet = setup(over);
      await quiet.notifier.checkPool(accounts, NOW);
      expect(quiet.sent).toEqual([]);
    }
  });

  it("follows an account it pushed about after the pool moves on from it", async () => {
    const { notifier, sent } = setup();
    await notifier.checkPool([account(1, codex(93), { picked: true, count: 1 })], NOW);
    await notifier.checkPool([account(1, codex(100), { count: 1 })], NOW + 60_000);
    const later = NOW + 2 * HOUR_MS + 60_000;
    await notifier.checkPool([account(1, codex(2, NOW + 7 * HOUR_MS, later), { count: 1 })], later);
    await notifier.checkPool([account(1, codex(95, NOW + 7 * HOUR_MS, later), { count: 1 })], later + 60_000);
    expect(sent.map((m) => m.title)).toEqual([
      "Codex (pool): 5 Hour limit at 93%",
      "Codex (pool): 5 Hour limit reached",
      "Codex (pool): 5 Hour limit is back",
    ]);
  });

  it("skips an account that was not read or whose numbers are old", async () => {
    const { notifier, sent } = setup({ limitNotifyPool: "all" });
    await notifier.checkPool([account(1, null), account(2, codex(95, NOW + 2 * HOUR_MS, NOW - HOUR_MS))], NOW);
    expect(sent).toEqual([]);
  });

  it("keeps host and pool records apart and forgets an account that left the pool", async () => {
    const { notifier, sent, storage } = setup({ limitNotifyPool: "all" });
    // Not awaited one by one: both polls may end together.
    await Promise.all([notifier.check([codex(95)], NOW), notifier.checkPool([account(1, codex(95)), account(2, codex(95))], NOW)]);
    expect(sent).toHaveLength(3);
    expect(Object.keys(await storage.notified()).sort()).toEqual([
      "codex:Current%20session",
      "pool~acc1|codex:Current%20session",
      "pool~acc2|codex:Current%20session",
    ]);
    await notifier.checkPool([account(2, codex(95))], NOW + 60_000);
    expect(Object.keys(await storage.notified()).sort()).toEqual(["codex:Current%20session", "pool~acc2|codex:Current%20session"]);
    expect(sent).toHaveLength(3);
  });

  it("writes the account in Russian", async () => {
    const { notifier, sent } = setup({ language: "ru" });
    await notifier.checkPool([account(2, codex(100), { picked: true })], NOW);
    expect(sent[0]!.title).toBe("Codex 2 (пул): лимит «5 часов» исчерпан");
  });
});
