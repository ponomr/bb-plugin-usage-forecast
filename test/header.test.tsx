// @vitest-environment jsdom
// The header limits: the 5-hour and weekly windows of one provider moved into
// the page header row in the look of the setting, and the limits card with
// its refresh and settings buttons on a press.

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CardActions } from "../src/app/card-actions";
import { headerProviders, headerView, headerWindows, leadWindow, worstWindowOf } from "../src/app/header-model";
import { HeaderLimits } from "../src/app/header-widget";
import { pluginSettingsPath } from "../src/app/hooks";
import { en } from "../src/app/i18n";
import { DAY_MS, HOUR_MS } from "../src/shared/windows";
import { backend, callsTo, GROK, forecastOf, host, provider, render, snapshot, threadState, win } from "./app-fixtures";

const desktop = (pill: HTMLElement) => within(pill).getByTestId("header-limits-desktop");
const phone = (pill: HTMLElement) => within(pill).getByTestId("header-limits-phone");
/** A window on course to run out: `inMin` minutes from now, before its reset. */
const runsOut = (label: string, used: number, inMin: number, over: Parameters<typeof win>[2] = {}) =>
  win(label, used, { forecast: { ...forecastOf(150)!, current: { projectedPercent: 150, runOutAt: Date.now() + inMin * 60_000 } }, ...over });

const weekly = (used: number) => win("Weekly limit", used, { durationMs: 7 * DAY_MS, resetsAt: Date.now() + 3 * DAY_MS });

