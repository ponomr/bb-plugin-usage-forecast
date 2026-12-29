// @vitest-environment jsdom
// The footer ring: arc length, tone, the empty ring, and the store the
// overlay feeds for the icon, which renders outside the plugin slot.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, render as rtl, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IndicatorFeeder, getIndicatorState, setIndicatorState } from "../src/app/indicator-store";
import { STORED_LANGUAGE_KEY } from "../src/app/hooks";
import { RING_ICON, RingIcon, Rings } from "../src/app/ring-icon";
import { backend, forecastOf, GROK, host, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => {
  cleanup();
  setIndicatorState({ title: "Usage limits" });
});

const arc = (container: HTMLElement) => container.querySelector("[data-arc]");

describe("Rings", () => {
  it.each([
    [0, "0"],
    [34, "34"],
    [100, "100"],
    [130, "100"],
  ])("draws %i %% as an arc of %s", (used, drawn) => {
    const { container } = rtl(<Rings outer={{ percent: used, tone: "normal" }} inner={null} title="t" />);
    expect(arc(container)?.getAttribute("data-arc")).toBe(drawn);
    expect(arc(container)?.getAttribute("stroke-dasharray")).toBe(`${drawn} 100`);
  });

  it.each([
    ["normal", "rgb(22, 163, 74)", "rgb(74, 222, 128)"],
    ["amber", "rgb(234, 138, 12)", "rgb(251, 191, 36)"],
    ["red", "rgb(239, 68, 68)", "rgb(248, 113, 113)"],
  ] as const)("colours the arc for the %s tone inline, in light and dark", async (tone, light, dark) => {
    // Inline: the icon renders outside the plugin slot, where the scoped tone classes do not apply.
    const { container } = rtl(<Rings outer={{ percent: 50, tone }} inner={null} title="t" />);
    expect(arc(container)?.getAttribute("data-tone")).toBe(tone);
    expect((arc(container) as SVGElement).style.color).toBe(light);
    document.documentElement.classList.add("dark");
    await waitFor(() => expect((arc(container) as SVGElement).style.color).toBe(dark));
    document.documentElement.classList.remove("dark");
  });

  it("passes className to the root", () => {
    const { container } = rtl(<Rings outer={null} inner={null} title="t" className="size-5 text-muted" />);
    expect(container.querySelector("svg")?.getAttribute("class")).toContain("size-5 text-muted");
  });

  it("RingIcon draws two rings: 5-hour outside, weekly inside", () => {
    const { container } = rtl(<RingIcon />);
    act(() =>
      setIndicatorState({ title: "Claude Code · 5H: 92%, critical", outer: { percent: 92, tone: "red" }, inner: { percent: 41, tone: "normal" } }),
    );
    expect(container.querySelector("svg")?.getAttribute("data-style")).toBe("rings");
    expect(container.querySelector("[data-ring=outer]")?.getAttribute("data-arc")).toBe("92");
    expect(container.querySelector("[data-ring=inner]")?.getAttribute("data-arc")).toBe("41");
    expect(container.querySelector("[data-ring=inner]")?.getAttribute("data-tone")).toBe("normal");
    expect(container.querySelector("title")?.textContent).toBe("Claude Code · 5H: 92%, critical");
  });

  // UF-54: the weekly ring has a part per day; a dash list is dash, gap, dash, gap…
  it.each([
    [0, 0, 0],
    [1, 0, 0.2],
    [50, 3, 0.5],
    [100, 7, 0],
  ])("fills the weekly ring: %s percent is %s whole days and %s of the next", (percent, days, rest) => {
    const { container } = rtl(<Rings outer={null} inner={{ percent, tone: "red" }} title="t" />);
    const circle = container.querySelector("[data-ring=inner]");
    expect(circle?.getAttribute("pathLength")).toBe("7");
    const dashes = (circle?.getAttribute("stroke-dasharray") ?? "").split(" ").map(Number).filter((_, i) => i % 2 === 0);
    const day = 0.77;
    expect(dashes).toHaveLength(days + 1);
    expect(dashes.slice(0, days).every((d) => d === day)).toBe(true);
    expect(dashes[days]).toBeCloseTo(rest * day, 2);
  });

  it("P4: two rings without data are one dashed track", () => {
    const { container } = rtl(<Rings outer={null} inner={null} title="Usage limits: No limits data" />);
    expect(arc(container)).toBeNull();
    expect(container.querySelector("title")?.textContent).toBe("Usage limits: No limits data");
    expect(container.querySelector("svg")?.getAttribute("data-empty")).toBe("true");
    expect(container.querySelectorAll("circle")).toHaveLength(1);
    expect(container.querySelector("circle")?.getAttribute("stroke-dasharray")).toBeTruthy();
  });
});

