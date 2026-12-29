// @vitest-environment jsdom
// The card the footer ring opens: host headings only with several hosts, a
// shared account once with the hosts it is also on, and the band's rows.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "../src/app/i18n";
import { windowNote, windowView } from "../src/app/model";
import { SidebarCard } from "../src/app/sidebar-card";
import { STORED_LANGUAGE_KEY } from "../src/app/hooks";
import { IndicatorFeeder } from "../src/app/indicator-store";
import { HOUR_MS } from "../src/shared/windows";
import { backend, callsTo, GROK, host, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => cleanup());

const props = { dismiss: () => {} };

const card = () => screen.getByTestId("limits-card");

describe("SidebarCard", () => {
  it("with two hosts shows one host at a time, picked by tabs", async () => {
    const b = backend({
      snapshot: snapshot([], {
        hosts: [
          host("server", [provider("codex", [win("Weekly limit", 40)])], { primary: true }),
          host("laptop", [provider("claude-code", [win("Current session", 70)])]),
        ],
      }),
    });
    render(SidebarCard, props, b);
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(2));
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["server", "laptop"]);
    // It opens on the host of the ring's worst window.
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("laptop");
    expect(card().querySelectorAll("[data-host]")).toHaveLength(1);
    expect(within(card().querySelector('[data-host="laptop"]')!).getByText("Claude Code")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "server" }));
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("server");
    expect(card().querySelector('[data-host="laptop"]')).toBeNull();
    expect(within(card().querySelector('[data-host="server"]')!).getByText("Codex")).toBeTruthy();
  });

  it("UF-17: a host whose poll failed keeps its tab with stale data, its time and the error", async () => {
    const b = backend({
      snapshot: snapshot([], {
        hosts: [
          host("server", [provider("codex", [win("Weekly limit", 40)])], { primary: true }),
          host("laptop", [provider("claude-code", [win("Current session", 70)], { status: "error", message: "spawn failed" })], {
            pollError: "claude-code: spawn failed",
          }),
        ],
      }),
    });
    render(SidebarCard, props, b);
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(2));
    fireEvent.click(screen.getByRole("tab", { name: "laptop" }));
    const section = card().querySelector('[data-host="laptop"]')!;
    expect(within(section as HTMLElement).getByText("Claude Code")).toBeTruthy();
    expect(section.textContent).toMatch(/Host unavailable, data from/);
    expect(section.textContent).toContain("Poll failed: claude-code: spawn failed");
    expect(screen.queryByTestId("hosts-unavailable")).toBeNull();
  });

  it("big numbers: label and reset over the percent, tabs and actions stay, left or used", async () => {
    const b = () =>
      backend({
        snapshot: snapshot([], {
          cardStyle: "big",
          hosts: [
            host("server", [provider("codex", [win("Current session", 30), win("Weekly limit", 40)])], { primary: true }),
            host("laptop", [provider("claude-code", [win("Current session", 70), win("Weekly limit", 0, { resetsAt: null })])]),
          ],
        }),
      });
    render(SidebarCard, props, b(), { settings: { percentMode: "left" } });
    await waitFor(() => expect(card().querySelector("[data-style=big]")).not.toBeNull());
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    const claude = card().querySelector<HTMLElement>("[data-provider=claude-code] ul")!;
    const texts = (el: HTMLElement) => Array.from(el.querySelectorAll("[data-window]")).map((w) => w.textContent!.replace(/^(5H|W)(2h|1h59m)/, "$1 2h "));
    // A window that has not started has no reset to name.
    expect(texts(claude)).toEqual(["5H 2h 30%", "W—"]);
    expect(card().querySelector("[data-provider] [aria-hidden]")).toBeNull();
    expect(screen.getByTestId("card-age")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "server" }));
    expect(texts(card().querySelector<HTMLElement>("[data-provider=codex]")!)).toEqual(["5H 2h 70%", "W 2h 60%"]);
    cleanup();
    render(SidebarCard, props, b(), { settings: { percentMode: "used" } });
    await waitFor(() => expect(card().querySelector("[data-style=big]")).not.toBeNull());
    expect(texts(card().querySelector<HTMLElement>("[data-provider=claude-code]")!)[0]).toBe("5H 2h 70%");
  });

  it("big numbers: a model's own window is a line under the two columns; without a 5-hour and a weekly window the first two are large", async () => {
    const own = (label: string, used: number) => win(label, used, { model: label.toLowerCase() });
    const b = backend({
      snapshot: snapshot([provider("claude-code", [win("Current session", 30), own("Fable", 45), win("Weekly limit", 40)]), provider("acp-x", [own("One", 10), own("Two", 20), own("Three", 30)])], {
        cardStyle: "big",
      }),
    });
    render(SidebarCard, props, b, { settings: { percentMode: "left" } });
    await waitFor(() => expect(card().querySelectorAll("[data-style=big]")).toHaveLength(2));
    const lists = (id: string) =>
      Array.from(card().querySelectorAll(`[data-provider=${id}] ul`)).map((ul) => Array.from(ul.querySelectorAll<HTMLElement>("[data-window]")).map((w) => w.dataset.window));
    expect(lists("claude-code")).toEqual([["Current session", "Weekly limit"], ["Fable"]]);
    expect(card().querySelector("[data-window=Fable]")!.textContent).toMatch(/^Fable.*55%(2h|1h59m)$/);
    expect(lists("acp-x")).toEqual([["One", "Two"], ["Three"]]);
  });

  it("rings: the percent inside, label and reset beside it, a model's own window with a small ring in its line", async () => {
    const windows = [win("Current session", 30), win("Weekly limit", 0, { resetsAt: null, forecast: null }), win("Fable", 45, { model: "fable" })];
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("claude-code", windows)], { cardStyle: "rings" }) }), { settings: { percentMode: "left" } });
    await waitFor(() => expect(card().querySelector("[data-style=rings]")).not.toBeNull());
    const [five, week, fable] = Array.from(card().querySelectorAll("[data-window]"));
    expect(five!.querySelector("[data-ring] text")?.textContent).toBe("70");
    expect(five!.textContent).toMatch(/^705H(2h|1h59m)$/);
    // Not started: a dashed ring with a dash.
    expect(week!.querySelector("[data-ring]")?.getAttribute("data-ring")).toBe("none");
    expect(fable!.querySelector("[data-ring]")?.getAttribute("data-ring")).toBe("55");
    expect(fable!.textContent).toMatch(/^Fable.*55%/);
  });

  it("rows by default", async () => {
    render(SidebarCard, props, backend());
    await waitFor(() => expect(card().querySelector("[data-style=rows]")).not.toBeNull());
  });

  it("with one host has no tabs", async () => {
    render(SidebarCard, props, backend());
    await waitFor(() => expect(card().querySelector("[data-provider]")).not.toBeNull());
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("lists a shared account in each host's tab, with the other hosts", async () => {
    const shared = (sharedWith: string) => provider("claude-code", [win("Current session", 30)], { sharedWith: [sharedWith] });
    const b = backend({
      snapshot: snapshot([], { hosts: [host("server", [shared("laptop")], { primary: true }), host("laptop", [shared("server")])] }),
    });
    render(SidebarCard, props, b);
    await waitFor(() => expect(screen.getByTestId("provider-name").getAttribute("title")).toBe("also laptop"));
    expect(card().querySelectorAll('[data-provider="claude-code"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole("tab", { name: "laptop" }));
    expect(screen.getByTestId("provider-name").getAttribute("title")).toBe("also server");
    expect(card().querySelectorAll('[data-provider="claude-code"]')).toHaveLength(1);
  });

  it("names a provider as bb does (UF-44)", async () => {
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("acp-grok", [win("Current session", 30)])]) }), { providers: GROK });
    await waitFor(() => expect(screen.getByTestId("provider-name").textContent).toBe("Grok Build"));
  });

  it("puts the plan with its multiplier into the name's tooltip, not on the card", async () => {
    const b = backend({ snapshot: snapshot([provider("claude-code", [win("Current session", 30)], { planLabel: "Max", planMultiplier: 20 })]) });
    render(SidebarCard, props, b);
    await waitFor(() => expect(screen.getByTestId("provider-name").getAttribute("title")).toBe("Max 20×"));
    expect(card().textContent).not.toContain("Max 20×");
  });

  it("without any ok provider says there is no data", async () => {
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("codex", [], { status: "not_installed" })]) }));
    await waitFor(() => expect(card().textContent).toContain(en.noLimitsData));
  });

  it("puts a window on one line and keeps the band's note in its tooltip", async () => {
    const w = win("Current session", 40);
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("codex", [w])]) }));
    const now = Date.now();
    await waitFor(() => expect(card().querySelector('[data-window="Current session"]')).not.toBeNull());
    const row = card().querySelector('[data-window="Current session"]')!;
    const note = windowNote(en, windowView(w, now), now);
    expect(row.getAttribute("title")).toContain(note);
    expect(row.textContent).not.toContain(note);
    expect(row.textContent).toContain("5H");
    expect(row.textContent).toContain("40%");
    expect(screen.queryByTestId("window-runs-out")).toBeNull();
  });

  it("counts down to the reset on the window's line, the local time in its tooltip", async () => {
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]) }));
    await waitFor(() => expect(screen.getByTestId("window-reset").className).toContain("whitespace-nowrap"));
    const reset = screen.getByTestId("window-reset");
    expect(reset.textContent).toMatch(/^(\d+d)?\s?(\d+h)?\s?(\d+m)?$/);
    expect(reset.textContent).not.toMatch(/:/);
    expect(reset.firstElementChild!.getAttribute("title")).toMatch(/\d{1,2}:\d{2}/);
  });

  it("draws no pace ticks on the bars", async () => {
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("codex", [win("Current session", 40)])]) }));
    await waitFor(() => expect(card().querySelector('[data-window="Current session"]')).not.toBeNull());
    expect(card().querySelector("[data-even], [data-marker]")).toBeNull();
  });

  it("shows a dash for a window that has not started, in both modes", async () => {
    const idle = win("Current session", 0, { resetsAt: null });
    for (const percentMode of ["left", "used"]) {
      render(SidebarCard, props, backend({ snapshot: snapshot([provider("claude-code", [idle])]) }), { settings: { percentMode } });
      await waitFor(() => expect(screen.getByTestId("window-not-started").textContent).toBe("—"));
      expect(card().querySelector('[data-window="Current session"]')!.textContent).not.toContain("%");
      expect(screen.getByTestId("window-reset").textContent).toBe("");
      cleanup();
    }
  });

  it("shows only the data's age before the buttons, the sentence in its tooltip", async () => {
    render(SidebarCard, props, backend());
    await waitFor(() => expect(screen.getByTestId("card-age").getAttribute("title")).toMatch(/^Updated /));
    expect(screen.getByTestId("card-age").textContent).not.toContain("Updated");
  });

  it("shows the share left in left mode", async () => {
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("codex", [win("Current session", 15)])]) }), { settings: { percentMode: "left" } });
    await waitFor(() => expect(card().querySelector('[data-window="Current session"]')!.textContent).toContain("85%"));
  });

  it("spells out a window that runs out before its reset", async () => {
    const w = win("Current session", 80, {
      forecast: { status: "running", current: { projectedPercent: 140, runOutAt: Date.now() + HOUR_MS }, learned: null, main: "current", early: false, warning: true },
    });
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("codex", [w])]) }));
    await waitFor(() => expect(screen.getByTestId("window-runs-out").textContent).toMatch(/^runs out (at )?\S/));
  });

  it("keeps a label with no short form whole", async () => {
    render(SidebarCard, props, backend({ snapshot: snapshot([provider("claude-code", [win("Fable", 34)])]) }));
    await waitFor(() => expect(card().querySelector('[data-window="Fable"]')).not.toBeNull());
    expect(card().querySelector('[data-window="Fable"]')!.textContent).toContain("Fable");
  });

  it("is registered as the footer disclosure with the ring", async () => {
    const app = await loadPluginApp(() => import("../app"));
    const item = app.experimentalSidebarFooterItems.find((i) => i.id === "limits");
    expect(item).toMatchObject({ kind: "disclosure", label: "Usage limits", icon: "usage-forecast/ring" });
  });

  it("registers its titles in the language this device saw last", async () => {
    localStorage.setItem(STORED_LANGUAGE_KEY, "ru");
    try {
      const app = await loadPluginApp(() => import("../app"));
      expect(app.experimentalSidebarFooterItems.find((i) => i.id === "limits")).toMatchObject({ label: "Лимиты" });
      expect(app.settingsSections.map((s) => s.title)).toEqual(["Состояние", "Как это выглядит"]);
      expect(app.homepageSections.map((s) => s.title)).toEqual(["Токены"]);
    } finally {
      localStorage.removeItem(STORED_LANGUAGE_KEY);
    }
  });
});

