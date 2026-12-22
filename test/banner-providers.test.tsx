// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TokenDaysInput, Tokens } from "../src/shared/contract";
import { worstProvider } from "../src/app/model";
import { backend, callsTo, forecastOf, provider, render, snapshot, T, threadState, win } from "./app-fixtures";
import { Banner, twoProviders, findWindow, providerBlock } from "./banner-fixtures";

describe("band, Russian", () => {
  it("follows the language setting", async () => {
    render(Banner, {}, backend({ snapshot: twoProviders() }), { settings: { language: "ru" } });
    expect((await findWindow("Weekly limit")).textContent).toBe("Нед3д92%");
    fireEvent.click(screen.getByRole("button", { name: "Подробнее" }));
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^Впритык: ~92% до сброса .+\.$/);
    expect(await screen.findByRole("button", { name: "Сжать" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Авто-компакт" })).toBeTruthy();
    expect((await screen.findByTestId("context-details")).textContent).toContain("Контекст занято 60%");
  });
});

describe("band, pace state", () => {
  const expand = async () => fireEvent.click(await screen.findByRole("button", { name: "Show details" }));
  const fill = (el: HTMLElement) => el.querySelector<HTMLElement>("[aria-hidden] > span")!.className;
  const one = (w: ReturnType<typeof win>) => snapshot([provider("claude-code", [w])]);
  const runsOut = (projectedPercent: number, inMs: number) => ({
    ...forecastOf(projectedPercent)!,
    current: { projectedPercent, runOutAt: Date.now() + inMs },
  });

  it("AE1: a calm window at 80 % is normal on its bar, percent and note", async () => {
    render(Banner, {}, backend({ snapshot: one(win("Current session", 80, { forecast: forecastOf(83), pace: "calm" })) }));
    const session = await findWindow("Current session");
    expect(within(session).getByText("80%").getAttribute("data-tone")).toBe("normal");
    expect(fill(session)).toContain("bg-[#22b856]");
    await expand();
    const row = await findWindow("Current session", providerBlock("claude-code"));
    const note = within(row).getByText(/Lasts, ~83% used/);
    expect(note.getAttribute("data-tone")).toBeNull();
    expect(note.className).toContain("text-muted-foreground");
  });

  it("AE3: a tight window at 92 % is amber, its note too", async () => {
    render(Banner, {}, backend({ snapshot: one(win("Current session", 92, { forecast: forecastOf(94), pace: "tight" })) }));
    const session = await findWindow("Current session");
    expect(within(session).getByText("92%").getAttribute("data-tone")).toBe("amber");
    expect(fill(session)).toContain("bg-[#ea8a0c]");
    await expand();
    const row = await findWindow("Current session", providerBlock("claude-code"));
    expect(within(row).getByText(/^Tight, ~94% used/).getAttribute("data-tone")).toBe("amber");
  });

  it("a held will-not-last window stays amber while its note says it lasts", async () => {
    render(Banner, {}, backend({ snapshot: one(win("Current session", 40, { forecast: forecastOf(80), pace: "short" })) }));
    expect(within(await findWindow("Current session")).getByText("40%").getAttribute("data-tone")).toBe("amber");
    await expand();
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^On track/);
    const row = await findWindow("Current session", providerBlock("claude-code"));
    expect(within(row).getByText(/Lasts, ~80% used/).getAttribute("data-tone")).toBe("amber");
    expect(screen.queryByTestId("window-budget")).toBeNull();
  });

  it("a held will-not-last window whose run-out is now close is red with the critical headline", async () => {
    const w = win("Current session", 50, { forecast: runsOut(200, 20 * 60_000), pace: "short" });
    render(Banner, {}, backend({ snapshot: one(w) }));
    expect(within(await findWindow("Current session")).getByText("50%").getAttribute("data-tone")).toBe("red");
    const head = await screen.findByTestId("headline");
    expect(head.textContent).toBe("Runs out in 20m.");
    expect(head.firstElementChild!.getAttribute("data-tone")).toBe("red");
  });

  it("a window from an older server without pace renders from its forecast", async () => {
    const { pace: _pace, ...old } = win("Current session", 40, { forecast: runsOut(200, 90 * 60_000) });
    render(Banner, {}, backend({ snapshot: one(old as ReturnType<typeof win>) }));
    expect(within(await findWindow("Current session")).getByText("40%").getAttribute("data-tone")).toBe("amber");
    expect((await screen.findByTestId("headline")).textContent).toMatch(/^Runs out before/);
  });

  it("without a thread provider shows the one with the worst state, not the highest projection", () => {
    const s = snapshot([
      provider("claude-code", [win("Current session", 60, { forecast: forecastOf(95), pace: "tight" })]),
      provider("codex", [win("Current session", 30, { forecast: forecastOf(60), pace: "short" })]),
    ]);
    expect(worstProvider(s.hosts[0]!.providers, Date.now())?.providerId).toBe("codex");
  });
});

describe("hidden providers (UF-11)", () => {
  const expand = async () => fireEvent.click(await screen.findByRole("button", { name: "Show details" }));
  const settings = (hiddenProviders: string) => ({ autoCompactEnabled: false, autoCompactThresholdPercent: 80, pollIntervalMinutes: 2, hiddenProviders });
  const three = () =>
    snapshot([
      provider("claude-code", [win("Current session", 40)]),
      provider("codex", [win("Weekly limit", 97)]),
      provider("acp-opencode", [], { status: "unauthenticated" }),
    ]);

  it("leaves a hidden provider out of the other providers (AE3)", async () => {
    render(Banner, {}, backend({ snapshot: three() }), { settings: settings("acp-opencode") });
    await expand();
    await waitFor(() => expect(providerBlock("codex")()).not.toBeNull());
    expect(providerBlock("claude-code")()).not.toBeNull();
    expect(providerBlock("acp-opencode")()).toBeNull();
  });

  it("keeps the thread's own provider when it is hidden (AE4)", async () => {
    const b = backend({ snapshot: three(), thread: threadState({ providerId: "codex" }) });
    render(Banner, {}, b, { settings: settings("codex") });
    // The collapsed row draws the Codex window: Codex is the band's provider.
    expect((await findWindow("Weekly limit")).textContent).toContain("97%");
    expect(screen.getByTestId("collapsed-row").querySelector('[data-window="Current session"]')).toBeNull();
    await expand();
    await waitFor(() => expect(providerBlock("codex")()).not.toBeNull());
    expect(providerBlock("claude-code")()).not.toBeNull();
  });

  it("with every provider hidden shows only the thread's own one; case and spaces do not matter (AE7)", async () => {
    render(Banner, {}, backend({ snapshot: three() }), { settings: settings(" Claude-Code ,, CODEX acp-opencode nope") });
    await expand();
    await waitFor(() => expect(providerBlock("claude-code")()).not.toBeNull());
    expect(providerBlock("codex")()).toBeNull();
    expect(providerBlock("acp-opencode")()).toBeNull();
  });
});

describe("Hide button (UF-11 U4)", () => {
  const expand = async () => fireEvent.click(await screen.findByRole("button", { name: "Show details" }));
  const three = () =>
    snapshot([
      provider("claude-code", [win("Current session", 40)]),
      provider("codex", [win("Weekly limit", 30)]),
      provider("acp-opencode", [], { status: "unauthenticated" }),
    ]);

  it("hides another provider at once and saves it (AE6)", async () => {
    const b = backend({ snapshot: three() });
    render(Banner, {}, b);
    await expand();
    const hide = await screen.findByRole("button", { name: "Hide acp-opencode here and in notifications" });
    expect(hide.textContent).toBe("Hide");
    expect(hide.parentElement!.closest("button")).toBeNull();
    fireEvent.click(hide);
    await waitFor(() => expect(providerBlock("acp-opencode")()).toBeNull());
    expect(providerBlock("codex")()).not.toBeNull();
    await waitFor(() => expect(callsTo(b, "hideProvider").map((c) => c.input)).toEqual([{ providerId: "acp-opencode" }]));
  });

  it("puts the button in the opened content of a provider with windows, never in its summary", async () => {
    render(Banner, {}, backend({ snapshot: three() }));
    await expand();
    await waitFor(() => expect(providerBlock("codex")()).not.toBeNull());
    const codex = providerBlock("codex")!;
    const summary = within(codex()!).getByRole("button", { expanded: false });
    expect(within(codex()!).queryByTestId("hide-provider")).toBeNull();
    fireEvent.click(summary);
    const hide = await within(codex()!).findByRole("button", { name: "Hide Codex here and in notifications" });
    expect(summary.contains(hide)).toBe(false);
    expect(hide.parentElement!.closest("button")).toBeNull();
  });

  it("gives the thread's own provider no button", async () => {
    render(Banner, {}, backend({ snapshot: three() }));
    await expand();
    await waitFor(() => expect(providerBlock("claude-code")()).not.toBeNull());
    expect(within(providerBlock("claude-code")()!).queryByTestId("hide-provider")).toBeNull();
  });

  it("gives the thread's own provider no button when it has no windows and sits among the others", async () => {
    render(Banner, {}, backend({ snapshot: three(), thread: threadState({ providerId: "acp-opencode" }) }));
    await expand();
    await waitFor(() => expect(providerBlock("acp-opencode")()).not.toBeNull());
    expect(within(providerBlock("acp-opencode")()!).queryByTestId("hide-provider")).toBeNull();
  });

  it("brings the block back when the save fails", async () => {
    const b = backend({ snapshot: three(), hideProvider: async () => Promise.reject(new Error("settings write failed")) });
    render(Banner, {}, b);
    await expand();
    fireEvent.click(await screen.findByRole("button", { name: "Hide acp-opencode here and in notifications" }));
    await waitFor(() => expect(callsTo(b, "hideProvider")).toHaveLength(1));
    await waitFor(() => expect(providerBlock("acp-opencode")()).not.toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("speaks Russian", async () => {
    render(Banner, {}, backend({ snapshot: three() }), { settings: { language: "ru" } });
    fireEvent.click(await screen.findByRole("button", { name: "Подробнее" }));
    const hide = await screen.findByRole("button", { name: "Скрыть acp-opencode здесь и в уведомлениях" });
    expect(hide.textContent).toBe("Скрыть");
  });
});

describe("band, token line (UF-12)", () => {
  const expand = async (name = "Show details") => fireEvent.click(await screen.findByRole("button", { name }));
  const pair = (work: number, all: number) => ({ work, all });
  const claude = { providerId: "claude-code", today: pair(310_000, 2_500_000), month: pair(4_200_000, 31_000_000) };
  const counted = async (): Promise<Tokens> => ({
    thread: pair(86_000, 1_234_567),
    providers: [claude, { providerId: "codex", today: pair(5_000, 9_000), month: pair(7_000, 12_000) }],
    backfillDone: true,
  });

  it("shows the thread, today and month of the thread's provider, below the limit windows", async () => {
    const b = backend({ tokens: counted });
    render(Banner, {}, b);
    expect(screen.queryByTestId("tokens-line")).toBeNull();
    await expand();
    const line = await screen.findByTestId("tokens-line");
    expect(line.textContent).toBe("Tokens: thread 86k · today 310k · month 4.2M");
    const details = screen.getByTestId("banner-details");
    expect(details.contains(line)).toBe(true);
    const input = callsTo(b, "tokens")[0]!.input as { threadId: string; dayStart: number; monthStart: number };
    expect(input.threadId).toBe(T);
    expect(input.monthStart).toBeLessThanOrEqual(input.dayStart);
  });

  it("adds the thread's cost when it has one", async () => {
    const priced = async (): Promise<Tokens> => ({ ...(await counted()), thread: { ...pair(86_000, 1_234_567), cost: { usd: 4.2, since: null } } });
    render(Banner, {}, backend({ tokens: priced }));
    await expand();
    const line = await screen.findByTestId("tokens-line");
    expect(line.textContent).toBe("Tokens: thread 86k (≈ $4.20) · today 310k · month 4.2M");
    expect(line.getAttribute("title")).toContain("This thread: ≈ $4.20 at API prices, up to its last finished turn. An estimate");
  });

  it("puts the full sums with cache reads and the BB-only note in the tooltip", async () => {
    render(Banner, {}, backend({ tokens: counted }));
    await expand();
    const title = (await screen.findByTestId("tokens-line")).getAttribute("title");
    expect(title).toBe(
      [
        "Tokens without cache reads (with them in brackets).",
        "This thread: 86 000 (1 234 567).",
        "The provider today: 310 000 (2 500 000).",
        "The provider this month: 4 200 000 (31 000 000).",
        "Counts BB threads only; use of the same account outside BB is not included.",
      ].join("\n"),
    );
  });

  it("speaks Russian", async () => {
    render(Banner, {}, backend({ tokens: counted }), { settings: { language: "ru" } });
    await expand("Подробнее");
    expect((await screen.findByTestId("tokens-line")).textContent).toBe("Токены: тред 86 тыс. · сегодня 310 тыс. · месяц 4,2 млн");
  });

  it("draws the provider's last 30 days next to the line, today last", async () => {
    const tokenDays = async ({ bounds }: TokenDaysInput) => {
      const n = bounds.length - 1;
      const days = Array.from({ length: n }, (_, i): [number, number, number] => [0, i === n - 1 ? 2_000 : i === n - 3 ? 1_000 : 0, 0]);
      return { providers: [{ providerId: "claude-code", days, before: { work: 0, all: 0, out: 0 } }], outSince: 0, since: bounds[0]!, backfillDone: true };
    };
    render(Banner, {}, backend({ tokens: counted, tokenDays }));
    await expand();
    const spark = await screen.findByTestId("token-spark");
    expect(spark.getAttribute("aria-label")).toBe("Last 30 days: 3k");
    const bars = Array.from(spark.querySelectorAll("rect")).map((r) => Number(r.getAttribute("height")));
    expect(bars).toHaveLength(30);
    expect(bars.at(-1)).toBe(12);
    expect(bars.at(-3)).toBe(6);
    expect(bars[0]).toBe(1);
  });

  it("has no chart while the provider counted nothing in 30 days", async () => {
    const b = backend({ tokens: counted });
    render(Banner, {}, b);
    await expand();
    await screen.findByTestId("tokens-line");
    await waitFor(() => expect(callsTo(b, "tokenDays").length).toBeGreaterThan(0));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByTestId("token-spark")).toBeNull();
  });

  it("without the thread's own total shows today and month only", async () => {
    render(Banner, {}, backend({ tokens: async () => ({ thread: null, providers: [claude], backfillDone: false }) }));
    await expand();
    expect((await screen.findByTestId("tokens-line")).textContent).toBe("Tokens: today 310k · month 4.2M");
  });

  it("AE7: a Hermes thread with no events and no provider sums has no line", async () => {
    const b = backend({ thread: threadState({ providerId: "acp-hera" }), tokens: async () => ({ thread: null, providers: [claude], backfillDone: true }) });
    render(Banner, {}, b);
    await expand();
    await waitFor(() => expect(callsTo(b, "tokens")).toHaveLength(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByTestId("tokens-line")).toBeNull();
  });

  it("a failed query shows no line and no error", async () => {
    const b = backend({ tokens: async () => Promise.reject(new Error("tokens failed")) });
    render(Banner, {}, b);
    await expand();
    await waitFor(() => expect(callsTo(b, "tokens").length).toBeGreaterThan(0));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByTestId("tokens-line")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/tokens failed/)).toBeNull();
  });
});

it("keeps the weekly and session bars in one row with distinct percentages", async () => {
  render(Banner, {}, backend({ snapshot: twoProviders() }));
  const weekly = await findWindow("Weekly limit");
  const session = await findWindow("Current session");
  expect(weekly.textContent).toContain("92%");
  expect(session.textContent).toContain("40%");
  expect(session.closest('[data-testid="collapsed-row"]')).toBe(screen.getByTestId("collapsed-row"));
});
