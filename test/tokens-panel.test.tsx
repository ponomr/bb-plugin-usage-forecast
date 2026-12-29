// @vitest-environment jsdom
// The token view: the home page widget (wide) with its setting, and the period switch.

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FADE_ROOM, HomeTokens } from "../src/app/home-tokens";
import { TOP_SCOPE_KEY, TOP_VIEW_KEY, VIEW_KEY } from "../src/app/tokens-panel";
import { dayBounds } from "../src/app/tokens-model";
import { LAST_KEY } from "../src/app/tokens-last";
import type { TokenDays, TokenDaysInput, TokenProjects, TokenThreads } from "../src/shared/contract";
import { DAY_MS } from "../src/shared/windows";
import { backend, callsTo, host, provider, render, snapshot, win } from "./app-fixtures";

afterEach(() => {
  cleanup();
  // The widget's last answer would stand in for the next test's.
  localStorage.removeItem(LAST_KEY);
});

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
    ...(over.costs === undefined ? {} : { costCoverage: [], costReliableFrom: 0 }),
    ...over,
  };
}

const limits = snapshot([], { hosts: [host("server", [provider("claude-code", [], { planLabel: "Max" }), provider("codex", [], { planLabel: "Plus" })])] });

describe("home Tokens widget", () => {
  it("shows the period's total with in, out and cache, the heatmap and a row per agent with its plan", async () => {
    const b = backend({ snapshot: limits, tokenDays: async (input) => answer(input) });
    render(HostSection, {}, b);
    await waitFor(() => expect(screen.getByTestId("token-total").textContent).toContain("4M"));
    expect(screen.getByTestId("token-breakdown").textContent).toBe("3.96M in · 35k out");
    expect(screen.getByTestId("token-cache").textContent).toBe("89% cached");
    const rows = within(screen.getByTestId("token-table")).getAllByRole("row");
    expect(rows.map((r) => r.getAttribute("data-provider"))).toEqual([null, "claude-code", "codex"]);
    expect(rows[1]!.textContent).toContain("Max");
    expect(screen.getByTestId("heatmap").querySelectorAll("[data-level]").length).toBeGreaterThan(0);
    expect(screen.getByTestId("heatmap").querySelector('[data-top="claude-code"]')).not.toBeNull();
    // The request: local midnights up to tomorrow's.
    const bounds = (b.calls.find((c) => c.method === "tokenDays")!.input as TokenDaysInput).bounds;
    expect(bounds).toEqual(dayBounds(Date.now()));
  });

  it("arrows, Home and End change a switch; each switch is one Tab stop", async () => {
    const b = backend({ snapshot: snapshot([]), tokenDays: async (input) => answer(input) });
    render(HostSection, {}, b);
    const group = within(await screen.findByTestId("token-periods"));
    const picked = () => group.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true");
    const names = group.getAllByRole("radio").map((r) => r.textContent);
    fireEvent.click(group.getByRole("radio", { name: "30d" }));
    const press = (key: string) => {
      const from = picked()[0]!;
      from.focus();
      fireEvent.keyDown(from, { key });
      expect(picked()).toHaveLength(1);
      expect(document.activeElement).toBe(picked()[0]);
      expect(group.getAllByRole("radio").filter((r) => r.tabIndex === 0)).toEqual(picked());
      return picked()[0]!.textContent;
    };
    expect(names).toEqual(["All time", "30d", "7d", "Today"]);
    expect(press("ArrowRight")).toBe("7d");
    expect(press("ArrowUp")).toBe("30d");
    expect(press("End")).toBe("Today");
    expect(press("ArrowDown")).toBe("All time");
    expect(press("End")).toBe("Today");
    expect(press("Home")).toBe("All time");
    expect(within(screen.getByTestId("tokens-view")).getAllByRole("radio").filter((r) => r.tabIndex === 0)).toHaveLength(1);
    // The period outlives the view: back to the default for the next test.
    fireEvent.click(group.getByRole("radio", { name: "30d" }));
  });

  it("the period switch changes the total, and in/out hide when output is counted only from later", async () => {
    const b = backend({ snapshot: limits, tokenDays: async (input) => answer(input, { outSince: input.bounds.at(-2)! }) });
    render(HostSection, {}, b);
    await waitFor(() => expect(screen.getByTestId("token-total").textContent).toContain("4M"));
    expect(screen.getByTestId("token-breakdown").textContent).toBe("");
    expect(screen.getByTestId("token-cache").textContent).toBe("89% cached");
    const table = within(screen.getByTestId("token-table"));
    const today = table.getByRole("columnheader", { name: "Today" });
    const month = table.getByRole("columnheader", { name: "30d" });
    expect(today.classList.contains("hidden")).toBe(true);
    expect(month.classList.contains("hidden")).toBe(false);
    fireEvent.click(screen.getByRole("radio", { name: "Today" }));
    expect(today.classList.contains("hidden")).toBe(false);
    expect(month.classList.contains("hidden")).toBe(true);
    expect(table.getAllByRole("row")[1]!.children[1]!.classList.contains("hidden")).toBe(false);
    expect(table.getAllByRole("row")[1]!.children[3]!.classList.contains("hidden")).toBe(true);
    expect(screen.getByTestId("token-total").textContent).toContain("3M");
    expect(screen.getByTestId("token-breakdown").textContent).toBe("2.98M in · 25k out");
    expect(screen.getByTestId("token-cache").textContent).toBe("87% cached");
    fireEvent.click(screen.getByRole("radio", { name: "30d" }));
  });

  it("shows the period's cost at API prices when the server sends costs, from when they start", async () => {
    const costs = (input: TokenDaysInput) => {
      const n = input.bounds.length - 1;
      return [{ providerId: "claude-code", sums: Array.from({ length: n }, (_, i) => (i === n - 1 ? 12.5 : i === n - 2 ? 2 : 0)), before: 100 }];
    };
    const b = backend({
      snapshot: limits,
      tokenDays: async (input) => answer(input, { costs: costs(input), costSince: input.bounds.at(-2)!, costReliableFrom: input.bounds.at(-2)! }),
    });
    render(HostSection, {}, b);
    fireEvent.click(await screen.findByRole("radio", { name: "Today" }));
    await waitFor(() => expect(screen.getByTestId("token-cost").textContent).toBe("≈ $13 at API prices"));
    expect(screen.queryByTestId("cost-gaps")).toBeNull();
    // Claude Code used tokens 20 days ago, before its costs were counted; Codex did not.
    fireEvent.click(screen.getByRole("radio", { name: "30d" }));
    expect(screen.getByTestId("token-cost").textContent).toBe("≈ $15 part of the spending at API prices");
    expect(screen.getByTestId("cost-gaps").textContent).toMatch(/^Claude Code · Costs are counted only from /);
    expect(screen.getByTestId("token-cost").getAttribute("title")).toContain("not a bill");
  });

  it("does not blame the start of the costs for a period without earlier tokens", async () => {
    // Claude Code's oldest tokens are 19 days old, costs began before them, the record of gaps after them.
    const b = backend({
      snapshot: limits,
      tokenDays: async (input) => answer(input, { costs: [{ providerId: "claude-code", sums: input.bounds.slice(1).map(() => 1), before: 0 }], costSince: input.bounds.at(-25)!, costReliableFrom: input.bounds.at(-4)! }),
    });
    render(HostSection, {}, b);
    fireEvent.click(await screen.findByRole("radio", { name: "30d" }));
    await waitFor(() => expect(screen.getByTestId("cost-gaps").textContent).toMatch(/^Claude Code · Before .+ missing costs were not marked, so the sum may be too low\.$/));
  });

  it("names what a period's cost misses, one line per reason, and shows no ratio for that provider", async () => {
    const n = (input: TokenDaysInput) => input.bounds.length - 1;
    const costs = (input: TokenDaysInput) => ["claude-code", "codex"].map((providerId) => ({ providerId, sums: Array.from({ length: n(input) }, (_, i) => (i === n(input) - 1 ? 40 : 0)), before: 0 }));
    const show = async (over: (input: TokenDaysInput) => Partial<TokenDays>) => {
      cleanup();
      window.localStorage.clear();
      render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input, { costs: costs(input), costSince: 0, ...over(input) }) }), { settings: { language: "ru" } });
      fireEvent.click(await screen.findByRole("radio", { name: "7 дн" }));
      return { sum: screen.getByTestId("token-cost").textContent, gaps: Array.from(screen.queryByTestId("cost-gaps")?.children ?? []).map((e) => e.textContent), ratios: screen.queryAllByTestId("token-payback").map((e) => e.textContent!.split(" $")[0]) };
    };
    const pending = await show((input) => ({ costCoverage: [{ providerId: "claude-code", pending: [[n(input) - 1, 1_000_000]], missed: [] }] }));
    expect(pending).toEqual({ sum: "≈ $80 часть расходов по ценам API", gaps: ["Claude Code · Для 1 млн токенов пока нет цены API."], ratios: ["Codex"] });
    // The same reason names both.
    const missed = await show((input) => ({ costCoverage: ["claude-code", "codex"].map((providerId) => ({ providerId, pending: [], missed: [n(input) - 1] })) }));
    expect(missed).toEqual({ sum: "≈ $80 часть расходов по ценам API", gaps: ["Claude Code, Codex · Для части токенов стоимость не записана."], ratios: [] });
    // Nothing priced at all: no «$0».
    const none = await show((input) => ({ costs: [], costSince: null, costCoverage: [{ providerId: "codex", pending: [[n(input) - 1, 1_000_000]], missed: [] }] }));
    expect(none.sum!.trim()).toBe("Неполная оценка по ценам API");
    expect(none.gaps).toEqual(["Codex · Для всех 1 млн токенов пока нет цены API."]);
  });

  it("shows each priced provider's payback against its subscription under the cost", async () => {
    const costs = (input: TokenDaysInput) => {
      const n = input.bounds.length - 1;
      return [
        { providerId: "claude-code", sums: Array.from({ length: n }, (_, i) => (i === n - 1 ? 40 : 0)), before: 0 },
        { providerId: "codex", sums: Array.from({ length: n }, (_, i) => (i === n - 1 ? 1 : 0)), before: 0 },
      ];
    };
    const since = Date.now() - 2 * DAY_MS;
    const b = backend({ snapshot: limits, tokenDays: async (input) => answer(input, { costs: costs(input), costSince: since, since }) });
    render(HostSection, {}, b, { settings: { subscriptionPrices: "claude-code=200" } });
    fireEvent.click(await screen.findByRole("radio", { name: "7d" }));
    // Codex has no price in the setting: its Plus plan's list price fills in.
    await waitFor(() => expect(screen.getAllByTestId("token-payback")).toHaveLength(2));
    const line = screen.getAllByTestId("token-payback")[0]!;
    expect(screen.getAllByTestId("token-payback")[1]!.getAttribute("title")).toContain("of Plus $20/mo");
    // $40 against $200 a month for 2 days (≈ $13): about 3×.
    expect(line.textContent).toBe("Claude Code $40 vs $13 subscription 3.0×");
    expect(line.getAttribute("title")).toContain("same 2 days ($13 of $200/mo)");
  });

  it("names the subscription's part in whole dollars from $5, with cents below", async () => {
    const costs = (input: TokenDaysInput) => {
      const n = input.bounds.length - 1;
      return ["claude-code", "codex"].map((providerId, k) => ({ providerId, sums: Array.from({ length: n }, (_, i) => (i === n - 1 ? 40 - k : 0)), before: 0 }));
    };
    const since = Date.now() - 2 * DAY_MS;
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input, { costs: costs(input), costSince: since, since }) }), {
      settings: { subscriptionPrices: "claude-code=73, codex=60" },
    });
    fireEvent.click(await screen.findByRole("radio", { name: "7d" }));
    await waitFor(() => expect(screen.getAllByTestId("token-payback")).toHaveLength(2));
    const [whole, cents] = screen.getAllByTestId("token-payback").map((l) => l.textContent);
    expect(whole).toContain("vs $5 subscription");
    expect(cents).toMatch(/vs \$3\.9\d subscription/);
  });

  it("prices a provider by its plan when the setting names none", async () => {
    const costs = (input: TokenDaysInput) => {
      const n = input.bounds.length - 1;
      return [{ providerId: "codex", sums: Array.from({ length: n }, (_, i) => (i === n - 1 ? 4 : 0)), before: 0 }];
    };
    const since = Date.now() - 2 * DAY_MS;
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input, { costs: costs(input), costSince: since, since }) }));
    fireEvent.click(await screen.findByRole("radio", { name: "7d" }));
    await waitFor(() => expect(screen.getByTestId("token-payback").textContent).toMatch(/^Codex \$4\.00 vs \$1\.3\d subscription 3\.0×$/));
    expect(screen.getByTestId("token-payback").getAttribute("title")).toContain("public monthly price");
  });

  it("shows no payback without a price from the setting or the plan", async () => {
    const costs = (input: TokenDaysInput) => [{ providerId: "codex", sums: Array.from({ length: input.bounds.length - 1 }, () => 1), before: 0 }];
    const unpriced = snapshot([], { hosts: [host("server", [provider("codex", [], { planLabel: "Business" })])] });
    render(HostSection, {}, backend({ snapshot: unpriced, tokenDays: async (input) => answer(input, { costs: costs(input), costSince: input.bounds[0]! }) }));
    await waitFor(() => expect(screen.getByTestId("token-cost")).toBeTruthy());
    expect(screen.queryByTestId("token-payback")).toBeNull();
  });

  it("shows no cost without costs from the server", async () => {
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input) }));
    await waitFor(() => expect(screen.getByTestId("token-total").textContent).toContain("M"));
    expect(screen.queryByTestId("token-cost")).toBeNull();
  });

  it("with showHomeTokens off hides bb's section, heading and all", async () => {
    render(HostSection, {}, backend(), { settings: { showHomeTokens: false } });
    await waitFor(() => expect((screen.getByTestId("host-section") as HTMLElement).hidden).toBe(true));
    expect(screen.queryByTestId("home-tokens")).toBeNull();
  });

  it("leaves room to clear the composer's fade only as the last visible section", async () => {
    render(HostSection, {}, backend(), { settings: {} });
    const box = await screen.findByTestId("home-tokens");
    expect(box.parentElement!.className).toBe(FADE_ROOM);
    const [, variant] = /^max-md:\[(.+)_&\]:pb-24$/.exec(FADE_ROOM)!;
    const own = screen.getByTestId("host-section");
    expect(own.matches(variant!)).toBe(true);
    // Another plugin's section below, shown and then hidden.
    const next = document.createElement("section");
    own.after(next);
    expect(own.matches(variant!)).toBe(false);
    next.hidden = true;
    expect(own.matches(variant!)).toBe(true);
    next.remove();
  });

  it("on by default", async () => {
    render(HostSection, {}, backend(), { settings: {} });
    await waitFor(() => expect(screen.getByTestId("home-tokens")).toBeTruthy());
    expect((screen.getByTestId("host-section") as HTMLElement).hidden).toBe(false);
    await waitFor(() => expect(screen.getByTestId("tokens-panel").textContent).toContain("No token data yet."));
  });
});