describe("SidebarCard, account pool", () => {
  const pooled = (position: "first" | "after") =>
    snapshot([], {
      hosts: [
        host("server", [provider("codex", [win("Weekly limit", 40)])], { primary: true }),
        host("laptop", [provider("claude-code", [win("Current session", 70)])]),
      ],
      pool: {
        position,
        polledAt: Date.now(),
        pollError: null,
        accounts: [
          { ...provider("codex", [win("Current session", 10)]), accountId: "aaaaaaaaaaaa", number: 1, count: 2, picked: true },
          { ...provider("codex", [], { status: "error", message: "timed out" }), accountId: "bbbbbbbbbbbb", number: 2, count: 2 },
        ],
      },
    });

  it("first: the pool is the first tab and opens by default, its accounts numbered", async () => {
    render(SidebarCard, props, backend({ snapshot: pooled("first") }));
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(3));
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Pool", "server", "laptop"]);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Pool");
    const section = card().querySelector('[data-host="~pool"]') as HTMLElement;
    expect(within(section).getByText("Codex 1")).toBeTruthy();
    expect(within(section).getByText("Codex 2")).toBeTruthy();
    expect(section.textContent).toContain("timed out");
  });

  it("marks the account the pool gives new chats (UF-34)", async () => {
    render(SidebarCard, props, backend({ snapshot: pooled("first") }));
    await waitFor(() => expect(screen.getAllByTestId("pool-pick")).toHaveLength(1));
    const mark = screen.getByTestId("pool-pick");
    expect(mark.textContent).toBe(`✓ ${en.poolPick}`);
    expect(mark.title).toBe(en.poolPickHint);
    expect(mark.closest("[data-provider]")!.textContent).toContain("Codex 1");
  });

  it("dates the pool's last readings of an account it could not read (UF-35)", async () => {
    const s = pooled("first");
    const measuredAt = Date.now() - 2 * HOUR_MS;
    s.pool!.accounts[1] = { ...s.pool!.accounts[1]!, measuredAt, windows: [win("Weekly limit", 30)] };
    render(SidebarCard, props, backend({ snapshot: s }));
    await waitFor(() => expect(card().querySelector('[data-host="~pool"]')).not.toBeNull());
    const second = card().querySelectorAll('[data-host="~pool"] [data-provider]')[1] as HTMLElement;
    expect(second.textContent).toContain("timed out");
    expect(second.textContent).toContain("No fresh data, from");
    expect(second.querySelector('[data-window="Weekly limit"]')).not.toBeNull();
  });

  it("after: the pool is the last tab and the card opens on a machine", async () => {
    render(SidebarCard, props, backend({ snapshot: pooled("after") }));
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(3));
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["server", "laptop", "Pool"]);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("laptop");
  });
});

