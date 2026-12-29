// @vitest-environment jsdom
// The hint for a used-up limit (UF-47): one test per situation of the agreed
// mock-up, then the band's line and the limits card.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { quotaHint } from "../src/app/quota-hint-model";
import { SidebarCard } from "../src/app/sidebar-card";
import type { LimitsSnapshot, LimitWindow, PoolAccount, PoolLimits, ProviderLimits } from "../src/shared/contract";
import { DAY_MS, MIN_MS } from "../src/shared/windows";
import { backend, callsTo, GROK, host, provider, render, snapshot, threadState, win } from "./app-fixtures";

const NOW = Date.now();
const OLD = NOW - 46 * MIN_MS;
const five = (used: number, resetMin: number | null, over: Partial<LimitWindow> = {}) =>
  win("Current session", used, { resetsAt: resetMin === null ? null : NOW + resetMin * MIN_MS, ...over });
const week = (used: number, days: number, over: Partial<LimitWindow> = {}) =>
  win("Weekly limit", used, { resetsAt: NOW + days * DAY_MS, durationMs: 7 * DAY_MS, ...over });

// The mock-up's numbers, as the share used.
const claude = (over: Partial<ProviderLimits> = {}, windows = [five(100, 80), week(82, 2)]) => provider("claude-code", windows, over);
const codex = (over: Partial<ProviderLimits> = {}, windows = [five(24, 130), week(42, 3)]) => provider("codex", windows, over);
const grok = (over: Partial<ProviderLimits> = {}, windows = [five(51, 55), week(33, 4)]) => provider("acp-grok", windows, over);
const laptop = () => host("laptop", [claude({}, [five(1, 80)]), provider("acp-laptop", [five(2, 60)])]);

function server(providers: ProviderLimits[], over: Partial<LimitsSnapshot> = {}): LimitsSnapshot {
  return snapshot([], { hosts: [host("server", providers, { name: "Server", primary: true }), laptop()], ...over });
}

function account(over: Partial<PoolAccount> = {}, base = codex({}, [five(29, 160), week(34, 3)])): PoolAccount {
  return { ...base, accountId: "a1", number: 1, count: 1, picked: true, ...over };
}
/** The pool; a new chat starts on its accounts marked `picked`, or on one it does not name; without Claude accounts Claude is on the host. */
const pool = (accounts: PoolAccount[], over: Partial<PoolLimits> = {}): PoolLimits => {
  const picked = (id: string) => {
    const ids = accounts.filter((a) => a.providerId === id && a.picked === true).map((a) => a.accountId);
    return ids.length > 0 ? ids : "unknown";
  };
  const claudes = accounts.some((a) => a.providerId === "claude-code");
  return { position: "first", polledAt: NOW, pollError: null, accounts, newChats: { "claude-code": claudes ? picked("claude-code") : "host", codex: picked("codex") }, ...over };
};

const thread = { providerId: "claude-code", hostId: "server" };
const hintOf = (s: LimitsSnapshot, hidden: string[] = [], of: { providerId: string | null; hostId: string | null } = thread) => quotaHint(s, of, NOW, hidden);
/** The candidates as "provider window used", a pool account's with "pool". */
const offered = (h: ReturnType<typeof hintOf>) => h?.candidates.map((c) => `${c.providerId} ${c.label} ${c.usedPercent}${c.pool ? " pool" : ""}`);

