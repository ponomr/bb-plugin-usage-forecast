// @vitest-environment jsdom
// The limits card's style switch: the card switches at the press, before the
// save answers; a press on the shown style does nothing; a failed save brings
// the stored style back with a note.

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardStyle } from "../src/shared/setting-enums";
import { SidebarCard } from "../src/app/sidebar-card";
import { backend, callsTo, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const props = { dismiss: () => {} };
type Style = CardStyle;

/** A save that answers when the test says so. */
function deferredSaves() {
  const pending: { resolve: () => void; reject: (e: Error) => void; input: { cardStyle: Style } }[] = [];
  const save = (input: { cardStyle: Style }) =>
    new Promise<{ cardStyle: Style }>((resolve, reject) => pending.push({ input, resolve: () => resolve(input), reject }));
  return { pending, save };
}

const shown = () => document.querySelector("[data-testid=limits-card] [data-provider] [data-style]")?.getAttribute("data-style");
const option = (style: Style) => screen.getByTestId(`card-style-${style}`);
const pressed = (style: Style) => option(style).getAttribute("aria-pressed");

async function open(b: ReturnType<typeof backend>, style: Style = "rows") {
  b.snapshot = { ...b.snapshot, cardStyle: style };
  render(SidebarCard, props, b);
  await waitFor(() => expect(shown()).toBe(style));
}

describe("limits card style switch", () => {
  it("switches the card at the press and saves the style", async () => {
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b);
    expect(option("big").getAttribute("aria-label")).toBe("Big numbers");
    expect(pressed("rows")).toBe("true");
    expect(pressed("big")).toBe("false");
    fireEvent.click(option("big"));
    // The save has not answered yet.
    expect(shown()).toBe("big");
    expect(pressed("big")).toBe("true");
    expect(pressed("rows")).toBe("false");
    await waitFor(() => expect(saves.pending).toHaveLength(1));
    expect(saves.pending[0]!.input).toEqual({ cardStyle: "big" });
    saves.pending[0]!.resolve();
    await waitFor(() => expect(callsTo(b, "setCardStyle")).toHaveLength(1));
    expect(shown()).toBe("big");
    expect(screen.queryByText(/Could not save the card style/)).toBeNull();
  });

  it("a failed save brings the stored style back and says so", async () => {
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b, "big");
    fireEvent.click(option("rows"));
    expect(shown()).toBe("rows");
    await waitFor(() => expect(saves.pending).toHaveLength(1));
    saves.pending[0]!.reject(new Error("Could not reach the server"));
    await waitFor(() => expect(shown()).toBe("big"));
    expect(screen.getByText("Could not save the card style; it is back as it was.")).toBeTruthy();
    // The next press clears the note.
    fireEvent.click(option("rows"));
    expect(screen.queryByText(/Could not save the card style/)).toBeNull();
    expect(shown()).toBe("rows");
  });

  it("two quick presses send both saves in order and show the last style", async () => {
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b);
    fireEvent.click(option("big"));
    fireEvent.click(option("rows"));
    expect(shown()).toBe("rows");
    await waitFor(() => expect(saves.pending.map((s) => s.input.cardStyle)).toEqual(["big", "rows"]));
    for (const save of saves.pending) save.resolve();
    await new Promise((r) => setTimeout(r, 50));
    expect(shown()).toBe("rows");
  });

  it("a press on the shown style sends nothing", async () => {
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]) });
    await open(b);
    fireEvent.click(option("rows"));
    await new Promise((r) => setTimeout(r, 50));
    expect(callsTo(b, "setCardStyle")).toHaveLength(0);
    expect(shown()).toBe("rows");
  });

  it("an open card keeps its tallest height, so a shorter style does not move the host tabs", async () => {
    // jsdom lays nothing out: the card's height is whatever the current style says.
    const heights: Record<Style, number> = { rows: 283, big: 295, rings: 290 };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const h = this.dataset.testid === "limits-card" ? heights[(shown() as Style | undefined) ?? "rows"] : 0;
      return { x: 0, y: 0, width: 0, height: h, top: 0, left: 0, right: 0, bottom: h, toJSON: () => ({}) } as DOMRect;
    });
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b);
    const card = () => screen.getByTestId("limits-card");
    expect(card().style.minHeight).toBe("283px");
    fireEvent.click(option("big"));
    expect(card().style.minHeight).toBe("295px");
    fireEvent.click(option("rows"));
    expect(shown()).toBe("rows");
    expect(card().style.minHeight).toBe("295px");
    // Opened afresh, the card is measured again.
    cleanup();
    await open(b);
    expect(card().style.minHeight).toBe("283px");
  });
});