describe("hidden providers (UF-11)", () => {
  it("leaves hidden providers out of the card; all hidden is the empty state (AE4)", async () => {
    const s = snapshot([provider("claude-code", [win("Current session", 30)]), provider("codex", [win("Weekly limit", 97)])]);
    render(SidebarCard, props, backend({ snapshot: s }), { settings: { hiddenProviders: "codex" } });
    await waitFor(() => expect(card().querySelector('[data-provider="claude-code"]')).not.toBeNull());
    expect(card().querySelector('[data-provider="codex"]')).toBeNull();
    cleanup();
    render(SidebarCard, props, backend({ snapshot: s }), { settings: { hiddenProviders: "codex, claude-code" } });
    await waitFor(() => expect(within(card()).getByText(en.noLimitsData)).toBeTruthy());
    expect(card().querySelector("[data-provider]")).toBeNull();
  });
});

describe("SidebarCard, tokens", () => {
  it("are not on the card (к1); the band and the CLI keep them", async () => {
    const b = backend({
      snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]),
      tokens: async () => ({ thread: null, providers: [{ providerId: "codex", today: { work: 310_000, all: 0 }, month: { work: 4_200_000, all: 0 } }], backfillDone: true }),
    });
    render(SidebarCard, props, b);
    await waitFor(() => expect(card().querySelector('[data-provider="codex"]')).not.toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(card().textContent).not.toContain("4.2M");
    expect(callsTo(b, "tokens")).toHaveLength(0);
  });
});

describe("language auto (UF-37)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(STORED_LANGUAGE_KEY);
  });

  it("follows the browser while the setting is auto and reports it to the server", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("ru-RU");
    const b = backend();
    render(IndicatorFeeder, {}, b, { settings: { language: "auto" } });
    await waitFor(() => expect(callsTo(b, "setClientLanguage")).toEqual([{ method: "setClientLanguage", input: { lang: "ru" } }]));
    expect(localStorage.getItem(STORED_LANGUAGE_KEY)).toBe("ru");
    cleanup();
    render(SidebarCard, props, backend(), { settings: { language: "auto" } });
    await waitFor(() => expect(card().querySelector('[data-window="Current session"]')).not.toBeNull());
    expect(card().querySelector('[data-window="Current session"]')!.textContent).toContain("5ч");
  });

  it("keeps a chosen language and reports nothing", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("ru-RU");
    const b = backend();
    render(IndicatorFeeder, {}, b, { settings: { language: "en" } });
    await waitFor(() => expect(localStorage.getItem(STORED_LANGUAGE_KEY)).toBe("en"));
    expect(callsTo(b, "setClientLanguage")).toEqual([]);
  });
});