describe("home Tokens widget, weekly limit and top threads", () => {
  const WEEK = 7 * DAY_MS;
  const resetsAt = Date.now() + 2 * DAY_MS;
  const weekly = (used: number) => win("Weekly limit", used, { durationMs: WEEK, resetsAt });
  const withWeekly = snapshot([], { hosts: [host("server", [provider("claude-code", [weekly(40)]), provider("codex", [weekly(1)])])] });
  const threads: TokenThreads = {
    threads: [
      { threadId: "thr_big", providerId: "claude-code", title: "Fix the band", all: 2_000_000, updatedAt: 2, estimated: false },
      { threadId: "thr_hidden", providerId: "omp", title: "Hidden one", all: 1_500_000, updatedAt: 3, estimated: false },
      { threadId: "thr_x", providerId: "codex", title: null, all: 1_000_000, updatedAt: 1, estimated: true },
    ],
    daysSince: 0,
  };

  it("shows tokens per percent of each weekly window, asked from the window's start", async () => {
    const b = backend({
      snapshot: withWeekly,
      tokenDays: async (input) => answer(input),
      tokenMarks: async ({ marks }) => ({
        providers: [{ providerId: "claude-code", sums: marks.map(() => 1_000_000_000), work: marks.map(() => 60_000_000), usd: marks.map(() => 200) }],
        since: 0,
        backfillDone: true,
      }),
    });
    render(HostSection, {}, b);
    const block = await screen.findByTestId("per-percent");
    // Codex used 1 %: too coarse, no line.
    const lines = block.querySelectorAll("[data-provider]");
    expect(Array.from(lines).map((l) => l.getAttribute("data-provider"))).toEqual(["claude-code"]);
    expect(lines[0]!.textContent).toContain("1% ≈ $5.00 · 60% left ≈ $300 · 1% ≈ 1.5M new tokens");
    expect(lines[0]!.getAttribute("title")).toContain("1B");
    expect(callsTo(b, "tokenMarks")[0]!.input).toEqual({ marks: [resetsAt - WEEK, resetsAt - WEEK] });
  });

  it("lists the period's top threads with their share, hidden providers left out; a click opens the thread", async () => {
    const b = backend({ snapshot: limits, tokenDays: async (input) => answer(input), tokenThreads: async () => threads });
    const view = render(HostSection, {}, b, { settings: { hiddenProviders: "omp" } });
    // The period is kept across renders; start from all time.
    fireEvent.click(await screen.findByRole("radio", { name: "All time" }));
    const list = await screen.findByTestId("top-threads");
    const rows = list.querySelectorAll("[data-thread]");
    expect(Array.from(rows).map((r) => r.getAttribute("data-thread"))).toEqual(["thr_big", "thr_x"]);
    // 4M is the total for all time.
    expect(rows[0]!.textContent).toBe("Fix the band2M50%");
    expect(rows[1]!.textContent).toBe("Untitled thread≈1M25%");
    expect(callsTo(b, "tokenThreads").at(-1)!.input).toEqual({ from: null, limit: 20, hidden: ["omp"] });
    const link = within(list).getByRole("link", { name: "Fix the band" });
    expect(link.getAttribute("href")).toBe("/threads/thr_big");
    fireEvent.click(link);
    expect(view.inspection.navigateCalls).toEqual([{ method: "toThread", threadId: "thr_big" }]);
  });

  it("counts the top list over each provider's current window: no shares, automation runs as ×N, an empty window keeps the switch", async () => {
    const start = resetsAt - WEEK;
    const inWindow: TokenThreads = {
      threads: [{ threadId: "thr_run", providerId: "claude-code", title: "Nightly digest", all: 900_000, updatedAt: 5, estimated: false, runs: 3, cost: 1.234 }],
      daysSince: 0,
      hoursSince: start + DAY_MS,
    };
    const b = backend({
      snapshot: withWeekly,
      tokenDays: async (input) => answer(input),
      tokenThreads: async (input) => ("windows" in input && input.windows !== undefined ? inWindow : threads),
    });
    render(HostSection, {}, b);
    const scope = (v: string) => screen.getByTestId("top-scope").querySelector(`[data-choice="${v}"]`)!;
    await screen.findByTestId("top-scope");
    fireEvent.click(scope("week"));
    await waitFor(() => expect(screen.getByTestId("top-threads").querySelector('[data-thread="thr_run"]')).not.toBeNull());
    expect(callsTo(b, "tokenThreads").at(-1)!.input).toMatchObject({ windows: { "claude-code": start, codex: start } });
    expect(window.localStorage.getItem(TOP_SCOPE_KEY)).toBe("week");
    const row = screen.getByTestId("top-threads").querySelector('[data-thread="thr_run"]')!;
    expect(row.textContent).toBe("Nightly digest×3900k$1.23");
    expect(screen.getByTestId("tokens-panel").textContent).toContain("counted by hour from");
    // No provider has a 5-hour window here: the list says so and the switch stays.
    fireEvent.click(scope("five"));
    await waitFor(() => expect(screen.getByTestId("tokens-panel").textContent).toContain("No provider reports this window."));
    fireEvent.click(scope("period"));
    expect(window.localStorage.getItem(TOP_SCOPE_KEY)).toBe("period");
  });

  it("a period that starts before threads were counted by day says from when", async () => {
    const b = backend({
      snapshot: limits,
      tokenDays: async (input) => answer(input),
      tokenThreads: async () => ({ ...threads, daysSince: Date.now() }),
    });
    render(HostSection, {}, b);
    fireEvent.click(await screen.findByRole("radio", { name: "All time" }));
    await screen.findByTestId("top-threads");
    expect(screen.getByTestId("top-threads").textContent).not.toContain("counted by day");
    fireEvent.click(screen.getByRole("radio", { name: "7d" }));
    await waitFor(() => expect(screen.getByTestId("top-threads").textContent).toContain("Threads are counted by day from"));
    const from = (callsTo(b, "tokenThreads").at(-1)!.input as { from: number }).from;
    expect(from).toBeGreaterThan(Date.now() - 8 * DAY_MS);
  });

  it("shows five threads, and ten after «Show 7 more» less the hidden ones; «Show fewer» folds back", async () => {
    const many: TokenThreads = {
      threads: Array.from({ length: 13 }, (_, i) => ({
        threadId: `thr_${i}`,
        providerId: i === 2 ? "omp" : "claude-code",
        title: `Thread ${i}`,
        all: 1_000_000 - i * 1_000,
        updatedAt: i,
        estimated: false,
      })),
      daysSince: 0,
    };
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input), tokenThreads: async () => many }), {
      settings: { hiddenProviders: "omp" },
    });
    const list = await screen.findByTestId("top-threads");
    const ids = () => Array.from(screen.getByTestId("top-threads").querySelectorAll("[data-thread]")).map((r) => r.getAttribute("data-thread"));
    expect(ids()).toEqual(["thr_0", "thr_1", "thr_3", "thr_4", "thr_5"]);
    const toggle = within(list).getByTestId("top-threads-toggle");
    expect(toggle.textContent).toContain("Show 5 more");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(ids()).toEqual(["thr_0", "thr_1", "thr_3", "thr_4", "thr_5", "thr_6", "thr_7", "thr_8", "thr_9", "thr_10"]);
    expect(toggle.textContent).toContain("Show fewer");
    fireEvent.click(toggle);
    expect(ids()).toHaveLength(5);
  });

  it("switches to projects: summed tokens less hidden providers, share, thread count, labels for no project and deleted ones", async () => {
    const projects: TokenProjects = {
      projects: [
        { projectId: "proj_personal", name: "Personal", personal: true, providers: [{ providerId: "claude-code", all: 2_000_000, estimated: false, threads: 105 }], threads: 105 },
        {
          projectId: "proj_hub",
          name: "ai-hub",
          personal: false,
          providers: [
            { providerId: "omp", all: 5_000_000, estimated: false, threads: 6 },
            { providerId: "claude-code", all: 1_000_000, estimated: true, threads: 1 },
          ],
          threads: 7,
        },
        { projectId: null, name: null, personal: false, providers: [{ providerId: "codex", all: 400_000, estimated: false, threads: 3 }], threads: 3 },
        { projectId: "proj_gone", name: null, personal: false, providers: [{ providerId: "codex", all: 300_000, estimated: false, threads: 2 }], threads: 2 },
        { projectId: "proj_omp", name: "omp only", personal: false, providers: [{ providerId: "omp", all: 9_000_000, estimated: false, threads: 4 }], threads: 4 },
      ],
      daysSince: 0,
    };
    const b = backend({ snapshot: limits, tokenDays: async (input) => answer(input), tokenThreads: async () => threads, tokenProjects: async () => projects });
    const view = render(HostSection, {}, b, { settings: { hiddenProviders: "omp" } });
    fireEvent.click(await screen.findByRole("radio", { name: "All time" }));
    const list = await screen.findByTestId("top-threads");
    // Threads first; projects are not asked for until shown.
    expect(callsTo(b, "tokenProjects")).toHaveLength(0);
    expect(within(list).getByRole("radio", { name: "Threads" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(list).getByRole("radio", { name: "Projects" }));
    await waitFor(() => expect(list.querySelectorAll("[data-project]")).toHaveLength(4));
    expect(window.localStorage.getItem(TOP_VIEW_KEY)).toBe("projects");
    expect(callsTo(b, "tokenProjects").at(-1)!.input).toEqual({ from: null, hidden: ["omp"] });
    const rows = Array.from(list.querySelectorAll("[data-project]"));
    // 4M is the total for all time; the hidden provider's tokens drop out, so «omp only» goes.
    expect(rows.map((r) => r.textContent)).toEqual(["No project2M50%105 thr.▸", "ai-hub≈1M25%1 thr.▸", "Threads not in BB's list400k10%3 thr.▸", "Unavailable project300k8%2 thr.▸"]);
    const link = within(list).getByRole("link", { name: "ai-hub" });
    expect(link.getAttribute("href")).toBe("/projects/proj_hub");
    expect(within(list).queryByRole("link", { name: "No project" })).toBeNull();
    fireEvent.click(link);
    expect(view.inspection.navigateCalls).toEqual([{ method: "toProject", projectId: "proj_hub" }]);
    fireEvent.click(within(list).getByRole("radio", { name: "Threads" }));
    expect(list.querySelectorAll("[data-thread]")).toHaveLength(2);
    expect(window.localStorage.getItem(TOP_VIEW_KEY)).toBe("threads");
  });

  it("opens one project's threads under its row, five at first, for the same period and providers (UF-46)", async () => {
    const own = Array.from({ length: 8 }, (_, i) => ({ threadId: `thr_${i}`, providerId: "codex", title: i === 1 ? null : `T${i}`, all: 100_000 - i * 10_000, estimated: false, automated: i === 0, listed: i !== 1 }));
    const b = backend({
      snapshot: limits,
      tokenDays: async (input) => answer(input),
      // Nothing among the top threads of the week: the projects stand on their own answer.
      tokenThreads: async ({ from }) => (from === null ? threads : { threads: [], daysSince: 0 }),
      tokenProjects: async () => ({
        projects: [
          { projectId: "proj_hub", name: "ai-hub", personal: false, providers: [{ providerId: "codex", all: 520_000, estimated: false, threads: 8 }], threads: 8 },
          { projectId: null, name: null, personal: false, providers: [{ providerId: "codex", all: 100_000, estimated: false, threads: 1 }], threads: 1 },
        ],
        daysSince: 0,
      }),
      tokenProjectThreads: async ({ projectId, limit }) => (projectId === null ? { threads: [], count: 0, all: 0 } : { threads: own.slice(0, limit), count: 8, all: 520_000 }),
    });
    const view = render(HostSection, {}, b, { settings: { language: "ru", hiddenProviders: "omp" } });
    fireEvent.click(await screen.findByRole("radio", { name: "Всё время" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Проекты" }));
    const toggle = await screen.findByRole("button", { name: "Показать треды: ai-hub" });
    expect(callsTo(b, "tokenProjectThreads")).toHaveLength(0);
    fireEvent.click(toggle);
    const list = await screen.findByTestId("project-threads");
    await waitFor(() => expect(list.querySelectorAll("[data-thread]")).toHaveLength(5));
    expect(callsTo(b, "tokenProjectThreads").at(-1)!.input).toEqual({ from: null, hidden: ["omp"], projectId: "proj_hub", limit: 5 });
    expect(Array.from(list.querySelectorAll("[data-thread]")).slice(0, 2).map((r) => r.textContent)).toEqual(["T0Автозапуск100 тыс.3%", "Тред недоступен90 тыс.2%"]);
    // A thread outside bb's list has no page to lead to.
    expect(within(list).queryByRole("link", { name: "Тред недоступен" })).toBeNull();
    fireEvent.click(within(list).getByRole("link", { name: "T2" }));
    expect(view.inspection.navigateCalls).toEqual([{ method: "toThread", threadId: "thr_2" }]);

    const more = within(list).getByTestId("project-threads-toggle");
    expect(more.textContent).toContain("Ещё 3 · 120 тыс.");
    fireEvent.click(more);
    await waitFor(() => expect(list.querySelectorAll("[data-thread]")).toHaveLength(8));
    expect(callsTo(b, "tokenProjectThreads").at(-1)!.input).toMatchObject({ limit: 200 });

    // Another period keeps the project open and starts from five again.
    fireEvent.click(screen.getByRole("radio", { name: "7 дн" }));
    await waitFor(() => expect(screen.getByTestId("project-threads").querySelectorAll("[data-thread]")).toHaveLength(5));
    expect(typeof (callsTo(b, "tokenProjectThreads").at(-1)!.input as { from: unknown }).from).toBe("number");

    // One project at a time.
    fireEvent.click(screen.getByRole("button", { name: "Показать треды: Треды вне списка BB" }));
    await waitFor(() => expect(callsTo(b, "tokenProjectThreads").at(-1)!.input).toMatchObject({ projectId: null }));
    expect(screen.getAllByTestId("project-threads")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Показать треды: ai-hub" }).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByRole("radio", { name: "Треды" }));
  });

  it("an open project says so when its threads could not be read", async () => {
    const b = backend({
      snapshot: limits,
      tokenDays: async (input) => answer(input),
      tokenThreads: async () => threads,
      tokenProjects: async () => ({ projects: [{ projectId: "p", name: "P", personal: false, providers: [{ providerId: "codex", all: 5, estimated: false, threads: 1 }], threads: 1 }], daysSince: 0 }),
      tokenProjectThreads: async () => {
        throw new Error("secret");
      },
    });
    render(HostSection, {}, b);
    fireEvent.click(await screen.findByRole("radio", { name: "Projects" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show threads: P" }));
    await waitFor(() => expect(screen.getByTestId("project-threads").textContent).toBe("Could not read the project's threads."));
    fireEvent.click(screen.getByRole("radio", { name: "Threads" }));
  });

  it("the projects view says so when bb's lists could not be read", async () => {
    const b = backend({
      snapshot: limits,
      tokenDays: async (input) => answer(input),
      tokenThreads: async () => threads,
      tokenProjects: async () => {
        throw new Error("list failed");
      },
    });
    render(HostSection, {}, b, { settings: { language: "ru" } });
    const list = await screen.findByTestId("top-threads");
    fireEvent.click(within(list).getByRole("radio", { name: "Проекты" }));
    await waitFor(() => expect(list.textContent).toContain("Не удалось прочитать проекты."));
    fireEvent.click(within(list).getByRole("radio", { name: "Треды" }));
  });

  it("five threads or fewer have no button", async () => {
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input), tokenThreads: async () => threads }));
    await screen.findByTestId("top-threads");
    expect(screen.queryByTestId("top-threads-toggle")).toBeNull();
  });
});

describe("home Tokens widget, views", () => {
  const costs = (input: TokenDaysInput) => [{ providerId: "claude-code", sums: Array.from({ length: input.bounds.length - 1 }, () => 1), before: 0 }];
  const pick = (view: string) => fireEvent.click(screen.getByTestId("tokens-view").querySelector(`[data-choice="${view}"]`)!);

  it("switches between everything, the totals with the heatmap and the totals alone, and remembers it on the device", async () => {
    const b = backend({
      snapshot: limits,
      tokenDays: async (input) => answer(input, { costs: costs(input), costSince: input.bounds[0]! }),
      tokenThreads: async () => ({ threads: [{ threadId: "thr_a", providerId: "codex", title: "A", all: 10, updatedAt: 1, estimated: false }], daysSince: 0 }),
    });
    render(HostSection, {}, b, { settings: { language: "ru" } });
    await screen.findByTestId("top-threads");
    expect(screen.getByRole("radio", { name: "Всё" }).getAttribute("aria-checked")).toBe("true");
    // The table names the agents' colours, so the full view needs no legend.
    expect(screen.queryByTestId("heat-legend")).toBeNull();

    pick("medium");
    expect(screen.getByRole("radio", { name: "Итоги и сетка по дням" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("heatmap")).toBeTruthy();
    expect(screen.getByTestId("heat-legend").textContent).toContain("Claude Code");
    expect(screen.getAllByTestId("token-payback").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("token-table")).toBeNull();
    expect(screen.queryByTestId("top-threads")).toBeNull();
    expect(window.localStorage.getItem(VIEW_KEY)).toBe("medium");

    pick("folded");
    expect(screen.queryByTestId("heatmap")).toBeNull();
    expect(screen.queryByTestId("token-payback")).toBeNull();
    expect(screen.getByTestId("token-total").textContent).toContain("токенов");
    expect(screen.getByTestId("token-cost").textContent).toContain("по ценам API");
    expect(screen.getByTestId("token-periods")).toBeTruthy();

    // A new render (another page) keeps the view.
    cleanup();
    render(HostSection, {}, b);
    await screen.findByTestId("token-total");
    expect(screen.queryByTestId("heatmap")).toBeNull();
    pick("full");
    expect(screen.getByTestId("token-table")).toBeTruthy();
    expect(window.localStorage.getItem(VIEW_KEY)).toBe("full");
  });
});

describe("home Tokens widget, heatmap", () => {
  const widthOf = (width: number) => vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width } as DOMRect);
  const map = () => screen.getByTestId("heatmap");
  afterEach(() => vi.restoreAllMocks());

  it.each([
    // Phones, a card on a computer, and one wide enough for the whole year.
    [294, 8],
    [374, 12],
    [694, 29],
    [1200, 52],
  ])("at %i px %i weeks fit beside the day's figures", async (width, weeks) => {
    widthOf(width);
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input) }));
    await screen.findByTestId("heatmap");
    expect(map().dataset.weeks).toBe(String(weeks));
    expect(map().style.gridTemplateColumns).toContain(`repeat(${weeks}, `);
    // Whole weeks and the current one up to today.
    const cells = map().querySelectorAll("[data-index]").length;
    expect(cells).toBe(7 * (weeks - 1) + ((new Date().getDay() + 6) % 7) + 1);
  });

  it("the pointer picks a day for the label; the mouse leaving returns to today, a lifted finger keeps the day", async () => {
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input) }));
    await screen.findByTestId("heatmap");
    const label = () => screen.getByTestId("heat-label").textContent;
    const today = label();
    const older = map().querySelectorAll("[data-index]")[map().children.length - 20]!;
    fireEvent.pointerMove(older);
    const picked = label();
    expect(picked).toContain("1M");
    expect(picked).not.toBe(today);
    leave("mouse");
    expect(label()).toBe(today);
    fireEvent.pointerDown(older);
    leave("touch");
    expect(label()).toBe(picked);
  });

  it("a day's label has its tokens in and out and its cost, a day without tokens says so", async () => {
    const costs = (input: TokenDaysInput) => [{ providerId: "codex", sums: input.bounds.slice(1).map(() => 12.5), before: 0 }];
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input, { costs: costs(input), costSince: 0 }) }));
    await screen.findByTestId("heatmap");
    const lines = () => Array.from(screen.getByTestId("heat-label").children).map((e) => e.textContent).slice(1);
    expect(lines()).toEqual(["3M", "≈ $13", "2.98M in", "25k out", "Claude Code 67%"]);
    expect(map().getAttribute("aria-label")).toMatch(/^Daily: .+ · 3M · ≈ \$13 · 2\.98M in · 25k out · Claude Code 67%$/);
    expect(screen.getByTestId("heat-label").getAttribute("title")).toContain("not a bill");
    fireEvent.pointerMove(map().children[map().children.length - 2]!);
    expect(lines()).toEqual(["no tokens"]);
  });

  it("starts with the first week with data, names the months in the UI language and has a scale", async () => {
    const since = (input: TokenDaysInput) => input.bounds.at(-1)! - 60 * DAY_MS;
    render(HostSection, {}, backend({ snapshot: limits, tokenDays: async (input) => answer(input, { since: since(input) }) }), { settings: { language: "ru" } });
    await screen.findByTestId("heatmap");
    expect([9, 10]).toContain(Number(map().dataset.weeks));
    const months = Array.from(screen.getByTestId("heat-months").children).map((e) => e.textContent!);
    expect(months.length).toBeGreaterThanOrEqual(2);
    for (const m of months) expect(m).toMatch(/^[а-я]{3}$/);
    expect(screen.getByTestId("heat-scale").textContent).toBe("меньшебольше");
  });

  /** React hears a leave as `pointerout`; jsdom has no PointerEvent, so the type is set by hand. */
  function leave(pointerType: string) {
    const event = new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    fireEvent(map(), event);
  }
});
