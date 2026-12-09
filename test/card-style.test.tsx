// @vitest-environment jsdom
// The limits card's style button: the card switches at the press, before the
// save answers; a failed save brings the setting's style back with a note;
// saves run one at a time and a press that comes back to the running save's
// style sends nothing more.

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { clearCardStylePress } from "../src/app/hooks";
import { SidebarCard } from "../src/app/sidebar-card";
import { backend, callsTo, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => {
  cleanup();
  clearCardStylePress();
});

const props = { dismiss: () => {} };
type Style = "rows" | "big";

/** A save that answers when the test says so. */
function deferredSaves() {
  const pending: { resolve: () => void; reject: (e: Error) => void; input: { cardStyle: Style } }[] = [];
  const save = (input: { cardStyle: Style }) =>
    new Promise<{ cardStyle: Style }>((resolve, reject) => pending.push({ input, resolve: () => resolve(input), reject }));
  return { pending, save };
}

const shown = () => document.querySelector("[data-testid=limits-card] ul[data-style]")?.getAttribute("data-style");
const button = () => screen.getByTestId("card-style-toggle");

async function open(b: ReturnType<typeof backend>, settings: Record<string, string> = { cardStyle: "rows" }) {
  render(SidebarCard, props, b, { settings });
  await waitFor(() => expect(shown()).toBe(settings.cardStyle));
}

describe("limits card style button", () => {
  it("switches the card at the press and saves the style", async () => {
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b);
    expect(button().getAttribute("aria-label")).toBe("Show big numbers");
    fireEvent.click(button());
    // The save has not answered yet.
    expect(shown()).toBe("big");
    expect(button().getAttribute("aria-label")).toBe("Show rows");
    await waitFor(() => expect(saves.pending).toHaveLength(1));
    expect(saves.pending[0]!.input).toEqual({ cardStyle: "big" });
    saves.pending[0]!.resolve();
    await waitFor(() => expect(callsTo(b, "setCardStyle")).toHaveLength(1));
    expect(shown()).toBe("big");
    expect(screen.queryByText(/Could not save the card style/)).toBeNull();
  });

  it("a failed save brings the setting's style back and says so", async () => {
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b, { cardStyle: "big" });
    fireEvent.click(button());
    expect(shown()).toBe("rows");
    await waitFor(() => expect(saves.pending).toHaveLength(1));
    saves.pending[0]!.reject(new Error("Could not reach the server"));
    await waitFor(() => expect(shown()).toBe("big"));
    expect(screen.getByText("Could not save the card style; it is back as it was.")).toBeTruthy();
    // The next press clears the note.
    fireEvent.click(button());
    expect(screen.queryByText(/Could not save the card style/)).toBeNull();
    expect(shown()).toBe("rows");
  });

  it("saves one at a time: a press during a save waits for it, then sends the last style", async () => {
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b);
    fireEvent.click(button());
    fireEvent.click(button());
    expect(shown()).toBe("rows");
    await waitFor(() => expect(saves.pending).toHaveLength(1));
    saves.pending[0]!.resolve();
    await waitFor(() => expect(saves.pending).toHaveLength(2));
    expect(saves.pending.map((s) => s.input.cardStyle)).toEqual(["big", "rows"]);
    saves.pending[1]!.resolve();
    await waitFor(() => expect(callsTo(b, "setCardStyle")).toHaveLength(2));
    expect(shown()).toBe("rows");
  });

  it("a press back to the running save's style sends nothing more", async () => {
    const saves = deferredSaves();
    const b = backend({ snapshot: snapshot([provider("codex", [win("Weekly limit", 40)])]), setCardStyle: saves.save });
    await open(b);
    fireEvent.click(button());
    fireEvent.click(button());
    fireEvent.click(button());
    expect(shown()).toBe("big");
    await waitFor(() => expect(saves.pending).toHaveLength(1));
    saves.pending[0]!.resolve();
    await new Promise((r) => setTimeout(r, 50));
    expect(saves.pending.map((s) => s.input.cardStyle)).toEqual(["big"]);
    expect(shown()).toBe("big");
  });
});
