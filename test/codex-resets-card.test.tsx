// @vitest-environment jsdom
// The limits card's Codex reset credits row: shown only with credits, redeems
// only after the inline question, and shows the answer.

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LimitsCard } from "../src/app/sidebar-card";
import { backend, callsTo, host, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => cleanup());

const credits = (available: number) => ({ available, nextExpiresAt: Date.now() + 3 * 24 * 3_600_000, title: "Full reset (Weekly + 5 hr)", checkedAt: Date.now() });

const codexOn = (available: number | null) =>
  snapshot([], {
    hosts: [host("server", [provider("codex", [win("Weekly limit", 91)], available === null ? {} : { resetCredits: credits(available) })], { primary: true })],
  });

describe("Codex reset credits in the limits card", () => {
  it("no credits or none read: no row", async () => {
    for (const available of [null, 0]) {
      render(LimitsCard, {}, backend({ snapshot: codexOn(available) }));
      await waitFor(() => expect(screen.getByText("Codex")).toBeTruthy());
      expect(screen.queryByTestId("codex-resets")).toBeNull();
      cleanup();
    }
  });

  it("asks before spending, cancels without a call, then redeems on the shown host", async () => {
    const b = backend({ snapshot: codexOn(2) });
    render(LimitsCard, {}, b);
    await waitFor(() => expect(screen.getByTestId("codex-resets")).toBeTruthy());
    expect(screen.getByText("Reset credits: 2").getAttribute("title")).toMatch(/^Full reset \(Weekly \+ 5 hr\) · the next expires /);

    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    expect(screen.getByText("Spend 1 of 2? It can't be undone.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(callsTo(b, "codexReset")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    fireEvent.click(screen.getByRole("button", { name: "Spend" }));
    await waitFor(() => expect(screen.getByTestId("codex-reset-result").textContent).toBe("Codex limits reset. Credits left: 1."));
    expect(callsTo(b, "codexReset").map((c) => c.input)).toEqual([{ hostId: "server" }]);
  });

  it("shows a failed redeem in Russian", async () => {
    const b = backend({ snapshot: codexOn(1), codexReset: async () => ({ status: "error", message: "boom" }) });
    render(LimitsCard, {}, b, { settings: { language: "ru" } });
    await waitFor(() => expect(screen.getByText("Сбросы лимитов: 1")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Сбросить" }));
    fireEvent.click(screen.getByRole("button", { name: "Потратить" }));
    await waitFor(() => expect(screen.getByTestId("codex-reset-result").textContent).toBe("Сброс не удался: boom"));
  });
});
