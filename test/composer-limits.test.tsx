// @vitest-environment jsdom
// The limits at the composer: the tile beside the model picker (or by the
// microphone when bb's row is not as known), the line over a folded phone
// composer, and the card both open.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { composerView } from "../src/app/header-model";
import { en } from "../src/app/i18n";
import { DAY_MS, HOUR_MS } from "../src/shared/windows";
import { backend, host, provider, render, snapshot, threadState, win } from "./app-fixtures";

let Tile: React.ComponentType<object>;
let Line: React.ComponentType<object>;

beforeAll(async () => {
  const { composerCustomizations } = await loadPluginApp(() => import("../app"));
  const own = composerCustomizations[0]!;
  Tile = own.actions![0]!.component as React.ComponentType<object>;
  Line = own.banners!.find((b) => b.id === "limits-line")!.component as React.ComponentType<object>;
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const weekly = (used: number) => win("Weekly limit", used, { durationMs: 7 * DAY_MS, resetsAt: Date.now() + 3 * DAY_MS });
const fable = () => win("Fable", 60, { model: "fable", durationMs: 7 * DAY_MS, resetsAt: Date.now() + 3 * DAY_MS });
const two = () => snapshot([provider("claude-code", [win("Current session", 36), weekly(82), fable()]), provider("codex", [win("Current session", 9), weekly(53)])]);
const settings = (composerLimits: string, over = {}) => ({ composerLimits, showBand: false, percentMode: "left", ...over });

function phone() {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
}

/** bb's action row around the action: the "+" and model group first, then the group the action is in. */
function inRow(Action: React.ComponentType<object>) {
  return function Row() {
    return (
      <div data-promptbox-action-row="">
        <div data-promptbox-standard-actions="" data-testid="model-side">
          <button type="button">Opus 5.6</button>
        </div>
        <div data-promptbox-standard-actions="" data-testid="mic-side">
          <Action />
        </div>
      </div>
    );
  };
}

describe("composer view", () => {
  const thread = (providerId: string) => ({ providerId, hostId: null });

  it("is the thread's own provider and never another in its place", () => {
    const own = composerView(en, two(), thread("claude-code"), Date.now());
    expect([own?.own?.session?.usedPercent, own?.own?.weekly?.usedPercent]).toEqual([36, 82]);
    expect(own?.others.map((p) => p.providerId)).toEqual(["codex"]);
    const none = composerView(en, two(), thread("acp-grok"), Date.now());
    expect(none?.own).toBeNull();
    expect(none?.others.map((p) => p.providerId).sort()).toEqual(["claude-code", "codex"]);
  });

  it("is null while the limits or the thread load, and leaves hidden providers out", () => {
    expect(composerView(en, undefined, thread("codex"), Date.now())).toBeNull();
    expect(composerView(en, two(), undefined, Date.now())).toBeNull();
    expect(composerView(en, two(), thread("claude-code"), Date.now(), ["codex"])?.others).toEqual([]);
  });

  it("drops the forecast of a host that cannot be read and says since when", () => {
    const s = snapshot([], { hosts: [host("server", [provider("codex", [win("Current session", 40)])], { connected: false })] });
    const view = composerView(en, s, { providerId: "codex", hostId: "server" }, Date.now());
    expect(view?.staleSince).not.toBeNull();
    expect(view?.own?.session?.forecast).toBeNull();
  });
});

describe("composer tile", () => {
  it("draws nothing and asks for nothing while the setting is off, the default", async () => {
    const b = backend({ snapshot: two() });
    render(inRow(Tile), {}, b, { settings: {} });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId("composer-limits")).toBeNull();
    expect(b.calls).toEqual([]);
  });

  it.each(["bars", "rings"])("%s stand at the end of the model's group, the share left", async (mode) => {
    render(inRow(Tile), {}, backend({ snapshot: two() }), { settings: settings(mode) });
    const tile = await within(screen.getByTestId("model-side")).findByTestId("composer-limits");
    expect(tile.querySelector("[data-style]")?.getAttribute("data-style")).toBe(mode);
    expect(Array.from(tile.querySelectorAll("[data-window]")).map((w) => w.textContent)).toEqual(mode === "bars" ? ["5H64%", "W18%"] : ["5H64", "W18"]);
    expect(tile.getAttribute("aria-label")).toMatch(/^Claude Code · .*64% left.*18% left/);
    expect(tile.closest("[data-bb-plugin-root]")?.parentElement).toBe(screen.getByTestId("model-side"));
    expect(within(screen.getByTestId("mic-side")).queryByTestId("composer-limits")).toBeNull();
  });

  it("stays by the microphone when bb's row is not as known", async () => {
    render(Tile, {}, backend({ snapshot: two() }), { settings: settings("bars") });
    const tile = await screen.findByTestId("composer-limits");
    expect(tile.closest("[data-place=microphone]")).toBeTruthy();
  });

  it("is absent for a provider without limits", async () => {
    const b = backend({ snapshot: two(), thread: threadState({ providerId: "acp-grok" }) });
    render(inRow(Tile), {}, b, { settings: settings("bars") });
    await waitFor(() => expect(b.calls.some((c) => c.method === "thread")).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId("composer-limits")).toBeNull();
  });

  it("shows a dash for a window that has not started, and a used-up one as a red ring", async () => {
    const idle = win("Current session", 0, { resetsAt: null, forecast: null });
    render(inRow(Tile), {}, backend({ snapshot: snapshot([provider("claude-code", [idle, weekly(100)])]) }), { settings: settings("rings") });
    const tile = await screen.findByTestId("composer-limits");
    expect(Array.from(tile.querySelectorAll("[data-ring]")).map((r) => [r.getAttribute("data-ring"), r.getAttribute("data-tone"), r.textContent])).toEqual([
      ["none", "muted", "—"],
      ["0", "red", "0"],
    ]);
  });

  it("keeps the focus in the editor at the press", async () => {
    render(inRow(Tile), {}, backend({ snapshot: two() }), { settings: settings("bars") });
    // False: the default, which moves the focus, was prevented.
    expect(fireEvent.mouseDown(await screen.findByTestId("composer-limits"))).toBe(false);
  });
});

describe("composer line", () => {
  it("shows the windows and the context over a folded phone composer", async () => {
    phone();
    const thread = threadState({ autoCompact: { ...threadState().autoCompact, enabled: true } });
    render(Line, {}, backend({ snapshot: two(), thread }), { layout: "compact", settings: settings("rings") });
    const line = await screen.findByTestId("composer-line");
    await waitFor(() => expect(Array.from(line.querySelectorAll("[data-window]")).map((w) => w.textContent)).toEqual(["5H64%", "W18%", "used60%"]));
    // The tick stands where auto-compact acts.
    expect(line.querySelector("[data-window=context] path")?.getAttribute("transform")).toContain(`rotate(${76 * 3.6} `);
    expect(line.getAttribute("aria-label")).toContain("Context: 60% used");
  });

  it.each([
    ["the open composer", "expanded", true, settings("bars")],
    ["a desktop", "compact", false, settings("bars")],
    ["the band on", "compact", true, settings("bars", { showBand: true })],
    ["the setting off", "compact", true, settings("off")],
  ] as const)("is absent with %s", async (_name, layout, small, values) => {
    if (small) phone();
    render(Line, {}, backend({ snapshot: two() }), { layout, settings: values });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("composer-line")).toBeNull();
  });
});