describe("IndicatorFeeder", () => {
  it("names a provider as bb does (UF-44)", async () => {
    render(IndicatorFeeder, {}, backend({ snapshot: snapshot([provider("acp-grok", [win("Current session", 40)])]) }), { providers: GROK });
    await waitFor(() => expect(getIndicatorState().title).toMatch(/^Grok Build · 5H: 40%/));
    cleanup();
    // Only a model's window: the title of the worst window alone.
    render(IndicatorFeeder, {}, backend({ snapshot: snapshot([provider("acp-grok", [win("Fast", 41, { model: "fast" })])]) }), { providers: GROK });
    await waitFor(() => expect(getIndicatorState().title).toMatch(/^Grok Build · .*41%/));
  });

  it("names the host of the provider whose rings it draws (UF-44)", async () => {
    const models = provider("acp-antigravity", [win("Gemini Models: Five Hour Limit", 99, { model: "Gemini" })]);
    const s = snapshot([], { hosts: [host("server", [models]), host("laptop", [provider("codex", [win("Current session", 40)])])] });
    render(IndicatorFeeder, {}, backend({ snapshot: s }));
    await waitFor(() => expect(getIndicatorState().title).toMatch(/^laptop · Codex · 5H: 40%/));
    expect(getIndicatorState().outer?.percent).toBe(40);
  });

  const critical = () =>
    snapshot([], {
      hosts: [
        host("server", [provider("codex", [win("Weekly limit", 40)])], { primary: true }),
        host("laptop", [provider("claude-code", [win("Current session", 92, { forecast: { ...forecastOf(150)!, current: { projectedPercent: 150, runOutAt: Date.now() + 10 * 60_000 } } })])]),
      ],
    });

  it("writes the rings of the provider with the worst window and an English title by default", async () => {
    render(IndicatorFeeder, {}, backend({ snapshot: critical() }));
    await waitFor(() => expect(getIndicatorState().outer?.percent).toBe(92));
    expect(getIndicatorState().outer?.tone).toBe("red");
    expect(getIndicatorState().title).toMatch(/^laptop · Claude Code · 5H: 92%, critical$/);
  });

  it("draws the share left by the percent mode, in the same tones", async () => {
    render(IndicatorFeeder, {}, backend({ snapshot: critical() }), { settings: { percentMode: "left" } });
    await waitFor(() => expect(getIndicatorState().outer?.percent).toBe(8));
    expect(getIndicatorState().outer?.tone).toBe("red");
    expect(getIndicatorState().title).toMatch(/^laptop · Claude Code · 5H: 8% left, critical$/);
  });

  it("writes a Russian title when the settings say so", async () => {
    render(IndicatorFeeder, {}, backend({ snapshot: critical() }), { settings: { language: "ru" } });
    await waitFor(() => expect(getIndicatorState().title).toMatch(/^laptop · Claude Code · 5ч: 92%, критично$/));
  });

  it("remembers the language for the app's setup, and leaves it alone before the settings load", async () => {
    localStorage.removeItem(STORED_LANGUAGE_KEY);
    render(IndicatorFeeder, {}, backend({ snapshot: critical() }));
    await waitFor(() => expect(getIndicatorState().outer).toBeTruthy());
    expect(localStorage.getItem(STORED_LANGUAGE_KEY)).toBeNull();
    cleanup();
    render(IndicatorFeeder, {}, backend({ snapshot: critical() }), { settings: { language: "ru" } });
    await waitFor(() => expect(localStorage.getItem(STORED_LANGUAGE_KEY)).toBe("ru"));
    localStorage.removeItem(STORED_LANGUAGE_KEY);
  });

  it("writes the 5-hour and weekly rings of the worst window's provider", async () => {
    const s = snapshot([provider("codex", [win("Current session", 30), win("Weekly limit", 60)])]);
    render(IndicatorFeeder, {}, backend({ snapshot: s }));
    await waitFor(() => expect(getIndicatorState().outer?.percent).toBe(30));
    expect(getIndicatorState().inner?.percent).toBe(60);
    expect(getIndicatorState().title).toMatch(/^Codex · 5H: 30%.* · W: 60%/);
  });

  it("is registered with the icon", async () => {
    const app = await loadPluginApp(() => import("../app"));
    expect(app.icons.map((i) => i.name)).toContain(RING_ICON);
    expect(app.appOverlays.map((o) => o.id)).toContain("indicator-feeder");
  });
});

it("clamps a negative reading to an empty ring without losing its tone", () => {
  const { container } = rtl(<Rings outer={{ percent: -1, tone: "amber" }} inner={null} title="t" />);
  expect(arc(container)?.getAttribute("data-arc")).toBe("0");
  expect(arc(container)?.getAttribute("data-tone")).toBe("amber");
});
