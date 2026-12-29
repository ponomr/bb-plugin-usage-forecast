// @vitest-environment jsdom
// The Tokens widget's stored last answer: shown at once on the next page load, replaced by the fresh one.

import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HomeTokens } from "../src/app/home-tokens";
import { dayBounds } from "../src/app/tokens-model";
import { LAST_KEY, readLast, rebaseDays, writeLast } from "../src/app/tokens-last";
import type { TokenDays } from "../src/shared/contract";
import { DAY_MS } from "../src/shared/windows";
import { backend, host, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const Home = () => <HomeTokens projectId={null} />;
const limits = snapshot([], { hosts: [{ ...host("server", [provider("claude-code", [win("Weekly limit", 40)], { planLabel: "Max" })]), name: "secret-host-name" }] });

/** `n` days with `today` in the last one. */
function days(n: number, today: number, over: Partial<TokenDays> = {}): TokenDays {
  const list = Array.from({ length: n }, (_, i): [number, number, number] => (i === n - 1 ? [today / 10, today, today / 100] : [0, 0, 0]));
  return { providers: [{ providerId: "claude-code", days: list, before: { work: 0, all: 0, out: 0 } }], outSince: 0, since: 0, backfillDone: true, ...over };
}

const total = () => screen.getByTestId("token-total").textContent;

describe("the Tokens widget's last answer", () => {
  it("is stored without host names, stands in on the next load, and gives way to the fresh one", async () => {
    render(Home, {}, backend({ snapshot: limits, tokenDays: async ({ bounds }) => days(bounds.length - 1, 5_000_000) }));
    await waitFor(() => expect(readLast()).not.toBeNull());
    expect(localStorage.getItem(LAST_KEY)).not.toContain("secret-host-name");
    cleanup();

    let answer: (data: TokenDays) => void = () => {};
    let n = 0;
    render(Home, {}, backend({ snapshot: limits, tokenDays: ({ bounds }) => new Promise((resolve) => { n = bounds.length - 1; answer = resolve; }) }));
    expect(total()).toContain("5M");
    expect(screen.getByTestId("token-table").textContent).toContain("Max");
    expect(screen.getByTestId("tokens-panel").getAttribute("aria-busy")).toBe("true");
    await waitFor(() => expect(n).toBeGreaterThan(0));
    answer(days(n, 7_000_000));
    await waitFor(() => expect(total()).toContain("7M"));
    expect(screen.getByTestId("tokens-panel").getAttribute("aria-busy")).toBe("false");
    await waitFor(() => expect(readLast()!.data.providers[0]!.days.at(-1)![1]).toBe(7_000_000));
  });

  it("does not hide a failed read, and a broken entry is no answer", async () => {
    const bounds = dayBounds(Date.now());
    writeLast({ bounds, data: days(bounds.length - 1, 5_000_000), snapshot: limits, hidden: [], prices: {} });
    render(Home, {}, backend({ snapshot: limits, tokenDays: async () => { throw new Error("no storage"); } }));
    expect(await screen.findByText(/no storage/)).toBeTruthy();
    expect(screen.queryByTestId("token-total")).toBeNull();
    for (const bad of ["{", "null", "[]", '{"bounds":[1,2]}']) {
      localStorage.setItem(LAST_KEY, bad);
      expect(readLast()).toBeNull();
    }
  });

  it("is dropped while the widget is off", async () => {
    const bounds = dayBounds(Date.now());
    writeLast({ bounds, data: days(bounds.length - 1, 5_000_000), snapshot: limits, hidden: [], prices: {} });
    render(Home, {}, backend({ snapshot: limits }), { settings: { showHomeTokens: false } });
    await waitFor(() => expect(localStorage.getItem(LAST_KEY)).toBeNull());
  });

  it("is dropped when it holds costs from before their gaps were told (0.4.100)", () => {
    const bounds = dayBounds(Date.now());
    const kept = { bounds, data: days(bounds.length - 1, 5_000_000), snapshot: limits, hidden: [], prices: {} };
    writeLast({ ...kept, data: { ...kept.data, costs: [], costSince: 0, costCoverage: [], costReliableFrom: 0 } });
    expect(readLast()?.data.costs).toEqual([]);
    writeLast({ ...kept, data: { ...kept.data, costs: [], costSince: 0 } });
    expect(readLast()).toBeNull();
  });

  it("moves to the days of a later date: new days are empty, passed ones join `before`", () => {
    const from = [0, 1, 2, 3].map((d) => d * DAY_MS);
    const data: TokenDays = {
      providers: [{ providerId: "codex", days: [[1, 10, 2], [2, 20, 3], [3, 30, 4]], before: { work: 5, all: 50, out: 6 } }],
      outSince: 0,
      since: 0,
      backfillDone: true,
      costs: [{ providerId: "codex", sums: [1, 2, 3], before: 4 }],
      costSince: 0,
      costCoverage: [{ providerId: "codex", pending: [[-1, 1], [0, 2], [2, 4]], missed: [0, 1] }],
      costReliableFrom: 0,
    };
    expect(rebaseDays(data, from, [...from])).toBe(data);
    const next = rebaseDays(data, from, from.map((b) => b + DAY_MS));
    expect(next.providers[0]).toEqual({ providerId: "codex", days: [[2, 20, 3], [3, 30, 4], [0, 0, 0]], before: { work: 6, all: 60, out: 8 } });
    expect(next.costs).toEqual([{ providerId: "codex", sums: [2, 3, 0], before: 5 }]);
    expect(next.costCoverage).toEqual([{ providerId: "codex", pending: [[-1, 3], [1, 4]], missed: [-1, 0] }]);
    // Clocks an hour apart (summer time) are still the same days.
    expect(rebaseDays(data, from, from.map((b) => b + 3_600_000)).providers).toEqual(data.providers);
  });
});
