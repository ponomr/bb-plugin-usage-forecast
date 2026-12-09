// @vitest-environment jsdom
// The expanded composer band shows Codex's reset credits on the thread's host,
// under Codex's windows when Codex is the thread's provider and under its line
// when it is another provider; Reset redeems on the thread's host.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { backend, callsTo, host, provider, render, snapshot, threadState, win } from "./app-fixtures";

let Banner: React.ComponentType<object>;

beforeAll(async () => {
  const app = await loadPluginApp(() => import("../app"));
  Banner = app.composerCustomizations[0]!.banners![0]!.component as React.ComponentType<object>;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const DAY = 24 * 3_600_000;
const first = Date.now() + 3 * DAY;
const credits = {
  available: 2,
  nextExpiresAt: first,
  title: "Full reset (Weekly + 5 hr)",
  credits: [
    { title: "Full reset (Weekly + 5 hr)", expiresAt: first },
    { title: null, expiresAt: first + DAY },
  ],
  checkedAt: Date.now(),
};

/** The server has Codex with two credits and Claude Code; the Mac has Codex without credits. */
const hosts = () =>
  snapshot([], {
    hosts: [
      host("host_server", [provider("codex", [win("Weekly limit", 40)], { resetCredits: credits }), provider("claude-code", [win("Weekly limit", 30)])], {
        name: "server",
        primary: true,
      }),
      host("host_mac", [provider("codex", [win("Weekly limit", 10)])], { name: "MacBook" }),
    ],
  });

/** Opens the band once its windows are in, so the press lands on the loaded band. */
const expand = async () => {
  await waitFor(() => expect(document.querySelector('[data-window="Weekly limit"]')).not.toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Show details" }));
};

describe("Codex reset credits in the band", () => {
  it("a Codex thread: the pill under Codex's windows once expanded, and Reset redeems on the thread's host", async () => {
    const b = backend({ snapshot: hosts(), thread: threadState({ providerId: "codex", hostId: "host_server" }) });
    render(Banner, {}, b);
    await waitFor(() => expect(document.querySelector('[data-window="Weekly limit"]')).not.toBeNull());
    expect(screen.queryByTestId("codex-resets")).toBeNull();
    await expand();
    const pill = await screen.findByTestId("codex-resets-pill");
    expect(pill.closest('[data-provider="codex"]')).not.toBeNull();
    expect(pill.textContent).toMatch(/^2 resets· until /);

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.click(screen.getByRole("button", { name: "Spend" }));
    await waitFor(() => expect(screen.getByTestId("codex-reset-result").textContent).toBe("Codex limits reset. Credits left: 1."));
    expect(callsTo(b, "codexReset").map((c) => c.input)).toEqual([{ hostId: "host_server" }]);
  });

  it("a Claude Code thread: Codex's pill shows under its line without opening its windows", async () => {
    render(Banner, {}, backend({ snapshot: hosts(), thread: threadState({ providerId: "claude-code", hostId: "host_server" }) }));
    await expand();
    const pill = await screen.findByTestId("codex-resets-pill");
    expect(pill.textContent).toMatch(/^2 resets/);
    expect(screen.queryByTestId("codex-resets-list")).toBeNull();
  });

  it("a thread on a host without credits shows none", async () => {
    render(Banner, {}, backend({ snapshot: hosts(), thread: threadState({ providerId: "codex", hostId: "host_mac" }) }));
    await expand();
    await waitFor(() => expect(screen.getByTestId("banner-details").textContent).toContain("Codex"));
    expect(screen.queryByTestId("codex-resets")).toBeNull();
  });
});
