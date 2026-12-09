// @vitest-environment jsdom
// The limits card's Codex reset credits: a pill with the count and the
// soonest expiry that opens the list of credits, and a Reset button that
// redeems only after the inline question and shows the answer.

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LimitsCard } from "../src/app/sidebar-card";
import { backend, callsTo, host, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => cleanup());

const DAY = 24 * 3_600_000;
const first = Date.now() + 3 * DAY;

const credits = (available: number) => ({
  available,
  nextExpiresAt: available === 0 ? null : first,
  title: available === 0 ? null : "Full reset (Weekly + 5 hr)",
  credits: Array.from({ length: available }, (_, i) => ({ title: i === 0 ? "Full reset (Weekly + 5 hr)" : null, expiresAt: first + i * DAY })),
  checkedAt: Date.now(),
});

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

  it("the pill shows the count and the closest expiry and opens the list", async () => {
    render(LimitsCard, {}, backend({ snapshot: codexOn(2) }));
    const pill = await screen.findByTestId("codex-resets-pill");
    expect(pill.textContent).toMatch(/^2 resets· until .+▾$/);
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("codex-resets-list")).toBeNull();

    fireEvent.click(pill);
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    const items = screen.getByTestId("codex-resets-list").querySelectorAll("li");
    expect(Array.from(items).map((li) => li.firstElementChild!.textContent)).toEqual(["Full reset (Weekly + 5 hr)", "Limit reset"]);
    expect(items[0]!.lastElementChild!.textContent).toMatch(/^expires /);

    fireEvent.click(pill);
    expect(screen.queryByTestId("codex-resets-list")).toBeNull();
  });

  it("asks before spending, cancels without a call, then redeems on the shown host", async () => {
    const b = backend({ snapshot: codexOn(2) });
    render(LimitsCard, {}, b);
    await screen.findByTestId("codex-resets");

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByText("Spend 1 of 2? It can't be undone.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(callsTo(b, "codexReset")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.click(screen.getByRole("button", { name: "Spend" }));
    await waitFor(() => expect(screen.getByTestId("codex-reset-result").textContent).toBe("Codex limits reset. Credits left: 1."));
    expect(callsTo(b, "codexReset").map((c) => c.input)).toEqual([{ hostId: "server" }]);
  });

  it("speaks Russian, with the count's plural, and shows a failed redeem", async () => {
    const b = backend({ snapshot: codexOn(1), codexReset: async () => ({ status: "error", message: "boom" }) });
    render(LimitsCard, {}, b, { settings: { language: "ru" } });
    const pill = await screen.findByTestId("codex-resets-pill");
    expect(pill.textContent).toMatch(/^1 сброс· до /);
    fireEvent.click(screen.getByRole("button", { name: "Сбросить" }));
    fireEvent.click(screen.getByRole("button", { name: "Потратить" }));
    await waitFor(() => expect(screen.getByTestId("codex-reset-result").textContent).toBe("Сброс не удался: boom"));
  });
});