describe("composer card", () => {
  /** The tile and the banner of one composer; `tile` false is the composer folded under the open card. */
  let fold: () => void;
  function Composer() {
    const [tile, setTile] = React.useState(true);
    fold = () => setTile(false);
    const Row = React.useMemo(() => inRow(Tile), []);
    return (
      <>
        <Line />
        {tile ? <Row /> : null}
      </>
    );
  }

  async function open(over: Parameters<typeof backend>[0] = {}) {
    render(Composer, {}, backend({ snapshot: two(), ...over }), { settings: settings("bars") });
    const tile = await screen.findByTestId("composer-limits");
    fireEvent.click(tile);
    return { tile, card: await screen.findByTestId("composer-limits-card") };
  }

  it("lists every window with its reset and forecast, the context and the other providers", async () => {
    const { tile, card } = await open();
    expect(tile.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(card);
    expect(card.textContent).toContain("Claude Code · left");
    const windows = Array.from(card.querySelectorAll("[data-window]"));
    expect(windows.map((w) => w.getAttribute("data-window"))).toEqual(["Current session", "Weekly limit", "Fable", "context"]);
    expect(windows[0]!.textContent).toMatch(/64%resets in 2h · .*Lasts, ~64% left$/);
    expect(windows[3]!.textContent).toContain("60% used");
    expect(windows[3]!.textContent).toContain("90k / 150k");
    // Auto-compact is off here: no threshold is named.
    expect(windows[3]!.textContent).not.toContain("Auto compact");
    expect(within(card).getByTestId("composer-limits-others").textContent).toMatch(/Codex.*91%.*47%/);
  });

  it("closes by Escape and by ✕ with the focus back on the tile, by a press outside and by a second press", async () => {
    const { tile } = await open();
    const gone = () => expect(screen.queryByTestId("composer-limits-card")).toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    gone();
    expect(document.activeElement).toBe(tile);
    fireEvent.click(tile);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    gone();
    expect(document.activeElement).toBe(tile);
    fireEvent.click(tile);
    fireEvent.pointerDown(document.body);
    gone();
    fireEvent.click(tile);
    fireEvent.pointerDown(tile);
    fireEvent.click(tile);
    gone();
  });

  it("stays open when the composer folds under it and the tile goes", async () => {
    await open();
    act(() => fold());
    expect(screen.queryByTestId("composer-limits")).toBeNull();
    expect(screen.getByTestId("composer-limits-card")).toBeTruthy();
  });

  it("does not open again after its composer went away", async () => {
    await open();
    cleanup();
    render(Composer, {}, backend({ snapshot: two() }), { settings: settings("bars") });
    await screen.findByTestId("composer-limits");
    expect(screen.queryByTestId("composer-limits-card")).toBeNull();
  });

  it("names the time of old numbers", async () => {
    const claude = provider("claude-code", [win("Current session", 36, { resetsAt: Date.now() + 2 * HOUR_MS })]);
    const { card } = await open({ snapshot: snapshot([], { hosts: [host(null, [claude], { connected: false })] }) });
    expect(card.textContent).toContain("Host unavailable, data from");
  });
});
