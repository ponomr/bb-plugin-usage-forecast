// @vitest-environment jsdom
// The settings page section and the formatters in both languages.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { en, ru } from "../src/app/i18n";
import {
  formatAgo,
  formatResetIn,
  formatSpan,
  formatTokens,
  providerName,
  shortTokens,
  shortWindowLabel,
  windowLabel,
} from "../src/app/format";
import { browserLang, LANG, LANGUAGE, resolveLang } from "../src/shared/setting-enums";
import { HOUR_MS } from "../src/shared/windows";
import { backend, callsTo, entry, GROK, provider, render, snapshot, win } from "./app-fixtures";

let Section: React.ComponentType<object>;
let Preview: React.ComponentType<object>;

beforeAll(async () => {
  const app = await loadPluginApp(() => import("../app"));
  expect(app.settingsSections.map((x) => x.id)).toEqual(["status", "preview"]);
  Section = app.settingsSections[0]!.component as React.ComponentType<object>;
  Preview = app.settingsSections[1]!.component as React.ComponentType<object>;
});

afterEach(cleanup);

describe("settings section", () => {
  it("summarises the settings, the providers and the recent compacts, and refreshes", async () => {
    const s = snapshot([provider("claude-code", []), provider("acp-cursor", [], { status: "not_installed" })], {
      pollError: "codex: boom",
      recentCompactions: [entry(1)],
    });
    const b = backend({ snapshot: s });
    render(Section, {}, b, { settings: { autoCompact: "idle", autoCompactThresholdPercent: 70, pollEvery: "3", contextLimitTokens: 120_000, codexContextLimitTokens: 250_000 } });
    const root = await screen.findByTestId("usage-settings");
    await waitFor(() => expect(root.textContent).toContain("Last poll: just now"));
    expect(root.textContent).toContain("Context limit: Claude Code auto, Codex 250k, otherwise 120k tokens. Auto compact: on, threshold 70% of the limit. Limits polled every 3 min.");
    expect(root.textContent).toContain("Poll error: codex: boom");
    expect(root.textContent).toContain("Claude Code: ok");
    expect(root.textContent).toContain("acp-cursor: not installed");
    expect(root.textContent).toContain("Provider usage");
    expect(screen.getAllByRole("listitem").some((li) => li.textContent?.includes("(Codex), auto: 85% → 30%"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Refresh now" }));
    await waitFor(() => expect(callsTo(b, "refresh")).toHaveLength(1));
  });

  it("names a provider as bb does (UF-44)", async () => {
    render(Section, {}, backend({ snapshot: snapshot([provider("acp-grok", [])], { recentCompactions: [entry(1, { providerId: "acp-grok" })] }) }), { providers: GROK });
    await waitFor(() => expect(screen.getByTestId("usage-settings").textContent).toContain("Grok Build: ok"));
    expect(screen.getByTestId("usage-settings").textContent).toContain("(Grok Build), auto");
  });

  it("shows auto compact off by default", async () => {
    render(Section, {}, backend({ snapshot: snapshot([], { polledAt: null }) }), { settings: {} });
    const root = await screen.findByTestId("usage-settings");
    expect(root.textContent).toContain("Auto compact: off. Limits polled automatically.");
    await waitFor(() => expect(root.textContent).toContain("Limits not polled yet"));
  });

  it("speaks Russian when the setting says so", async () => {
    render(Section, {}, backend(), { settings: { language: "ru" } });
    const root = await screen.findByTestId("usage-settings");
    expect(root.textContent).toContain("Авто-компакт: выкл. Опрос лимитов: авто.");
    await waitFor(() => expect(root.textContent).toContain("Последний опрос: только что"));
    expect(screen.getByRole("button", { name: "Обновить сейчас" })).toBeTruthy();
    expect(root.textContent).toContain("Claude Code: в порядке");
  });
});

describe("formatters", () => {
  const now = Date.UTC(2026, 10, 8, 12);

  it("formats spans, resets and ages", () => {
    expect(formatSpan(en, 20_000)).toBe("<1m");
    expect(formatSpan(en, 5 * 60_000)).toBe("5m");
    expect(formatSpan(en, 2 * HOUR_MS + 5 * 60_000)).toBe("2h 5m");
    expect(formatSpan(en, 4 * HOUR_MS)).toBe("4h");
    expect(formatSpan(en, 3 * 24 * HOUR_MS + 4 * HOUR_MS)).toBe("3d 4h");
    expect(formatSpan(en, 24 * HOUR_MS)).toBe("1d");
    expect(formatSpan(ru, 2 * 24 * HOUR_MS + 20 * HOUR_MS)).toBe("2д 20ч");
    expect(formatResetIn(en, null, now)).toBeNull();
    expect(formatResetIn(en, now - 1, now)).toBe("resets now");
    expect(formatResetIn(en, now + HOUR_MS, now)).toBe("resets in 1h");
    expect(formatAgo(en, now - 2 * 60_000, now)).toBe("2m ago");
    expect(formatAgo(ru, now - 2 * 60_000, now)).toBe("2м назад");
    expect(formatAgo(en, now - 10_000, now)).toBe("just now");
  });

  it("formats token counts", () => {
    expect(formatTokens(258_400)).toBe("258 400");
    expect(formatTokens(999)).toBe("999");
    expect(shortTokens(999)).toBe("999");
    expect(shortTokens(190_000)).toBe("190k");
    expect(shortTokens(1_000_000)).toBe("1M");
    expect(shortTokens(1_500_000)).toBe("1.5M");
  });

  it("names providers and windows", () => {
    expect(providerName(en, "codex")).toBe("Codex");
    expect(providerName(en, "toString")).toBe("toString");
    expect(windowLabel(en, "Fable", "fable")).toBe("Fable");
    expect(windowLabel(en, "Weekly limit", "opus")).toBe("W [opus]");
    expect(windowLabel(ru, "Weekly limit")).toBe("Нед");
    expect(shortWindowLabel(en, "Current session")).toBe("5H");
    expect(shortWindowLabel(en, "Weekly limit", "opus")).toBe("W [opus]");
    expect(shortWindowLabel(ru, "Current session")).toBe("5ч");
    expect(shortWindowLabel(en, "Fable")).toBe("F");
    expect(shortWindowLabel(en, "Fable", "fable")).toBe("F");
  });

  it("reads the language setting as auto unless it names a language (UF-37)", () => {
    expect(LANGUAGE.parse("ru")).toBe("ru");
    expect(LANGUAGE.parse("en")).toBe("en");
    expect(LANGUAGE.parse("de")).toBe("auto");
    expect(LANGUAGE.parse(undefined)).toBe("auto");
    expect(LANG.parse("auto")).toBe("en");
  });

  it("resolves auto by the browser language, English by default", () => {
    expect(browserLang("ru-RU")).toBe("ru");
    expect(browserLang("RU")).toBe("ru");
    expect(browserLang("ru")).toBe("ru");
    expect(browserLang("rus")).toBe("en");
    expect(browserLang("en-US")).toBe("en");
    expect(browserLang(undefined)).toBe("en");
    expect(resolveLang("auto", "ru")).toBe("ru");
    expect(resolveLang("auto", null)).toBe("en");
    expect(resolveLang("en", "ru")).toBe("en");
    expect(resolveLang("ru", null)).toBe("ru");
  });
});

describe("preview section", () => {
  const limits = () => snapshot([provider("claude-code", [win("Current session", 41), win("Weekly limit", 38)])]);
  const parts = (root: HTMLElement) =>
    Array.from(root.querySelectorAll<HTMLElement>("[data-part]")).map((p) => p.firstElementChild!.textContent);

  it("draws every display part live, marking the ones turned off", async () => {
    render(Preview, {}, backend({ snapshot: limits() }), { settings: { showBand: false, floatWidget: "off", headerShow: "off" } });
    const root = await screen.findByTestId("usage-preview");
    await waitFor(() => expect(root.querySelector("[data-testid=header-limits]")).toBeTruthy());
    expect(parts(root)).toEqual(["Header · off", "Sidebar icon", "Band above the composer · off", "Floating widget · off", "Limits card"]);
    expect(root.querySelector("[data-testid=header-limits]")!.getAttribute("data-style")).toBe("bars");
    expect(Array.from(root.querySelectorAll("[data-testid=band-preview] [data-window]")).map((w) => w.getAttribute("data-window"))).toEqual([
      "Current session",
      "Weekly limit",
    ]);
    expect(root.querySelector("[data-testid=limits-card]")).toBeTruthy();
    await waitFor(() => expect(root.querySelector("[data-testid=float-preview] [data-provider=claude-code]")).toBeTruthy());
    const panel = root.querySelector("[data-testid=float-preview]")!;
    expect(panel.getAttribute("data-style")).toBe("big");
    // In place, not at the window edge: a full border and four round corners.
    expect(panel.className).toContain("rounded-xl");
    expect(panel.className).not.toContain("border-r-0");
  });

  it("follows the chosen styles", async () => {
    render(Preview, {}, backend({ snapshot: limits() }), { settings: { headerShow: "bars", floatWidget: "lines" } });
    const root = await screen.findByTestId("usage-preview");
    await waitFor(() => expect(root.querySelector("[data-testid=header-limits]")?.getAttribute("data-style")).toBe("bars"));
    expect(root.querySelector("[data-testid=float-preview]")!.getAttribute("data-style")).toBe("lines");
    expect(parts(root)).toContain("Floating widget");
    cleanup();
    render(Preview, {}, backend({ snapshot: limits() }), { settings: { headerShow: "line" } });
    await waitFor(() => expect(document.querySelector("[data-testid=usage-preview] [data-testid=header-limits]")?.getAttribute("data-style")).toBe("line"));
  });
});