function headerRow(): HTMLElement {
  const row = document.createElement("div");
  row.dataset.testid = "app-page-header-content-row";
  row.innerHTML = '<div data-title></div><div data-actions></div>';
  // jsdom lays nothing out: the row counts as visible once it has a client rect.
  row.getClientRects = () => [{}] as unknown as DOMRectList;
  document.body.append(row);
  return row;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("header model", () => {
  it("takes the 5-hour window and the weekly window of all models", () => {
    const fable = win("Fable", 90, { model: "fable", durationMs: 7 * DAY_MS });
    const w = headerWindows(provider("claude-code", [fable, weekly(20), win("Current session", 40)]));
    expect(w.session?.label).toBe("Current session");
    expect(w.weekly?.label).toBe("Weekly limit");
  });

  it("shows the thread's provider, else the worst one", () => {
    const s = snapshot([provider("claude-code", [win("Current session", 10)]), provider("codex", [win("Current session", 95), weekly(50)])]);
    expect(headerView(en, s, { providerId: "claude-code", hostId: null }, Date.now())?.provider.providerId).toBe("claude-code");
    expect(headerView(en, s, undefined, Date.now())?.provider.providerId).toBe("codex");
    expect(headerView(en, snapshot([provider("codex", [])]), undefined, Date.now())).toBeNull();
  });

  it("skips a worst provider that has only model windows, and names the host of the one it shows (UF-44)", () => {
    const models = provider("acp-antigravity", [win("Gemini Models: Five Hour Limit", 99, { model: "Gemini" })]);
    const s = snapshot([], { hosts: [host("server", [models]), host("laptop", [provider("codex", [win("Current session", 40), weekly(50)])])] });
    const view = headerView(en, s, undefined, Date.now());
    expect(view?.provider.providerId).toBe("codex");
    expect(view?.weekly?.usedPercent).toBe(50);
    expect(view?.worst?.hostName).toBe("laptop");
    expect(headerView(en, snapshot([models]), undefined, Date.now())).toBeNull();
  });

  it("in the thread of a provider with model windows only shows the worst of them (UF-45)", () => {
    const now = Date.now();
    const five = (group: string, used: number) => win(`${group} models: Five Hour Limit`, used, { model: group });
    const week = win("Gemini Models: Weekly Limit", 70, { model: "Gemini", durationMs: 7 * DAY_MS, resetsAt: now + 3 * DAY_MS });
    const thread = { providerId: "acp-antigravity", hostId: null };
    const others = provider("codex", [win("Current session", 95), weekly(50)]);
    const short = headerView(en, snapshot([provider("acp-antigravity", [five("Gemini", 20), five("Claude and GPT", 80), week]), others]), thread, now);
    expect(short?.provider.providerId).toBe("acp-antigravity");
    expect([short?.session?.usedPercent, short?.weekly]).toEqual([80, null]);
    // A weekly one takes the week's place, so the badge draws it as the inner ring.
    const long = headerView(en, snapshot([provider("acp-antigravity", [five("Gemini", 20), week]), others]), thread, now);
    expect([long?.session, long?.weekly?.usedPercent]).toEqual([null, 70]);
  });

  it("lists the thread's provider first for the providers mode, and only providers with windows", () => {
    const s = snapshot([provider("claude-code", [win("Current session", 10)]), provider("codex", [win("Current session", 95)]), provider("acp-x", [])]);
    expect(headerProviders(en, s, { providerId: "codex", hostId: null }, Date.now()).map((p) => p.providerId)).toEqual(["codex", "claude-code"]);
    expect(headerProviders(en, s, undefined, Date.now()).map((p) => p.providerId)).toEqual(["claude-code", "codex"]);
  });

  it("takes the worst window by pace state before the used percent", () => {
    const calm = win("Weekly limit", 80);
    const out = runsOut("Current session", 40, 30);
    expect(worstWindowOf([calm, out], Date.now())).toBe(out);
    expect(worstWindowOf([win("Current session", 20), calm], Date.now())).toBe(calm);
    expect(worstWindowOf([], Date.now())).toBeNull();
  });

  it("leads with the 5-hour window, or the weekly one once it will not last and is the worse", () => {
    const now = Date.now();
    const session = win("Current session", 20);
    const shortWeek = (used: number, inMin: number) => runsOut("Weekly limit", used, inMin, { durationMs: 7 * DAY_MS, resetsAt: now + 3 * DAY_MS });
    // A week that lasts stays out, however much of it is used.
    expect(leadWindow(session, weekly(90), now)).toBe(session);
    const short = shortWeek(53, 2 * 24 * 60);
    expect(leadWindow(session, short, now)).toBe(short);
    const hit = weekly(100);
    expect(leadWindow(session, hit, now)).toBe(hit);
    // Both short: the worse one, here the used-up 5 hours.
    const used = win("Current session", 100);
    expect(leadWindow(used, short, now)).toBe(used);
    // Only one window: that one.
    expect(leadWindow(null, session, now)).toBe(session);
    expect(leadWindow(session, null, now)).toBe(session);
    expect(leadWindow(null, null, now)).toBeNull();
  });
});

describe("the thread's cost in the header", () => {
  const priced = (since: number | null) => async () => ({ thread: { work: 1, all: 2, cost: { usd: 4.2, since } }, providers: [], backfillDone: true });

  it("stands beside the limits, also with the limits off, and says from when it counts", async () => {
    const row = headerRow();
    const view = render(HeaderLimits, {}, backend({ tokens: priced(null) }));
    const cost = await within(row).findByTestId("header-thread-cost");
    expect(cost.textContent).toBe("≈ $4.20");
    expect(within(row).getByTestId("header-limits")).toBeTruthy();
    view.unmount();
    render(HeaderLimits, {}, backend({ tokens: priced(new Date(2026, 11, 19).getTime()) }), { settings: { headerShow: "off" } });
    expect((await within(row).findByTestId("header-thread-cost")).getAttribute("title")).toMatch(/^This thread: ≈ \$4\.20 at API prices from December 19, up to its last finished turn\./);
    expect(within(row).queryByTestId("header-limits")).toBeNull();
  });

  it("opens a note on the last turn's part, closed by Escape and by a press outside (UF-52)", async () => {
    const row = headerRow();
    render(HeaderLimits, {}, backend({ tokens: async () => ({ thread: { work: 1, all: 2, cost: { usd: 4.27, since: null, lastTurnUsd: 0.3 } }, providers: [], backfillDone: true }) }));
    const button = await within(row).findByRole("button", { name: "≈ $4.27 (+$0.30)" });
    fireEvent.click(button);
    const card = await screen.findByRole("dialog", { name: "Cost of the last turn" });
    expect(card.textContent).toMatch(/^The last finished turn, ≈ \$0\.30, is already in the thread's \$4\.27\./);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("last-turn-card")).toBeNull();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    fireEvent.pointerDown(await screen.findByTestId("last-turn-card"));
    expect(screen.getByTestId("last-turn-card")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("last-turn-card")).toBeNull();
  });

  it("is absent without a price, with the setting off (nothing asked) and outside a thread", async () => {
    const row = headerRow();
    const free = render(HeaderLimits, {}, backend({ tokens: async () => ({ thread: { work: 1, all: 2 }, providers: [], backfillDone: true }) }));
    await within(row).findByTestId("header-limits");
    expect(within(row).queryByTestId("header-thread-cost")).toBeNull();
    free.unmount();
    const off = backend({ tokens: priced(null) });
    const view = render(HeaderLimits, {}, off, { settings: { apiCost: "home" } });
    await within(row).findByTestId("header-limits");
    expect(callsTo(off, "tokens")).toHaveLength(0);
    view.unmount();
    const home = backend({ tokens: priced(null) });
    render(HeaderLimits, {}, home, { threadId: null });
    await within(row).findByTestId("header-limits");
    expect(callsTo(home, "tokens")).toHaveLength(0);
  });
});

describe("HeaderLimits", () => {
  it("sits in the header row before its actions, by default in two rows", async () => {
    const row = headerRow();
    const b = backend({ snapshot: snapshot([provider("claude-code", [win("Current session", 42), weekly(7)])]), thread: threadState() });
    render(HeaderLimits, {}, b);
    const pill = await screen.findByTestId("header-limits");
    expect(pill.closest("[data-bb-plugin=usage-forecast]")!.nextElementSibling).toBe(row.querySelector("[data-actions]"));
    expect(pill.dataset.style).toBe("bars");
    await waitFor(() => expect(pill.querySelectorAll("[data-gauge]")).toHaveLength(2));
    expect(desktop(pill).textContent).toMatch(/^5H42%(2h|1h59m)W7%(3d|2d23h)$/);
    expect(pill.getAttribute("aria-label")).toContain("Claude Code");
  });

  it("draws bars by the setting, without ticks, one row per window in the card's order, counts down the reset, and goes away when off", async () => {
    headerRow();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Current session", 42), weekly(7)])]) });
    const view = render(HeaderLimits, {}, b, { settings: { headerShow: "bars" } });
    const pill = await screen.findByTestId("header-limits");
    expect(pill.dataset.style).toBe("bars");
    await waitFor(() => expect(pill.querySelectorAll("[data-gauge] [aria-hidden]")).toHaveLength(2));
    expect(desktop(pill).textContent).toMatch(/^5H42%(2h|1h59m)W7%(3d|2d23h)$/);
    expect(pill.querySelector("[data-even], [data-marker]")).toBeNull();
    const bars = Array.from(pill.querySelectorAll<HTMLElement>("[data-gauge] [aria-hidden]"));
    expect(bars.map((bar) => (bar.firstElementChild as HTMLElement).style.width)).toEqual(["42%", "7%"]);
    expect(bars.map((bar) => [bar.previousElementSibling!.textContent, bar.nextElementSibling!.textContent])).toEqual([["5H", "42%"], ["W", "7%"]]);
    view.unmount();
    render(HeaderLimits, {}, b, { settings: { headerShow: "off" } });
    await act(async () => {});
    expect(screen.queryByTestId("header-limits")).toBeNull();
  });

  it("line: both windows side by side, label, percent and reset over the bar, without ticks", async () => {
    headerRow();
    const two = snapshot([provider("codex", [win("Current session", 42), weekly(7)])]);
    const view = render(HeaderLimits, {}, backend({ snapshot: two }), { settings: { headerShow: "line" } });
    const pill = await screen.findByTestId("header-limits");
    expect(pill.dataset.style).toBe("line");
    await waitFor(() => expect(pill.querySelectorAll("[data-gauge]")).toHaveLength(2));
    expect(desktop(pill).textContent).toMatch(/^5H42%(2h|1h59m)W7%(3d|2d23h)$/);
    expect(pill.querySelector("[data-even], [data-marker]")).toBeNull();
    const gauges = Array.from(pill.querySelectorAll<HTMLElement>("[data-gauge]"));
    expect(gauges.map((g) => g.lastElementChild!.matches("[aria-hidden]"))).toEqual([true, true]);
    expect(gauges.map((g) => (g.lastElementChild!.firstElementChild as HTMLElement).style.width)).toEqual(["42%", "7%"]);
    view.unmount();
    // A provider with one window, then with none: one column, a dash.
    const one = render(HeaderLimits, {}, backend({ snapshot: snapshot([provider("codex", [weekly(7)])]) }), { settings: { headerShow: "line" } });
    await waitFor(() => expect(desktop(screen.getByTestId("header-limits")).textContent).toMatch(/^W7%(3d|2d23h)$/));
    one.unmount();
    render(HeaderLimits, {}, backend({ snapshot: snapshot([]) }), { settings: { headerShow: "line" } });
    await waitFor(() => expect(desktop(screen.getByTestId("header-limits")).textContent).toBe("—"));
  });

  it("icon: the provider's icon and the 5-hour percent, also on a phone; the named week when it will not last", async () => {
    headerRow();
    const providers = { status: "ready" as const, providers: [{ id: "codex", logoUrl: "/api/v1/system/providers/codex/logo" }] } as never;
    const show = async (windows: Parameters<typeof provider>[1], art = true) => {
      render(HeaderLimits, {}, backend({ snapshot: snapshot([provider("codex", windows)]) }), { settings: { headerShow: "icon" }, ...(art ? { providers } : {}) });
      const pill = await screen.findByTestId("header-limits");
      await waitFor(() => expect(pill.dataset.data).toBe(windows.length === 0 ? "none" : "current"));
      return pill;
    };
    const pill = await show([win("Current session", 42), weekly(90)]);
    for (const part of [desktop(pill), phone(pill)]) {
      expect(part.textContent).toBe("42%");
      expect(part.querySelector("[data-provider-id=codex]")).not.toBeNull();
      expect(part.querySelector("[data-phone]")).toBeNull();
    }
    // The tooltip and the accessible name still say both windows with their resets.
    expect(pill.title).toMatch(/^Codex · 5H: 42%.*reset.* · W: 90%.*reset/);
    cleanup();
    const week = await show([win("Current session", 0), runsOut("Weekly limit", 53, 2 * 24 * 60, { durationMs: 7 * DAY_MS, resetsAt: Date.now() + 3 * DAY_MS })]);
    expect([desktop(week).textContent, phone(week).textContent]).toEqual(["W53%", "W53%"]);
    expect(desktop(week).querySelector("[data-gauge]")!.getAttribute("data-tone")).toBe("amber");
    cleanup();
    // bb has no icon: the short label. No limits: the dash of every look.
    expect(desktop(await show([win("Current session", 42)], false)).textContent).toBe("CX42%");
    cleanup();
    const none = await show([]);
    expect([desktop(none).textContent, phone(none).textContent]).toEqual(["—", "—"]);
  });

  it("a look that is gone (Numbers, Forecast first) shows the default", async () => {
    headerRow();
    for (const headerShow of ["numbers", "forecast"]) {
      const view = render(HeaderLimits, {}, backend(), { settings: { headerShow } });
      expect((await screen.findByTestId("header-limits")).dataset.style).toBe("bars");
      view.unmount();
    }
  });

  it("P4: without data shows a dash and says so", async () => {
    headerRow();
    render(HeaderLimits, {}, backend({ snapshot: snapshot([]) }));
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.dataset.data).toBe("none"));
    expect(desktop(pill).textContent).toBe("—");
    expect(phone(pill).textContent).toBe("—");
    expect(pill.title).toBe("Usage limits: No limits data");
  });

  it("P4: a host whose every provider failed shows its last numbers as old (UF-44)", async () => {
    headerRow();
    const measuredAt = Date.now() - 2 * HOUR_MS;
    const failed = provider("codex", [win("Current session", 40)], { status: "error", message: "boom", measuredAt });
    render(HeaderLimits, {}, backend({ snapshot: snapshot([], { hosts: [host("server", [failed], { pollError: "codex: boom" })] }) }));
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.dataset.data).toBe("stale"));
    expect(pill.title).toContain(". Host unavailable, data from ");
  });

  it("in an Antigravity thread names the worst model window in every look (UF-45)", async () => {
    headerRow();
    const models = provider("acp-antigravity", [
      win("Gemini Models: Five Hour Limit", 20, { model: "Gemini" }),
      win("Claude and GPT models: Five Hour Limit", 80, { model: "Claude and GPT" }),
    ]);
    for (const headerShow of ["bars", "line", "icon"]) {
      const b = backend({ snapshot: snapshot([models]), thread: threadState({ providerId: "acp-antigravity" }) });
      const view = render(HeaderLimits, {}, b, { settings: { headerShow } });
      const pill = await screen.findByTestId("header-limits");
      await waitFor(() => expect(desktop(pill).textContent).toContain("Claude 5H80%"));
      expect(pill.querySelectorAll("[data-testid=header-limits-desktop] [data-gauge]")).toHaveLength(1);
      expect(pill.dataset.data).toBe("current");
      view.unmount();
    }
  });

  it("in the thread of the one provider that failed shows its last numbers as old, with the reason (UF-45)", async () => {
    headerRow();
    const failed = provider("codex", [runsOut("Current session", 40, 30)], { status: "error", message: "boom", measuredAt: Date.now() - 2 * HOUR_MS });
    const s = snapshot([], { hosts: [host("server", [failed, provider("claude-code", [win("Current session", 10)])])] });
    const thread = threadState({ providerId: "codex", hostId: "server" });
    const bars = render(HeaderLimits, {}, backend({ snapshot: s, thread }));
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.title).toMatch(/^Codex · 5H: 40%.* · error: boom, data from /));
    expect(pill.dataset.data).toBe("stale");
    expect(pill.title).not.toContain("Host unavailable");
    expect(desktop(pill).querySelector("[data-gauge]")?.getAttribute("data-tone")).toBe("muted");
    bars.unmount();
    render(HeaderLimits, {}, backend({ snapshot: s, thread }), { settings: { headerShow: "providers" } });
    await waitFor(() => expect(screen.getByTestId("header-limits").title).toMatch(/^Codex · 5H: 40%.* · error: boom, data from .* · Claude Code · 5H: 10%[^·]*$/));
    expect(screen.getByTestId("header-limits").querySelector("[data-provider=codex]")?.getAttribute("data-tone")).toBe("muted");
  });

  it("in a thread on an unavailable host marks its numbers old, though another host reads the provider (UF-45)", async () => {
    headerRow();
    const old = provider("codex", [win("Current session", 40)], { measuredAt: Date.now() - 2 * HOUR_MS });
    const s = snapshot([], { hosts: [host("laptop", [old], { connected: false }), host("server", [provider("codex", [win("Current session", 5)])])] });
    render(HeaderLimits, {}, backend({ snapshot: s, thread: threadState({ providerId: "codex", hostId: "laptop" }) }));
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.title).toMatch(/^Codex · 5H: 40%.*\. Host unavailable, data from /));
    expect(pill.dataset.data).toBe("stale");
  });

  it("B5: on a phone shows the worst window's name over its percent in its tone, whatever the desktop mode but icon", async () => {
    headerRow();
    const s = snapshot([provider("codex", [runsOut("Current session", 30, 20), weekly(61)])]);
    for (const headerShow of ["bars", "line", "providers"]) {
      const view = render(HeaderLimits, {}, backend({ snapshot: s }), { settings: { headerShow } });
      const pill = await screen.findByTestId("header-limits");
      await waitFor(() => expect(phone(pill).textContent).toBe("5H30%"));
      expect(phone(pill).className).toContain("sm:hidden");
      expect(desktop(pill).className).toContain("hidden");
      expect(phone(pill).querySelector("[data-phone]")?.getAttribute("data-tone")).not.toBe("muted");
      view.unmount();
    }
  });

  it("on a phone names the window shown: the week, or a group's or a model's window in short (UF-53)", async () => {
    headerRow();
    const cases = [
      // The weekly window is the worse one here.
      { providerId: "codex", windows: [win("Current session", 10), weekly(88)], text: "W88%" },
      // Antigravity: the group's word does not fit a phone.
      { providerId: "acp-antigravity", windows: [win("Gemini Models: Five Hour Limit", 40, { model: "Gemini" })], text: "5H40%" },
      // A model's own window has no span to name it by: its first letter, without the model tag.
      { providerId: "claude-code", windows: [win("Current session", 10), win("Fable", 90, { model: "fable-5", durationMs: 7 * DAY_MS })], text: "F90%" },
    ];
    for (const { providerId, windows, text } of cases) {
      const view = render(HeaderLimits, {}, backend({ snapshot: snapshot([provider(providerId, windows)]) }), { settings: { headerShow: "providers" } });
      const pill = await screen.findByTestId("header-limits");
      await waitFor(() => expect(phone(pill).textContent).toBe(text));
      view.unmount();
    }
  });

  it("B4: every provider by bb's icon with its worst percent; a provider without artwork by its short label", async () => {
    headerRow();
    const s = snapshot([provider("claude-code", [win("Current session", 97), weekly(40)]), provider("codex", [win("Current session", 10), weekly(30)])]);
    const providers = { status: "ready" as const, providers: [{ id: "claude-code", logoUrl: "/api/v1/system/providers/claude-code/logo" }] };
    render(HeaderLimits, {}, backend({ snapshot: s }), { settings: { headerShow: "providers" }, providers: providers as never });
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.querySelectorAll("[data-provider]")).toHaveLength(2));
    const [cc, cx] = Array.from(pill.querySelectorAll<HTMLElement>("[data-provider]"));
    expect(cc!.querySelector("[data-provider-id=claude-code]")?.getAttribute("data-provider-logo")).toContain("claude-code");
    expect(cc!.textContent).toMatch(/^97%(2h|1h 59m)$/);
    expect(cx!.querySelector("[data-provider-label]")?.textContent).toBe("CX");
    expect(cx!.textContent).toMatch(/^CX30%/);
    expect(pill.getAttribute("aria-label")).toMatch(/^Claude Code · 5H: 97%.* · Codex · W: 30%/);
  });

  it("names a provider as bb does (UF-44)", async () => {
    headerRow();
    const s = snapshot([provider("acp-grok", [win("Current session", 40)])]);
    const view = render(HeaderLimits, {}, backend({ snapshot: s }), { providers: GROK });
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.title).toMatch(/^Grok Build · 5H: 40%/));
    view.unmount();
    render(HeaderLimits, {}, backend({ snapshot: s }), { settings: { headerShow: "providers" }, providers: GROK });
    await waitFor(() => expect(screen.getByTestId("header-limits").title).toMatch(/^Grok Build · 5H: 40%/));
    expect(screen.getByTestId("header-limits").querySelector("[data-provider-label]")?.textContent).toBe("GR");
  });

  it("without a header row uses the shared fixed dock", async () => {
    render(HeaderLimits, {}, backend());
    const pill = await screen.findByTestId("header-limits");
    expect(pill.closest("[data-bb-header-addons]")).not.toBeNull();
  });

  it("opens the limits card on a press; Escape closes it", async () => {
    headerRow();
    const b = backend({ snapshot: snapshot([], { hosts: [host(null, [provider("claude-code", [win("Current session", 42), weekly(7)])])] }) });
    render(HeaderLimits, {}, b);
    const pill = await screen.findByTestId("header-limits");
    fireEvent.click(pill);
    const card = await screen.findByTestId("header-limits-card");
    expect(card.dataset.bbPlugin).toBe("usage-forecast");
    expect(within(card).getByText("Claude Code")).toBeTruthy();
    expect(within(card).getByRole("button", { name: en.refreshLimits })).toBeTruthy();
    expect(within(card).getByRole("button", { name: en.openSettings })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("header-limits-card")).toBeNull());
  });

  it("from the keyboard: the card takes the focus, arrows change the host, Tab stays inside, Escape returns to the pill", async () => {
    headerRow();
    const windows = [win("Current session", 42)];
    const hosts = [host("h1", [provider("claude-code", windows)]), host("h2", [provider("codex", windows)])];
    render(HeaderLimits, {}, backend({ snapshot: snapshot([], { hosts }) }));
    const pill = await screen.findByTestId("header-limits");
    fireEvent.click(pill);
    const card = await screen.findByTestId("header-limits-card");
    const [first, second] = within(card).getAllByRole("tab");
    const chosen = () => within(card).getAllByRole("tab").map((t) => [t.getAttribute("aria-selected"), t.tabIndex]);
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(chosen()).toEqual([["true", 0], ["false", -1]]);

    fireEvent.keyDown(first!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(second);
    expect(chosen()).toEqual([["false", -1], ["true", 0]]);
    expect(within(card).getByText("Codex")).toBeTruthy();
    // Alt+arrow is the browser's; past the last tab comes the first.
    fireEvent.keyDown(second!, { key: "ArrowLeft", altKey: true });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(first);

    const settings = within(card).getByRole("button", { name: en.openSettings });
    fireEvent.keyDown(first!, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(settings);
    fireEvent.keyDown(settings, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("header-limits-card")).toBeNull());
    expect(document.activeElement).toBe(pill);
  });

  it("a card without host tabs takes the focus itself", async () => {
    headerRow();
    render(HeaderLimits, {}, backend({ snapshot: snapshot([], { hosts: [host(null, [provider("codex", [win("Current session", 42)])])] }) }));
    fireEvent.click(await screen.findByTestId("header-limits"));
    const card = await screen.findByTestId("header-limits-card");
    await waitFor(() => expect(document.activeElement).toBe(card));
    fireEvent.keyDown(card, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(within(card).getByRole("button", { name: en.openSettings }));
  });
});