describe("quotaHint, by the mock-up's situations", () => {
  it("5-hour limit used up: up to two providers of the thread's host, each by its tightest window", () => {
    const h = hintOf(server([claude(), codex(), grok()]));
    expect(h).toMatchObject({ providerId: "claude-code", pool: false, host: "Server", availableAt: NOW + 80 * MIN_MS, leftOut: null });
    expect(offered(h)).toEqual(["codex Weekly limit 42", "acp-grok Current session 51"]);
    // The percent and the reset are the same window's.
    expect(h?.candidates.map((c) => c.resetsAt)).toEqual([NOW + 3 * DAY_MS, NOW + 55 * MIN_MS]);
    const third = provider("acp-third", [five(10, 60)]);
    expect(offered(hintOf(server([claude(), codex(), grok(), third])))).toEqual(["acp-third Current session 10", "codex Weekly limit 42"]);
  });

  it("nothing while the limit is not used up: neither a forecast nor a percent rounded to 100 is a used-up limit", () => {
    expect(hintOf(server([claude({}, [five(36, 80), week(82, 2)]), codex()]))).toBeNull();
    const runsOut = win("Current session", 99.9, { pace: "critical", forecast: { status: "running", current: { projectedPercent: 300, runOutAt: NOW + MIN_MS }, learned: null, main: "current", early: false, warning: true } });
    expect(hintOf(server([claude({}, [runsOut]), codex()]))).toBeNull();
  });

  it("old readings and a window whose reset has passed are left out", () => {
    const stale = hintOf(server([claude(), codex({ observedAt: OLD, measuredAt: OLD }), grok({}, [five(51, -1), week(33, 4)])]));
    expect(stale).toMatchObject({ candidates: [], leftOut: "stale" });
    expect(hintOf(server([claude(), codex({ observedAt: OLD }), grok()]))).toMatchObject({ candidates: [{ providerId: "acp-grok" }], leftOut: "stale" });
  });

  it("a read just now does not make the numbers fresh: the source's own time does, and it must tell it", () => {
    for (const observedAt of [OLD, null, undefined]) {
      expect(hintOf(server([claude(), codex({ measuredAt: NOW, observedAt })]))).toMatchObject({ candidates: [], leftOut: "stale" });
      // Nor is the thread's own limit called used up by such numbers.
      expect(hintOf(server([claude({ measuredAt: NOW, observedAt }), codex()]))).toBeNull();
    }
  });

  it("a used-up limit whose reset has passed waits for a new reading", () => {
    expect(hintOf(server([claude({}, [five(100, -1), week(82, 2)]), codex()]))).toBeNull();
  });

  it("nothing while the thread's host or its provider cannot be read", () => {
    const offline = server([claude(), codex()]);
    offline.hosts[0]!.connected = false;
    expect(hintOf(offline)).toBeNull();
    const failed = server([claude(), codex()]);
    failed.hosts[0]!.pollError = "down";
    expect(hintOf(failed)).toBeNull();
    expect(hintOf(server([claude({ status: "error", message: "down" }), codex()]))).toBeNull();
  });

  it("a hidden provider is left out without a word; the thread's own still starts the hint", () => {
    const hidden = ["claude-code", "codex"];
    const h = hintOf(server([claude(), codex(), grok()]), hidden);
    expect(offered(h)).toEqual(["acp-grok Current session 51"]);
    expect(h?.leftOut).toBeNull();
    expect(hintOf(server([claude(), codex({ observedAt: OLD })]), hidden)).toMatchObject({ candidates: [], leftOut: null });
  });

  it("by current data none has quota: used up, or on course to run out", () => {
    const tight = grok({}, [five(93, 55), week(33, 4)]);
    expect(hintOf(server([claude(), codex({}, [five(24, 130), week(100, 3)]), tight]))).toMatchObject({ candidates: [], leftOut: null });
    // A provider that is not set up here has no numbers to miss.
    expect(hintOf(server([claude(), codex({ status: "not_installed", observedAt: null }, [])]))).toMatchObject({ candidates: [], leftOut: null });
    // One that fails to answer has.
    expect(hintOf(server([claude(), codex({ status: "expired" })]))).toMatchObject({ candidates: [], leftOut: "stale" });
  });

  it("without the pool the host's own provider is offered", () => {
    for (const p of [undefined, null]) expect(offered(hintOf(server([claude(), codex(), grok()], { pool: p })))).toEqual(["codex Weekly limit 42", "acp-grok Current session 51"]);
  });

  // Where the pool's tab stands does not change where a new chat starts.
  describe.each(["first", "after"] as const)("Account Pooler, tab %s", (position) => {
    const by = (accounts: PoolAccount[], over: Partial<PoolLimits> = {}, others = [codex(), grok()]) =>
      hintOf(server([claude(), ...others], { pool: pool(accounts, { position, ...over }) }));
    const second = (over: Partial<PoolAccount> = {}, base?: ProviderLimits) => account({ accountId: "a2", number: 2, count: 2, ...over }, base);
    const full = codex({}, [five(100, 160), week(34, 3)]);
    const GROK_ONLY = ["acp-grok Current session 51"];

    it("offers the account a new chat gets, by its numbers", () => {
      const h = by([account()]);
      expect(offered(h)).toEqual(["codex Weekly limit 34 pool", "acp-grok Current session 51"]);
      expect(h).toMatchObject({ pool: false, leftOut: null });
    });

    it("does not promise the host's quota when that account has none", () => {
      const h = by([account({}, full)]);
      expect(offered(h)).toEqual(GROK_ONLY);
      expect(h?.leftOut).toBeNull();
      // Nor that of an account new chats do not get.
      expect(offered(by([account({}, full), second({ picked: false })]))).toEqual(GROK_ONLY);
    });

    it("offers the account's quota when the host has none, or no sign-in", () => {
      for (const p of [codex({}, [five(100, 130)]), codex({ status: "unauthenticated", observedAt: null }, []), codex({ status: "error" }, [])]) {
        expect(offered(by([account()], {}, [p]))).toEqual(["codex Weekly limit 34 pool"]);
      }
    });

    it("needs the provider on the host", () => {
      for (const others of [[], [codex({ status: "not_installed", observedAt: null }, [])]]) expect(by([account()], {}, others)).toMatchObject({ candidates: [], leftOut: null });
    });

    it("goes by the host's sign-in when the pool leaves new chats there", () => {
      expect(offered(by([account({ picked: false }, full)], { newChats: { codex: "host" } }))).toEqual(["codex Weekly limit 42", "acp-grok Current session 51"]);
    });

    it("a pool with no quota left is no quota, not an unknown", () => {
      // The host's sign-in and the account's percent both look free.
      const h = by([account()], { newChats: { codex: "none" } });
      expect(offered(h)).toEqual(GROK_ONLY);
      expect(h?.leftOut).toBeNull();
    });

    it("goes by the host's sign-in when bb's pooler is disabled", () => {
      const h = by([account({}, full)], { pollError: "not running", newChats: { "claude-code": "host", codex: "host" } });
      expect(offered(h)).toEqual(["codex Weekly limit 42", "acp-grok Current session 51"]);
      expect(h?.leftOut).toBeNull();
    });

    it("the thread's own limit is the host's while the pool does not serve its provider", () => {
      const of = (own: ProviderLimits, inPool: ProviderLimits) =>
        hintOf(server([own, grok()], { pool: pool([account({}, inPool)], { position, newChats: { "claude-code": "host" } }) }));
      expect(of(claude({}, [five(10, 80)]), claude())).toBeNull();
      expect(of(claude(), claude({}, [five(10, 80)]))).toMatchObject({ providerId: "claude-code", pool: false });
    });

    it("of several accounts a new chat can get, goes by the tightest", () => {
      expect(offered(by([account(), second({}, codex({}, [five(60, 160)]))]))).toEqual(["acp-grok Current session 51", "codex Current session 60 pool"]);
      expect(offered(by([second({}, codex({}, [five(60, 160)])), account()]))).toEqual(["acp-grok Current session 51", "codex Current session 60 pool"]);
      expect(offered(by([account(), second({}, full)]))).toEqual(GROK_ONLY);
    });

    it("does not offer what the pool does not tell, and says so", () => {
      const unnamed = [
        by([account({ picked: false })]),
        by([account({ picked: undefined })], { newChats: undefined }),
        by([account()], { newChats: {} }),
        by([account()], { newChats: { codex: ["a1", "gone"] } }),
        by([], { newChats: { codex: "unknown" } }),
      ];
      for (const h of unnamed) {
        expect(offered(h)).toEqual(GROK_ONLY);
        expect(h?.leftOut).toBe("unpicked");
      }
    });

    it("does not offer old numbers, nor those of a pool that was not read", () => {
      const stale = [
        by([account({ observedAt: OLD, measuredAt: OLD })]),
        by([account({ observedAt: null })]),
        by([account({ status: "error", message: "down" })]),
        by([account({ status: "error" })], { pollError: "down" }),
        by([account(), second({ status: "error" })]),
        by([account({}, codex({}, []))]),
        by([account({}, codex({}, [five(29, -1), week(34, 3)]))]),
        by([account()], { pollError: "no pool", newChats: undefined }),
        by([account()], { polledAt: OLD }),
        by([], { polledAt: null, newChats: undefined }),
      ];
      for (const h of stale) {
        expect(offered(h)).toEqual(GROK_ONLY);
        expect(h?.leftOut).toBe("stale");
      }
    });

    it("leaves a hidden provider unsaid", () => {
      for (const p of [pool([account()], { position }), pool([], { position, polledAt: null })]) {
        expect(hintOf(server([claude(), codex()], { pool: p }), ["codex"])).toMatchObject({ candidates: [], leftOut: null });
      }
    });

    it("a failed pool does not touch the providers it cannot serve", () => {
      expect(offered(by([], { pollError: "no pool", newChats: undefined }, [grok()]))).toEqual(GROK_ONLY);
    });
  });

  it("the thread's own limit is not called used up by a sign-in or an account that stands in for the pool's", () => {
    const own = (over: Partial<PoolAccount>) => account({ ...over }, claude());
    for (const accounts of [[own({ status: "error" })], [own({ status: "error" }), own({ accountId: "a2", number: 2, picked: false })]]) {
      expect(hintOf(server([claude(), codex()], { pool: pool(accounts) }))).toBeNull();
    }
    // With the tab after the hosts the widgets show the host's sign-in, and the hint is about it.
    expect(hintOf(server([claude(), codex()], { pool: pool([own({ status: "error" })], { position: "after", newChats: { codex: "host" } }) }))).toMatchObject({ pool: false });
  });

  it("a used-up pool account says it is the pool's", () => {
    const own = account({}, claude());
    expect(hintOf(server([claude({}, [five(5, 80)]), codex()], { pool: pool([own], { newChats: { codex: "host" } }) }))).toMatchObject({ pool: true, candidates: [{ providerId: "codex", pool: false }] });
    expect(hintOf(server([claude(), codex()], { pool: pool([own], { pollError: "no pool" }) }))).toBeNull();
  });

  it("nothing while the thread's host is not known", () => {
    for (const hostId of [null, "gone"]) expect(hintOf(server([claude(), codex()]), [], { ...thread, hostId })).toBeNull();
    expect(quotaHint(server([claude(), codex()]), undefined, NOW)).toBeNull();
    expect(quotaHint(undefined, thread, NOW)).toBeNull();
    // Another provider's limit in this thread's place does not start it.
    expect(hintOf(server([claude(), codex()]), [], { ...thread, providerId: "acp-none" })).toBeNull();
  });

  it("two limits used up: back at the later reset", () => {
    expect(hintOf(server([claude({}, [five(100, 80), week(100, 2)]), codex()]))?.availableAt).toBe(NOW + 2 * DAY_MS);
  });

  it("an unknown reset gives no time, also beside a known one", () => {
    expect(hintOf(server([claude({}, [five(100, null), week(82, 2)]), codex()]))).toMatchObject({ availableAt: null, candidates: [{ providerId: "codex" }] });
    expect(hintOf(server([claude({}, [five(100, null), week(100, 2)]), codex()]))?.availableAt).toBeNull();
  });

  it("a family's limit neither starts the hint nor stands for quota", () => {
    const fable = (used: number) => win("Fable", used, { model: "fable", durationMs: 7 * DAY_MS });
    expect(hintOf(server([claude({}, [five(36, 80), fable(100)]), codex()]))).toBeNull();
    // Antigravity has windows of model groups only, with or without the tag.
    const groups = provider("acp-antigravity", [win("Gemini Models: Five Hour Limit", 0, { model: "Gemini" }), win("Gemini Models: Weekly Limit", 0)]);
    expect(hintOf(server([claude(), groups]))).toMatchObject({ candidates: [], leftOut: null });
    // A provider with both is judged by its windows of all models.
    const both = claude({}, [five(20, 80), fable(100)]);
    expect(offered(hintOf(server([codex({}, [five(100, 130)]), both]), [], { ...thread, providerId: "codex" }))).toEqual(["claude-code Current session 20"]);
  });
});

