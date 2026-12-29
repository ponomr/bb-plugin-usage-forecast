// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { CompactResult } from "../src/shared/contract";
import { HOUR_MS } from "../src/shared/windows";
import { worstProvider } from "../src/app/model";
import { backend, callsTo, entry, forecastOf, GROK, provider, render, snapshot, T, threadState, win } from "./app-fixtures";
import { Banner, expand, twoProviders, findWindow, opened, providerBlock } from "./banner-fixtures";

describe("band, collapsed", () => {
  it("renders nothing and asks for nothing when the showBand setting is off", async () => {
    const b = backend({ snapshot: twoProviders() });
    const { container } = render(Banner, {}, b, { settings: { showBand: false } });
    await act(async () => {});
    expect(container.querySelector('[data-testid="usage-banner"]')).toBeNull();
    expect(b.calls).toHaveLength(0);
  });

  it("AE1: shows the thread's provider as 5H and W bars, the weekly one tight and amber at 92%", async () => {
    render(Banner, {}, backend({ snapshot: twoProviders() }));
    const weekly = await findWindow("Weekly limit");
    expect(weekly.textContent).toBe("W3d92%");
    expect(within(weekly).getByText("92%").getAttribute("data-tone")).toBe("amber");
    expect(weekly.querySelector("[data-marker]")).toBeNull();
    expect((await findWindow("Current session")).textContent).toBe("5H2h40%");
    // C2: tight is not an alert, so the band is the one row of windows.
    expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("calm");
    expect(screen.queryByTestId("headline")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    // AE8: the tight weekly window speaks over the calm session.
    const head = await screen.findByTestId("headline");
    expect(head.textContent).toMatch(/^Tight: ~92% by \w+'s reset\.$/);
    expect(head.firstElementChild!.getAttribute("data-tone")).toBe("amber");
  });

  it("without a thread provider shows the worst one: 60% heading for 110% beats 70% heading for 75%", async () => {
    const s = snapshot([
      provider("claude-code", [win("Current session", 70, { forecast: forecastOf(75) })]),
      provider("codex", [win("Weekly limit", 60, { forecast: forecastOf(110), resetsAt: Date.now() + 5 * HOUR_MS })]),
    ]);
    expect(worstProvider(s.hosts[0]!.providers, Date.now())?.providerId).toBe("codex");
    render(Banner, {}, backend({ snapshot: s, thread: threadState({ providerId: null }) }));
    const weekly = await findWindow("Weekly limit");
    expect(weekly.querySelector("[data-marker]")!.getAttribute("data-marker")).toBe("100");
    const head = await screen.findByTestId("headline");
    expect(head.textContent).toMatch(/^W limit runs out .+\.$/);
    expect(head.firstElementChild!.getAttribute("data-tone")).toBe("amber");
  });

  it("prefers the thread's provider over a worse one", async () => {
    render(Banner, {}, backend({ snapshot: twoProviders(), thread: threadState({ providerId: "codex" }) }));
    const session = await findWindow("Current session");
    expect(session.textContent).toBe("5H2h10%");
    expect(screen.queryByText("92%")).toBeNull();
  });

  it("breaks a tie by the later reset", () => {
    const s = snapshot([
      provider("claude-code", [win("Current session", 50, { resetsAt: Date.now() + HOUR_MS })]),
      provider("codex", [win("Weekly limit", 50, { resetsAt: Date.now() + 5 * 24 * HOUR_MS })]),
    ]);
    expect(worstProvider(s.hosts[0]!.providers, Date.now())?.providerId).toBe("codex");
  });

  it("says the limit is reached, in red", async () => {
    const hit = { status: "hit" as const, current: null, learned: null, main: null, early: false, warning: true };
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", [win("Current session", 100, { forecast: hit })])]) }));
    const head = await screen.findByTestId("headline");
    expect(head.textContent).toMatch(/^Limit reached\. Back .+\.$/);
    expect(head.firstElementChild!.getAttribute("data-tone")).toBe("red");
    expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("alert");
  });

  it("names the provider and plan when no window has a forecast", async () => {
    const s = snapshot([provider("claude-code", [win("Current session", 30, { forecast: null })], { planLabel: "Max" })]);
    opened();
    render(Banner, {}, backend({ snapshot: s }));
    expect(await screen.findByText("Claude Code · Max")).toBeTruthy();
    expect(screen.queryByTestId("headline")).toBeNull();
  });

  it("names a provider as bb does, in the band and in the reasons (UF-44)", async () => {
    const s = snapshot([provider("acp-grok", [win("Current session", 30, { forecast: null })])]);
    opened();
    render(Banner, {}, backend({ snapshot: s, thread: threadState({ providerId: "acp-grok" }) }), { providers: GROK });
    expect(await screen.findByText("Grok Build", { selector: "span.text-muted-foreground" })).toBeTruthy();
    cleanup();
    render(Banner, {}, backend({ snapshot: snapshot([provider("acp-grok", [], { status: "not_installed" })]) }), { providers: GROK });
    expect(await screen.findByText("Grok Build: not installed")).toBeTruthy();
  });

  it("joins the plan multiplier to the plan name (UF-11 AE1)", async () => {
    const s = snapshot([provider("claude-code", [win("Current session", 30, { forecast: null })], { planLabel: "Max", planMultiplier: 5 })]);
    opened();
    render(Banner, {}, backend({ snapshot: s }));
    expect(await screen.findByText("Claude Code · Max 5×")).toBeTruthy();
  });

  it("says when no data has arrived yet", async () => {
    render(Banner, {}, backend({ snapshot: snapshot([], { polledAt: null }) }));
    expect(await screen.findByText("No limit data yet")).toBeTruthy();
  });

  it("AE3: gives one line of reasons when no provider has windows", async () => {
    const s = snapshot([
      provider("claude-code", [], { status: "unauthenticated" }),
      provider("codex", [], { status: "error", message: "timeout" }),
    ]);
    render(Banner, {}, backend({ snapshot: s }));
    expect(await screen.findByText("Claude Code: no usage access · Codex: error: timeout")).toBeTruthy();
  });

  it("draws the context bar and colours its fill: 85% red, 60% amber", async () => {
    render(Banner, {}, backend({ thread: threadState({ context: { ...threadState().context!, percent: 85 } }) }));
    const ctx = await findWindow("context");
    // In words, as the limits beside it may show the share left; the tokens are the tooltip.
    expect(within(ctx).getByText("85% used").parentElement!.getAttribute("data-tone")).toBe("red");
    expect(ctx.textContent).not.toContain("150k");
    expect(ctx.title).toMatch(/^Context: ~?90k used of 150k/);
    expect(ctx.querySelector('[data-segment="messages"]')).toBeTruthy();
    cleanup();
    render(Banner, {}, backend());
    expect(within(await findWindow("context")).getByText("60% used").parentElement!.getAttribute("data-tone")).toBe("amber");
  });

  it("names the context in full, and in short in a narrow band", async () => {
    render(Banner, {}, backend());
    const ctx = await findWindow("context");
    expect(within(ctx).getByText("Context").className).toContain("@xl:inline");
    expect(within(ctx).getByText("Ctx").className).toContain("@xl:hidden");
  });

  it("drops «used» on a phone later when the row has its line to itself than when the toggle shares it", async () => {
    render(Banner, {}, backend({ snapshot: twoProviders() }));
    await waitFor(() => expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("calm"));
    const calm = await findWindow("context");
    expect(within(calm).getByText("60% used").className).toContain("@min-[20.5rem]:inline");
    expect(within(calm).getByText("60%").className).toContain("@min-[20.5rem]:hidden");
    cleanup();
    render(Banner, {}, backend({ snapshot: twoProviders(), thread: threadState({ context: { ...threadState().context!, percent: 85 } }) }));
    await waitFor(() => expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("alert"));
    expect(within(await findWindow("context")).getByText("85% used").className).toContain("@min-[17.5rem]:inline");
  });

  it("keeps the estimate's sign and the model window in the context's tooltip", async () => {
    const context = { ...threadState().context!, estimated: true, limitTokens: 150_000, windowTokens: 1_000_000 };
    render(Banner, {}, backend({ thread: threadState({ context }) }));
    const ctx = await findWindow("context");
    expect(ctx.textContent).not.toContain("~");
    expect(ctx.title).toBe("Context: ~90k used of 150k (window 1M)");
  });
});

describe("band, auto compact", () => {
  beforeEach(opened);
  const toggle = () => screen.findByRole("switch", { name: "Auto compact" });
  const actsAt = async () => (await screen.findByTestId("auto-compact-at")).textContent;

  it("has no threshold field: the threshold lives in the settings and the context card", async () => {
    render(Banner, {}, backend());
    await toggle();
    expect(screen.queryByRole("textbox", { name: "Auto compact threshold, %" })).toBeNull();
    expect((await screen.findByTestId("auto-compact-at")).parentElement!.title).toContain("settings");
  });

  it("follows the settings, turns the thread on at the current threshold and off again", async () => {
    const b = backend();
    render(Banner, {}, b);
    const sw = await toggle();
    expect(sw.getAttribute("aria-checked")).toBe("false");
    // The fixture's 80 % lands at 76 % below the provider's own point; the band names where it acts.
    expect(await actsAt()).toBe("Auto compact 76%");
    fireEvent.click(sw);
    await waitFor(() => expect(b.overrides).toEqual([{ autoCompact: "on", thresholdPercent: 80 }]));
    await waitFor(async () => expect((await toggle()).getAttribute("aria-checked")).toBe("true"));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(await toggle());
    await waitFor(() => expect(b.overrides.at(-1)).toEqual({ autoCompact: "off" }));
  });

  it("turns on at the thread's own threshold when it has one", async () => {
    const b = backend({ thread: threadState({ override: { autoCompact: "off", thresholdPercent: 65 } }) });
    render(Banner, {}, b);
    fireEvent.click(await toggle());
    await waitFor(() => expect(b.overrides.at(-1)).toEqual({ autoCompact: "on", thresholdPercent: 65 }));
  });

  it("keeps the thread's limit when the switch changes the mode", async () => {
    const b = backend({ thread: threadState({ override: { autoCompact: "on", thresholdPercent: 80, limitTokens: 100_000 } }) });
    render(Banner, {}, b);
    fireEvent.click(await toggle());
    await waitFor(() => expect(b.overrides.at(-1)).toEqual({ autoCompact: "off", limitTokens: 100_000 }));
  });

  it("shows on when the settings turn it on for every thread", async () => {
    const autoCompact = { enabled: true, thresholdPercent: 70, effectiveThresholdPercent: 70, effectiveThresholdTokens: 105_000, source: "settings" as const };
    render(Banner, {}, backend({ thread: threadState({ autoCompact }) }));
    expect((await toggle()).getAttribute("aria-checked")).toBe("true");
    expect(await actsAt()).toBe("Auto compact 70%");
  });

  it("says what auto-compact does next: planned before the cache expires, nothing while off or below the threshold", async () => {
    const autoCompact = { enabled: true, thresholdPercent: 70, effectiveThresholdPercent: 70, effectiveThresholdTokens: 105_000, source: "settings" as const };
    render(Banner, {}, backend({ thread: threadState({ autoCompact }) }));
    // The fixture's context is at 60 %: its own row shows that.
    await toggle();
    expect(screen.queryByTestId("auto-compact-next")).toBeNull();
    cleanup();
    render(Banner, {}, backend({ thread: threadState({ autoCompact: { ...autoCompact, effectiveThresholdPercent: 50, plannedAt: Date.now() + 12 * 60_000 } }) }));
    expect((await screen.findByTestId("auto-compact-next")).textContent).toBe("· auto-compact planned in 12m");
    cleanup();
    render(Banner, {}, backend());
    await toggle();
    expect(screen.queryByTestId("auto-compact-next")).toBeNull();
  });

  it("asks nothing when turned on past the threshold: it says when, and Compact is beside it", async () => {
    const autoCompact = { enabled: false, thresholdPercent: 50, effectiveThresholdPercent: 50, effectiveThresholdTokens: 75_000, source: "settings" as const };
    const b = backend({ thread: threadState({ autoCompact }) });
    render(Banner, {}, b);
    fireEvent.click(await toggle());
    await waitFor(() => expect(b.overrides).toEqual([{ autoCompact: "on", thresholdPercent: 50 }]));
    const next = await screen.findByTestId("auto-compact-next");
    expect(next.textContent).toBe("· rechecks after the next turn");
    expect(next.title).toBe("rechecks after the next turn");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(callsTo(b, "compact")).toEqual([]);
    fireEvent.click(within(screen.getByTestId("controls")).getByRole("button", { name: "Compact" }));
    await waitFor(() => expect(callsTo(b, "compact")).toEqual([{ method: "compact", input: { threadId: T } }]));
  });
});

describe("band, compact button", () => {
  beforeEach(opened);
  it("is disabled while the agent answers", async () => {
    render(Banner, {}, backend({ thread: threadState({ active: true }) }));
    expect(((await screen.findByRole("button", { name: "Compact" })) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is hidden when the provider cannot compact", async () => {
    render(Banner, {}, backend({ thread: threadState({ compactSupported: false }) }));
    await screen.findByRole("switch", { name: "Auto compact" });
    expect(screen.queryByRole("button", { name: "Compact" })).toBeNull();
  });

  it("is shown for summary and clear", async () => {
    render(Banner, {}, backend({ thread: threadState({ compactSupported: false, summaryClear: true }) }));
    const button = await screen.findByRole("button", { name: "Compact" });
    expect(button.closest("[title]")?.getAttribute("title")).toBe("Ask the agent for a summary, clear the context and send the summary back");
  });

  it("AE4: one click calls compact once and stays disabled until the answer", async () => {
    let resolve!: (r: CompactResult) => void;
    const b = backend({ compact: () => new Promise<CompactResult>((r) => (resolve = r)) });
    render(Banner, {}, b);
    const button = (await screen.findByRole("button", { name: "Compact" })) as HTMLButtonElement;
    fireEvent.click(button);
    fireEvent.click(button);
    const pending = (await screen.findByRole("button", { name: "Compacting…" })) as HTMLButtonElement;
    expect(pending.disabled).toBe(true);
    fireEvent.click(pending);
    expect(callsTo(b, "compact")).toEqual([{ method: "compact", input: { threadId: T } }]);
    await act(async () => resolve({ ok: true, message: null, entry: entry(0) }));
    expect(((await screen.findByRole("button", { name: "Compact" })) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows why a compact did not start and lets the user retry", async () => {
    render(Banner, {}, backend({ compact: async () => ({ ok: false, message: "The agent is answering", entry: null }) }));
    fireEvent.click(await screen.findByRole("button", { name: "Compact" }));
    expect(await screen.findByText("The agent is answering")).toBeTruthy();
    expect(((await screen.findByRole("button", { name: "Compact" })) as HTMLButtonElement).disabled).toBe(false);
  });

  it("falls back to a generic reason when the server gives none", async () => {
    render(Banner, {}, backend({ compact: async () => ({ ok: false, message: null, entry: null }) }));
    fireEvent.click(await screen.findByRole("button", { name: "Compact" }));
    expect(await screen.findByText("Compact did not start")).toBeTruthy();
  });
});

describe("band, expanded", () => {
  it("AE1: lists both providers, one line a window with its pace note as the tooltip, cost and the last 5 compacts", async () => {
    const s = twoProviders();
    s.recentCompactions = [0, 1, 2, 3, 4].map((i) => entry(i));
    render(Banner, {}, backend({ snapshot: s }));
    await expand();
    const claude = providerBlock("claude-code");
    expect(within(claude()!).getByText("Claude Code").title).toBe("Max");
    expect(claude()!.textContent).not.toContain("Max");
    expect((await findWindow("Current session", claude)).textContent).toBe("5H40%2h");
    const weekly = await findWindow("Weekly limit", claude);
    expect(weekly.textContent).toBe("W92%3d");
    expect(weekly.title).toContain("Tight, ~92% used, resets in 3d");
    const codex = providerBlock("codex");
    fireEvent.click(within(codex()!).getByRole("button"));
    const session = await findWindow("Current session", codex);
    expect(session.textContent).toBe("5H10%2h$1.25 of $20.00");
    expect(session.title).toBe("Lasts, ~20% used, resets in 2h\nCurrent pace: 20% by reset (main forecast)\nUsual pace (3 past windows): 130%");
    fireEvent.click(screen.getByRole("button", { name: "Compacts: 5" }));
    expect(within(screen.getByRole("list", { name: "Recent compacts" })).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getAllByText(/\(Codex\), auto: 85% → 30%, compacted/)).toHaveLength(5);
    expect(screen.queryByTestId("collapsed-row")).toBeNull();
  });

  it("names the plan with its multiplier in the provider's tooltip (UF-11 AE1, AE2)", async () => {
    const s = snapshot([
      provider("claude-code", [win("Current session", 40)], { planLabel: "Max", planMultiplier: 5 }),
      provider("codex", [win("Current session", 10)], { planLabel: "Plus", planMultiplier: 1 }),
    ]);
    render(Banner, {}, backend({ snapshot: s }));
    await expand();
    await waitFor(() => expect(providerBlock("claude-code")()).not.toBeNull());
    expect(within(providerBlock("claude-code")()!).getByText("Claude Code").title).toBe("Max 5×");
    expect(within(providerBlock("codex")()!).getByText("Codex").title).toBe("Plus");
  });

  it("the headline says which window runs out and when; its row only turns amber, the rest is its tooltip", async () => {
    const forecast = { status: "running" as const, current: { projectedPercent: 160, runOutAt: Date.now() + HOUR_MS }, learned: null, main: "current" as const, early: false, warning: true };
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", [win("Current session", 70, { forecast })])]) }));
    await expand();
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^5H limit runs out (at|\w{3}) .+\.$/);
    const session = await findWindow("Current session", providerBlock("claude-code"));
    // Runs out in 1 h, more than a tenth of five hours: will not last, amber.
    expect(within(session).getByText("70%").getAttribute("data-tone")).toBe("amber");
    expect(within(session).queryByTestId("window-runs-out")).toBeNull();
    // 30 % left over 2 h.
    expect(session.title).toMatch(/^Runs out (at|\w{3}) .+, 1h before reset\n≤15% an hour to last\n/);
  });

  it("a second window that runs out names its time under its own row", async () => {
    const out = (ms: number) => ({ status: "running" as const, current: { projectedPercent: 160, runOutAt: Date.now() + ms }, learned: null, main: "current" as const, early: false, warning: true });
    const windows = [win("Current session", 70, { forecast: out(HOUR_MS) }), win("Fable", 60, { forecast: out(20 * HOUR_MS), resetsAt: Date.now() + 48 * HOUR_MS })];
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", windows)]) }));
    await expand();
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^5H limit runs out/);
    const fable = await findWindow("Fable", providerBlock("claude-code"));
    const note = within(fable).getByTestId("window-runs-out");
    expect(note.textContent).toMatch(/^runs out /);
    expect(note.parentElement!.getAttribute("data-tone")).toBe("amber");
    expect(screen.getAllByTestId("window-runs-out")).toHaveLength(1);
  });

  it("reads a forecast from an older server without main as before", async () => {
    const forecast = { status: "running" as const, current: { projectedPercent: 160, runOutAt: Date.now() + HOUR_MS }, learned: null, warning: true };
    const w = win("Current session", 70, { forecast: forecast as never });
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", [w])]) }));
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^5H limit runs out/);
    await expand();
    expect((await findWindow("Current session", providerBlock("claude-code"))).title).toContain("1h before reset");
  });

  it("AE4: does not warn while early, whatever the usual pace says", async () => {
    const forecast = {
      status: "running" as const,
      current: null,
      learned: { projectedPercent: 110, runOutAt: Date.now() + HOUR_MS, basedOnWindows: 8 },
      main: "learned" as const,
      early: true,
      warning: false,
    };
    const w = win("Current session", 3, { forecast, resetsAt: Date.now() + 5 * HOUR_MS - 6 * 60_000 });
    opened();
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", [w])]) }));
    // No headline at all: the band names the provider, as with no forecast.
    expect((await screen.findAllByText("Claude Code")).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("headline")).toBeNull();
    const session = await findWindow("Current session", providerBlock("claude-code"));
    expect(session.textContent).toBe("5H3%4h 54m");
    expect(session.title).toContain("Too early, usually ~100%, resets in 4h 54m");
    expect(within(session).getByText("3%").getAttribute("data-tone")).toBe("muted");
    expect(session.querySelector("[data-marker]")).toBeNull();
  });

  it("speaks Russian for a window that runs out", async () => {
    const forecast = { status: "running" as const, current: { projectedPercent: 160, runOutAt: Date.now() + HOUR_MS }, learned: null, main: "current" as const, early: false, warning: true };
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", [win("Current session", 70, { forecast })])]) }), {
      settings: { language: "ru" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Подробнее" }));
    const session = await findWindow("Current session", providerBlock("claude-code"));
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^Лимит 5ч кончится в .+\.$/);
    expect(session.title).toMatch(/Кончится в .+, за 1ч до сброса\n≤15% в час, чтобы хватило/);
  });

  it("marks windows kept from an earlier answer", async () => {
    const s = twoProviders();
    s.hosts[0]!.providers[1] = { ...s.hosts[0]!.providers[1]!, status: "error", message: "timeout", measuredAt: Date.now() - 30 * 60_000 };
    render(Banner, {}, backend({ snapshot: s }));
    await expand();
    await waitFor(() => expect(providerBlock("codex")()?.textContent).toMatch(/error: timeout.*data from .+/));
  });

  it.each([true, false])("shows the planned compact and the cache apart, neither while a message is being sent (sending: %s)", async (isSubmitting) => {
    const now = Date.now();
    const thread = threadState({ cacheExpiresAt: now + 600_000 });
    thread.autoCompact = { ...thread.autoCompact, enabled: true, plannedAt: now + 420_000 };
    render(Banner, {}, backend({ thread }), { isSubmitting });
    await expand();
    fireEvent.click((await screen.findByTestId("context-summary")).closest("button")!);
    const details = await screen.findByTestId("context-details");
    if (isSubmitting) {
      expect(screen.queryByTestId("cache-left")).toBeNull();
      expect(screen.queryByText(/planned in/)).toBeNull();
    } else {
      expect(details.textContent).toContain("auto-compact planned in 7m");
      expect(details.textContent).toContain("Claude cache · ≈ 10 min left");
    }
  });

  it("shows the context on one line; a press opens its breakdown and the thread's limit", async () => {
    render(Banner, {}, backend());
    await expand();
    const row = (await screen.findByTestId("context-summary")).closest("button")!;
    expect(row.textContent).toBe("▸Context60%90k / 150k");
    expect(screen.queryByTestId("context-details")).toBeNull();
    fireEvent.click(row);
    const details = await screen.findByTestId("context-details");
    // The row above has the fill, the switch has the mode.
    expect(details.textContent).not.toContain("used");
    expect(details.textContent).not.toContain("Auto compact");
    expect(within(details).getByRole("textbox", { name: "Thread limit, k tokens" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Context breakdown" })).getByRole("listitem").textContent).toBe("Messages90k");
    expect(details.textContent).toContain("The provider compacts on its own at 117k (78% of the window)");
  });

  it("keeps the amount to the threshold inside the open context details", async () => {
    const autoCompact = { ...threadState().autoCompact, enabled: true };
    render(Banner, {}, backend({ thread: threadState({ autoCompact }) }), { settings: { language: "ru" } });
    expect((await findWindow("context")).textContent).toContain("занято 60%");
    expect(screen.queryByTestId("context-headroom")).toBeNull();
    await expand("Подробнее");
    const summary = await screen.findByTestId("context-summary");
    expect(summary.textContent).toBe("Контекст60%90k / 150k");
    expect(screen.queryByTestId("context-headroom")).toBeNull();
    fireEvent.click(summary);
    const details = await screen.findByTestId("context-details");
    expect(details.firstElementChild?.textContent).toBe("До порога автосжатия 24\u00a0000\u00a0токенов");
    fireEvent.click(summary);
    expect(screen.queryByTestId("context-headroom")).toBeNull();
  });

  it("shows another provider on one line and its windows on tap", async () => {
    render(Banner, {}, backend({ snapshot: twoProviders() }));
    await expand();
    const codex = providerBlock("codex");
    await waitFor(() => expect(codex()).not.toBeNull());
    const row = within(codex()!).getByRole("button");
    expect(row.textContent).toBe("▸Codex5H 10%");
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(codex()!.querySelector("[data-window]")).toBeNull();
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(codex()!.querySelector('[data-window="Current session"]')).not.toBeNull();
  });

  it("hides the recent compacts behind a row and has none when there are none", async () => {
    const s = twoProviders();
    s.recentCompactions = [entry(1)];
    render(Banner, {}, backend({ snapshot: s }));
    await expand();
    const row = await screen.findByRole("button", { name: "Compacts: 1" });
    expect(screen.queryByRole("list", { name: "Recent compacts" })).toBeNull();
    fireEvent.click(row);
    expect(within(screen.getByRole("list", { name: "Recent compacts" })).getAllByRole("listitem")).toHaveLength(1);
    cleanup();
    render(Banner, {}, backend({ snapshot: twoProviders() })); // still expanded: the state is kept per device
    await screen.findByTestId("banner-details");
    expect(screen.getByRole("button", { name: "Hide details" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("button", { name: /Compacts/ })).toBeNull();
  });

  it("scrolls the details inside a capped height; the one collapse button is in the header, outside them", async () => {
    render(Banner, {}, backend({ snapshot: twoProviders() }));
    await expand();
    const details = await screen.findByTestId("banner-details");
    expect(details.className).toContain("max-h-[45dvh]");
    expect(details.className).toContain("overflow-y-auto");
    const collapse = screen.getAllByRole("button", { name: /Hide details|Collapse/ });
    expect(collapse).toHaveLength(1);
    expect(details.contains(collapse[0]!)).toBe(false);
    fireEvent.click(collapse[0]!);
    expect(screen.queryByTestId("banner-details")).toBeNull();
    expect(await screen.findByTestId("collapsed-row")).toBeTruthy();
    expect(localStorage.getItem("usage-forecast:banner-expanded")).toBe("0");
  });

  it("C2: a calm band is one row of windows with the toggle, no headline and no controls", async () => {
    render(Banner, {}, backend({ snapshot: twoProviders() }));
    const row = await screen.findByTestId("collapsed-row");
    expect(row.className).toContain("flex-nowrap");
    await waitFor(() => expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("calm"));
    expect(screen.queryByTestId("headline")).toBeNull();
    expect(screen.queryByTestId("controls")).toBeNull();
    expect(screen.queryByRole("button", { name: "Compact" })).toBeNull();
    await expand();
    expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("expanded");
    expect((await screen.findByTestId("controls")).className.split(" ")).not.toContain("hidden");
  });

  it("C2: a window that runs out opens the band to the headline and Compact at any width", async () => {
    const forecast = { ...forecastOf(160)!, current: { projectedPercent: 160, runOutAt: Date.now() + HOUR_MS } };
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", [win("Current session", 70, { forecast })])]) }));
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^5H limit runs out/);
    expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("alert");
    expect(await screen.findByTestId("collapsed-row")).toBeTruthy();
    expect((await screen.findByTestId("controls")).className.split(" ")).not.toContain("hidden");
    expect(await screen.findByRole("button", { name: "Compact" })).toBeTruthy();
  });

  it("C2: opened by the context alone, a narrow band gives the headline's row to the controls", async () => {
    const context = { ...threadState().context!, percent: 85 };
    render(Banner, {}, backend({ snapshot: twoProviders(), thread: threadState({ context }) }));
    await waitFor(() => expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("alert"));
    await screen.findByTestId("headline");
    const classes = (id: string) => screen.getByTestId(id).className.split(" ");
    expect(classes("status")).toEqual(expect.arrayContaining(["hidden", "@2xl:block"]));
    expect(classes("controls")).toEqual(expect.arrayContaining(["flex", "flex-1", "@2xl:contents"]));
    expect(classes("controls")).not.toContain("w-full");
    cleanup();
    // A window that runs out has something to say: the headline keeps the first row.
    const forecast = { ...forecastOf(160)!, current: { projectedPercent: 160, runOutAt: Date.now() + HOUR_MS } };
    render(Banner, {}, backend({ snapshot: snapshot([provider("claude-code", [win("Current session", 70, { forecast })])]), thread: threadState({ context }) }));
    await screen.findByTestId("headline");
    expect(classes("status")).not.toContain("hidden");
    expect(classes("controls")).toEqual(expect.arrayContaining(["flex", "order-1", "w-full"]));
  });

  it("C2: an expired sign-in keeps the full band with its note", async () => {
    const s = snapshot([provider("codex", [win("Weekly limit", 6)], { status: "error", message: "session expired" })]);
    render(Banner, {}, backend({ snapshot: s, thread: threadState({ providerId: "codex" }) }));
    await screen.findByTestId("collapsed-row");
    await waitFor(() => expect(screen.getByTestId("usage-banner").getAttribute("data-band")).toBe("full"));
    expect(screen.getByTestId("usage-banner").textContent).toContain("session expired");
  });
});
