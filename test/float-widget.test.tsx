// @vitest-environment jsdom
// The floating limits widget: off by default, one line per provider, the fold
// into a badge with two rings, the vertical drag and what it keeps per device.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FloatLimits, floatTopPx, parseFloatTop } from "../src/app/float-widget";
import { DAY_MS } from "../src/shared/windows";
import { backend, GROK, provider, render, snapshot, T, threadState, win } from "./app-fixtures";

const weekly = (used: number) => win("Weekly limit", used, { durationMs: 7 * DAY_MS, resetsAt: Date.now() + 3 * DAY_MS });
const two = () =>
  snapshot([
    provider("claude-code", [win("Current session", 41), weekly(38)]),
    provider("codex", [win("Current session", 5), weekly(22)]),
  ]);
const on = { floatWidget: "lines" };

beforeEach(() => window.history.replaceState(null, "", `/projects/p1/threads/${T}`));
afterEach(() => {
  cleanup();
  localStorage.clear();
  document.body.innerHTML = "";
});

describe("float position", () => {
  it("reads a stored share and falls back to mid-height", () => {
    expect(parseFloatTop(null)).toBe(0.5);
    expect(parseFloatTop("x")).toBe(0.5);
    expect(parseFloatTop("0.25")).toBe(0.25);
    expect(parseFloatTop("3")).toBe(1);
  });

  it("keeps the widget inside the window", () => {
    expect(floatTopPx(0.5, 800, 60)).toBe(400);
    expect(floatTopPx(0, 800, 60)).toBe(38);
    expect(floatTopPx(1, 800, 60)).toBe(762);
  });
});