describe("CardActions", () => {
  it("the refresh button keeps the focus while it polls and ignores presses", async () => {
    const b = backend({ refresh: () => new Promise<never>(() => {}) });
    render(CardActions, { polledAt: Date.now(), now: Date.now() }, b);
    const refresh = (await screen.findByRole("button", { name: en.refreshLimits })) as HTMLButtonElement;
    refresh.focus();
    fireEvent.click(refresh);
    await waitFor(() => expect(refresh.getAttribute("aria-disabled")).toBe("true"));
    fireEvent.click(refresh);
    expect(refresh.disabled).toBe(false);
    expect(document.activeElement).toBe(refresh);
    expect(callsTo(b, "refresh")).toHaveLength(1);
  });

  it("refreshes the limits and opens the plugin settings", async () => {
    const b = backend();
    let navigated = 0;
    render(CardActions, { polledAt: Date.now(), now: Date.now(), onNavigate: () => navigated++ }, b);
    expect((await screen.findByTestId("card-age")).title).toBe("Updated just now");
    // Icon-only buttons: a tooltip and an accessible name, the settings one a cog.
    const settings = screen.getByRole("button", { name: en.openSettings });
    expect(settings.title).toBe(en.openSettings);
    expect(screen.getByRole("button", { name: en.refreshLimits }).title).toBe(en.refreshLimits);
    expect(settings.querySelector("[data-icon=gear]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: en.refreshLimits }));
    await waitFor(() => expect(callsTo(b, "refresh")).toHaveLength(1));
    const popped: string[] = [];
    window.addEventListener("popstate", () => popped.push(window.location.pathname), { once: true });
    fireEvent.click(screen.getByRole("button", { name: en.openSettings }));
    expect(navigated).toBe(1);
    expect(window.location.pathname).toBe(pluginSettingsPath("usage-forecast"));
    expect(popped).toEqual(["/settings/plugins/usage-forecast"]);
  });
});

describe("percent mode: left (the default)", () => {
  it("shows the share left, mirrors the bar and keeps the tones of the share used", async () => {
    headerRow();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Current session", 42), weekly(7)])]) });
    render(HeaderLimits, {}, b, { settings: { headerShow: "bars", percentMode: "left" } });
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.querySelectorAll("[data-gauge]")).toHaveLength(2));
    expect(desktop(pill).textContent).toMatch(/^5H58%(2h|1h59m)W93%(3d|2d23h)$/);
    expect(pill.querySelector<HTMLElement>("[data-gauge] [aria-hidden] > span")!.style.width).toBe("58%");
    expect(pill.querySelector("[data-gauge]")!.getAttribute("title")).toMatch(/^5H: 58% left/);
    expect(phone(pill).textContent).toBe("5H58%");
  });

  it("a nearly used-up window shows little left in red", async () => {
    headerRow();
    const b = backend({ snapshot: snapshot([provider("codex", [runsOut("Current session", 95, 10), weekly(7)])]) });
    render(HeaderLimits, {}, b, { settings: { percentMode: "left" } });
    const pill = await screen.findByTestId("header-limits");
    await waitFor(() => expect(pill.querySelectorAll("[data-gauge]")).toHaveLength(2));
    const gauge = pill.querySelector<HTMLElement>("[data-gauge='Current session']")!;
    expect(gauge.textContent).toContain("5%");
    expect(gauge.dataset.tone).toBe("red");
  });
});
