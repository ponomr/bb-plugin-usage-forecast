// @vitest-environment jsdom
// The token view: the home page widget (wide) with its setting, and the period switch.

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HomeTokens } from "../src/app/home-tokens";
import { dayBounds } from "../src/app/tokens-model";
import type { TokenDays, TokenDaysInput } from "../src/shared/contract";
import { backend, host, provider, render, snapshot } from "./app-fixtures";

afterEach(() => cleanup());

/** bb's own wrapper of a home section, heading included. */
function HostSection() {
  return (
    <section id="plugin-homepage:usage-forecast:tokens" data-testid="host-section">
      <h2>Tokens</h2>
      <HomeTokens projectId={null} />
    </section>
  );
}

function answer({ bounds }: TokenDaysInput, over: Partial<TokenDays> = {}): TokenDays {
  const n = bounds.length - 1;
  const days = (today: [number, number, number], older: [number, number, number] = [0, 0, 0]) =>
    Array.from({ length: n }, (_, i) => (i === n - 1 ? today : i === n - 20 ? older : ([0, 0, 0] as [number, number, number])));
  return {
    providers: [
      { providerId: "claude-code", days: days([100_000, 2_000_000, 20_000], [50_000, 1_000_000, 10_000]), before: { work: 0, all: 0, out: 0 } },
      { providerId: "codex", days: days([300_000, 1_000_000, 5_000]), before: { work: 0, all: 0, out: 0 } },
    ],
    outSince: 0,
    since: bounds[0]!,
    backfillDone: true,
    ...over,
  };
}

const limits = snapshot([], { hosts: [host("server", [provider("claude-code", [], { planLabel: "Max" }), provider("codex", [], { planLabel: "Plus" })])] });

describe("home Tokens widget", () => {
  it("shows the period's total with in, out and cache, the heatmap and a row per agent with its plan", async () => {
    const b = backend({ snapshot: limits, tokenDays: async (input) => answer(input) });
    render(HostSection, {}, b);
    await waitFor(() => expect(screen.getByTestId("token-total").textContent).toContain("4M"));
    expect(screen.getByTestId("token-breakdown").textContent).toBe("3.96M in · 35k out · 89% cached");
    expect(screen.getByTestId("tokens-panel").textContent).toContain("Plans: Max, Plus");
    const rows = within(screen.getByTestId("token-table")).getAllByRole("row");
    expect(rows.map((r) => r.getAttribute("data-provider"))).toEqual([null, "claude-code", "codex"]);
    expect(rows[1]!.textContent).toContain("Max");
    expect(screen.getByTestId("heatmap").querySelectorAll("[data-level]").length).toBeGreaterThan(0);
    expect(screen.getByTestId("heatmap").querySelector('[data-top="claude-code"]')).not.toBeNull();
    // The request: local midnights up to tomorrow's.
    const bounds = (b.calls.find((c) => c.method === "tokenDays")!.input as TokenDaysInput).bounds;
    expect(bounds).toEqual(dayBounds(Date.now()));
  });

  it("the period switch changes the total, and in/out hide when output is counted only from later", async () => {
    const b = backend({ snapshot: limits, tokenDays: async (input) => answer(input, { outSince: input.bounds.at(-2)! }) });
    render(HostSection, {}, b);
    await waitFor(() => expect(screen.getByTestId("token-total").textContent).toContain("4M"));
    expect(screen.getByTestId("token-breakdown").textContent).toBe("89% cached");
    fireEvent.click(screen.getByRole("radio", { name: "Today" }));
    expect(screen.getByTestId("token-total").textContent).toContain("3M");
    expect(screen.getByTestId("token-breakdown").textContent).toBe("2.98M in · 25k out · 87% cached");
    fireEvent.click(screen.getByRole("radio", { name: "30d" }));
  });

  it("with showHomeTokens off hides bb's section, heading and all", async () => {
    render(HostSection, {}, backend(), { settings: { showHomeTokens: false } });
    await waitFor(() => expect((screen.getByTestId("host-section") as HTMLElement).hidden).toBe(true));
    expect(screen.queryByTestId("home-tokens")).toBeNull();
  });

  it("on by default", async () => {
    render(HostSection, {}, backend(), { settings: {} });
    await waitFor(() => expect(screen.getByTestId("home-tokens")).toBeTruthy());
    expect((screen.getByTestId("host-section") as HTMLElement).hidden).toBe(false);
    await waitFor(() => expect(screen.getByTestId("tokens-panel").textContent).toContain("No token data yet."));
  });
});