describe("float widget", () => {
  it("is off by default", async () => {
    render(FloatLimits, {}, backend({ snapshot: two() }));
    await act(async () => {});
    expect(screen.queryByTestId("float-limits")).toBeNull();
  });

  it("stays off the plugin's settings page, which draws its preview", async () => {
    window.history.replaceState(null, "", "/settings/plugins/usage-forecast");
    render(FloatLimits, {}, backend({ snapshot: two() }), { settings: on });
    await act(async () => {});
    expect(screen.queryByTestId("float-limits")).toBeNull();
  });

  it("sits at the right edge: no right border, left corners round", async () => {
    render(FloatLimits, {}, backend({ snapshot: two() }), { settings: on });
    const cls = (await screen.findByTestId("float-limits")).className;
    expect(cls).toContain("border-r-0");
    expect(cls).toContain("rounded-l-lg");
  });

  it("F4: one line per provider, the thread's own first, percents in their tones", async () => {
    render(FloatLimits, {}, backend({ snapshot: two(), thread: threadState({ providerId: "codex" }) }), { settings: on });
    const widget = await screen.findByTestId("float-limits");
    await waitFor(() => expect(widget.querySelectorAll("[data-provider]")).toHaveLength(2));
    const lines = Array.from(widget.querySelectorAll<HTMLElement>("[data-provider]"));
    expect(lines.map((l) => l.textContent)).toEqual(["Codex5H5%W22%", "Claude5H41%W38%"]);
    expect(within(lines[1]!).getByText("41%").getAttribute("data-tone")).toBeTruthy();
    expect(widget.getAttribute("data-folded")).toBe("false");
    expect(widget.getAttribute("aria-label")).toMatch(/^Codex 5H 5% W 22% · Claude 5H 41% W 38%\./);
    expect(widget.style.top).toBe(`${floatTopPx(0.5, window.innerHeight, 0)}px`);
  });

  it("names a provider as bb does (UF-44)", async () => {
    render(FloatLimits, {}, backend({ snapshot: snapshot([provider("acp-grok", [win("Current session", 41)])]) }), { settings: on, providers: GROK });
    const widget = await screen.findByTestId("float-limits");
    await waitFor(() => expect(widget.querySelector("[data-provider]")?.textContent).toBe("Grok Build5H41%"));
    expect(widget.getAttribute("aria-label")).toMatch(/^Grok Build 5H 41%/);
  });

  it("shows the share left by the percent mode", async () => {
    render(FloatLimits, {}, backend({ snapshot: two(), thread: threadState({ providerId: "codex" }) }), { settings: { ...on, percentMode: "left" } });
    const widget = await screen.findByTestId("float-limits");
    await waitFor(() => expect(widget.querySelectorAll("[data-provider]")).toHaveLength(2));
    expect(Array.from(widget.querySelectorAll("[data-provider]")).map((l) => l.textContent)).toEqual(["Codex5H95%W78%", "Claude5H59%W62%"]);
    expect(widget.getAttribute("aria-label")).toMatch(/^Codex 5H 95% left W 78% left · /);
    fireEvent.click(widget);
    await waitFor(() => expect(widget.querySelector("[data-ring=outer]")?.getAttribute("data-arc")).toBe("95"));
    expect(widget.querySelector("[data-ring=inner]")?.getAttribute("data-arc")).toBe("78");
  });

  it("big numbers: the name over the two percents, each under its label and reset", async () => {
    render(FloatLimits, {}, backend({ snapshot: two(), thread: threadState({ providerId: "codex" }) }), {
      settings: { floatWidget: "big", percentMode: "left" },
    });
    const widget = await screen.findByTestId("float-limits");
    await waitFor(() => expect(widget.querySelectorAll("[data-provider]")).toHaveLength(2));
    expect(widget.getAttribute("data-style")).toBe("big");
    expect(Array.from(widget.querySelectorAll("[data-provider]")).map((l) => l.textContent!.replace(/2h|1h59m/, "R").replace(/3d|2d23h/, "R"))).toEqual(["Codex5HR95%WR78%", "Claude5HR59%WR62%"]);
    expect(within(widget.querySelector<HTMLElement>("[data-provider=claude-code]")!).getByText("59").getAttribute("data-tone")).toBeTruthy();
    fireEvent.click(widget);
    await waitFor(() => expect(widget.querySelector("[data-ring=outer]")?.getAttribute("data-arc")).toBe("95"));
  });

  it("is off for an unknown value", async () => {
    const b = backend({ snapshot: two() });
    render(FloatLimits, {}, b, { settings: { floatWidget: "huge" } });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("float-limits")).toBeNull();
  });

  it("F2: a press folds it into a badge with two rings and back, kept per device", async () => {
    render(FloatLimits, {}, backend({ snapshot: two() }), { settings: on });
    const widget = await screen.findByTestId("float-limits");
    await waitFor(() => expect(widget.querySelectorAll("[data-provider]").length).toBeGreaterThan(0));
    fireEvent.click(widget);
    expect(widget.getAttribute("data-folded")).toBe("true");
    await waitFor(() => expect(widget.querySelector("[data-ring=outer]")?.getAttribute("data-arc")).toBe("41"));
    expect(widget.querySelector("[data-ring=inner]")?.getAttribute("data-arc")).toBe("38");
    expect(localStorage.getItem("usage-forecast:float-folded")).toBe("1");
    cleanup();
    render(FloatLimits, {}, backend({ snapshot: two() }), { settings: on });
    const again = await screen.findByTestId("float-limits");
    expect(again.getAttribute("data-folded")).toBe("true");
    fireEvent.click(again);
    expect(again.getAttribute("data-folded")).toBe("false");
  });

  it("is dragged up or down without folding, and keeps the place", async () => {
    render(FloatLimits, {}, backend({ snapshot: two() }), { settings: on });
    const widget = await screen.findByTestId("float-limits");
    const start = parseFloat(widget.style.top);
    fireEvent.pointerDown(widget, { pointerId: 1, clientY: start });
    fireEvent.pointerMove(widget, { pointerId: 1, clientY: start - 100 });
    fireEvent.pointerUp(widget, { pointerId: 1, clientY: start - 100 });
    fireEvent.click(widget);
    expect(widget.getAttribute("data-folded")).toBe("false");
    expect(parseFloat(widget.style.top)).toBe(start - 100);
    expect(Number(localStorage.getItem("usage-forecast:float-top"))).toBeCloseTo((start - 100) / window.innerHeight, 2);
  });

  it("a small move is a press", async () => {
    render(FloatLimits, {}, backend({ snapshot: two() }), { settings: on });
    const widget = await screen.findByTestId("float-limits");
    fireEvent.pointerDown(widget, { pointerId: 1, clientY: 300 });
    fireEvent.pointerMove(widget, { pointerId: 1, clientY: 302 });
    fireEvent.pointerUp(widget, { pointerId: 1, clientY: 302 });
    fireEvent.click(widget);
    expect(widget.getAttribute("data-folded")).toBe("true");
  });

  it("moves by the arrow keys", async () => {
    render(FloatLimits, {}, backend({ snapshot: two() }), { settings: on });
    const widget = await screen.findByTestId("float-limits");
    fireEvent.keyDown(widget, { key: "ArrowUp" });
    expect(Number(localStorage.getItem("usage-forecast:float-top"))).toBeCloseTo(0.45, 2);
  });

  it("P4: says so without data", async () => {
    render(FloatLimits, {}, backend({ snapshot: snapshot([], { polledAt: null }) }), { settings: on });
    const widget = await screen.findByTestId("float-limits");
    expect(widget.textContent).toBe("—");
    expect(widget.getAttribute("aria-label")).toMatch(/^Usage limits: No limits data\./);
    fireEvent.click(widget);
    expect(widget.querySelector("svg")?.getAttribute("data-empty")).toBe("true");
  });

  it("is registered as an app overlay", async () => {
    const app = await loadPluginApp(() => import("../app"));
    expect(app.appOverlays.map((o) => o.id)).toContain("float-limits");
  });
});