describe("the hint in the band and in the card", () => {
  let Banner: React.ComponentType<object>;
  beforeAll(async () => {
    const app = await loadPluginApp(() => import("../app"));
    Banner = app.composerCustomizations[0]!.banners![0]!.component as React.ComponentType<object>;
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const hitBackend = (s = server([claude(), codex(), grok()])) => backend({ snapshot: s, thread: threadState({ hostId: "server" }) });
  const card = { dismiss: () => {} };

  it("the band names two providers and their quota left, opens on a press and closes on another", async () => {
    const b = hitBackend();
    // `percentMode` is «used» here: the hint still says what is left.
    render(Banner, {}, b, { providers: GROK, settings: { percentMode: "used" } });
    const hint = within(await screen.findByTestId("quota-hint"));
    const line = hint.getByRole("button");
    expect(line.textContent).toContain("Quota to spare · Codex\u00a058% · Grok Build\u00a049%");
    expect(line.getAttribute("aria-expanded")).toBe("false");
    expect(hint.queryByRole("list")).toBeNull();
    const before = b.calls.length;
    fireEvent.click(line);
    expect(hint.getByText("Server · Claude Code resets in 1h 20m")).toBeTruthy();
    expect(hint.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["CodexW · 58% left · resets in 3d", "Grok Build5H · 49% left · resets in 55m"]);
    expect(hint.getByText("Whether a model is available is not checked.")).toBeTruthy();
    // Text only: one button, which opens it, and nothing asked of the server.
    expect(hint.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(line);
    expect(hint.queryByRole("list")).toBeNull();
    expect(b.calls).toHaveLength(before);
  });

  it("speaks Russian, and says apart that data is old and that none has quota", async () => {
    const settings = { language: "ru", percentMode: "left" };
    const some = render(Banner, {}, hitBackend(server([claude({}, [five(100, null)]), codex(), provider("acp-old", [five(5, 60)], { observedAt: OLD }), grok()], { pool: pool([account()]) })), { settings });
    const line = within(await screen.findByTestId("quota-hint"));
    fireEvent.click(line.getByRole("button"));
    expect(screen.getByTestId("quota-hint").textContent).toMatch(/Запас квоты · Codex\u00a066% · acp-grok\u00a049%/);
    expect(line.getByText("Server + пул · сброс Claude Code неизвестен")).toBeTruthy();
    // With the shares left all around, the percent needs no word.
    expect(line.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Codex · пулНед · 66% · сброс через 3д", "acp-grok5ч · 49% · сброс через 55м"]);
    expect(line.getByText("Доступность моделей не проверена. Часть замеров исключена. Числа пула — для нового чата; если аккаунтов несколько, самый тесный.")).toBeTruthy();
    some.unmount();
    const old = render(Banner, {}, hitBackend(server([claude(), codex({ observedAt: OLD })])), { settings });
    expect(await screen.findByText("Нет свежих данных о запасе")).toBeTruthy();
    old.unmount();
    render(Banner, {}, hitBackend(server([claude(), codex({}, [five(100, 10)])])), { settings });
    expect(await screen.findByText("Нет провайдеров с запасом")).toBeTruthy();
  });

  it("the card has it with the band off, whichever tab is open", async () => {
    render(SidebarCard, card, hitBackend(), { providers: GROK, settings: { showBand: false } });
    const block = await screen.findByTestId("quota-hint-card");
    expect(block.textContent).toContain("Quota to spare");
    expect(within(block).getAllByRole("listitem")).toHaveLength(2);
    expect(within(block).queryByRole("button")).toBeNull();
    const text = block.textContent;
    fireEvent.click(screen.getByRole("tab", { name: "laptop" }));
    expect(screen.getByTestId("quota-hint-card").textContent).toBe(text);
  });

  it("the card says nothing outside a thread, nor while the limit is not used up", async () => {
    const away = hitBackend();
    const view = render(SidebarCard, card, away, { threadId: null });
    await screen.findAllByRole("tab");
    expect(screen.queryByTestId("quota-hint-card")).toBeNull();
    expect(callsTo(away, "thread")).toHaveLength(0);
    view.unmount();
    const calm = hitBackend(server([claude({}, [five(36, 80)]), codex()]));
    render(SidebarCard, card, calm);
    await waitFor(() => expect(callsTo(calm, "thread")).toHaveLength(1));
    expect(screen.queryByTestId("quota-hint-card")).toBeNull();
  });
});
