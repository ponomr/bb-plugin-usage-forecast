import { describe, expect, it } from "vitest";
import { formatTime, limitPercent, limitPercentText } from "../src/app/format";
import { PERCENT_MODE } from "../src/shared/setting-enums";
import { en, ru } from "../src/app/i18n";
import { evenPercent, headline, paceDetails, windowBudget, windowNote, windowView } from "../src/app/model";
import type { LimitWindow } from "../src/shared/contract";
import { type ClosedWindow, forecastWindow } from "../src/shared/forecast";
import { DAY_MS, HOUR_MS, MIN_MS } from "../src/shared/windows";

// Local noon on a Monday, so a run-out a few hours away is still today.
const NOW = new Date(2026, 10, 16, 12, 0).getTime();
const FIVE_HOURS = 5 * HOUR_MS;
const WEEK = 7 * DAY_MS;

function closed(peak: number, count: number): ClosedWindow[] {
  return Array.from({ length: count }, (_, i) => ({
    startedAt: NOW - (count - i + 1) * FIVE_HOURS,
    resetAt: NOW - (count - i) * FIVE_HOURS,
    peakUsedPercent: peak,
  }));
}

function win(label: string, usedPercent: number, remaining: number, durationMs: number, history: ClosedWindow[] = []): LimitWindow {
  const resetsAt = NOW + remaining;
  return {
    label,
    usedPercent,
    resetsAt,
    model: null,
    cost: null,
    durationMs,
    forecast: forecastWindow({ usedPercent, resetsAt, durationMs, now: NOW, closedWindows: history }),
    pace: null,
  };
}

const note = (w: LimitWindow, s = en) => windowNote(s, windowView(w, NOW), NOW);
const budget = (w: LimitWindow, s = en) => windowBudget(s, windowView(w, NOW), NOW);

describe("window note and budget", () => {
  // AE1: 60 % after 4 of 7 days is 15 % a day; it runs out in 2d 16h, 8h before the reset.
  const ae1 = win("Weekly limit", 60, 3 * DAY_MS, WEEK);
  const ae1RunOut = NOW + (40 / 15) * DAY_MS;

  it("AE1: gives the run-out weekday and time, the shortfall and the daily budget", () => {
    const v = windowView(ae1, NOW);
    expect(v.status).toBe("out");
    expect(v.tone).not.toBe("normal");
    expect(note(ae1)).toBe(`Runs out Thu ${formatTime(en, ae1RunOut)}, 8h before reset`);
    expect(budget(ae1)).toBe("≤13% a day to last");
  });

  it("AE1 in Russian", () => {
    expect(note(ae1, ru)).toBe(`Кончится в чт ${formatTime(ru, ae1RunOut)}, за 8ч до сброса`);
    expect(budget(ae1, ru)).toBe("≤13% в день, чтобы хватило");
  });

  it("gives the time alone when the run-out is today", () => {
    // 80 % after 2 h of 5 is 40 %/h: out in 30 minutes, 2h 30m before the reset.
    const w = win("Current session", 80, 3 * HOUR_MS, FIVE_HOURS);
    expect(note(w)).toBe(`Runs out at ${formatTime(en, NOW + 30 * MIN_MS)}, 2h 30m before reset`);
    expect(note(w, ru)).toBe(`Кончится в ${formatTime(ru, NOW + 30 * MIN_MS)}, за 2ч 30м до сброса`);
    expect(budget(w)).toBe("≤7% an hour to last");
  });

  it("AE5: gives the percent left when less than an hour remains", () => {
    const w = win("Current session", 95, 30 * MIN_MS, FIVE_HOURS);
    expect(windowView(w, NOW).status).toBe("out");
    expect(budget(w)).toBe("5% left");
    expect(budget(w, ru)).toBe("осталось 5%");
  });

  it("AE6: a window that lasts, as used and as left, and has no budget", () => {
    // 30 % after 2 of 5 hours: 75 % at the reset.
    const w = win("Current session", 30, 3 * HOUR_MS, FIVE_HOURS);
    expect(note(w)).toBe("Lasts, ~75% used, resets in 3h");
    expect(budget(w)).toBeNull();
    // 57 % at the reset: about 43 % left.
    const ae6 = win("Current session", 22.8, 3 * HOUR_MS, FIVE_HOURS);
  });

  it("reads exactly 100 % as lasting, tight", () => {
    const w = win("Current session", 40, 3 * HOUR_MS, FIVE_HOURS);
    expect(windowView(w, NOW)).toMatchObject({ status: "ok", raw: "tight", pace: "tight", tone: "amber" });
    expect(note(w)).toBe("Tight, ~100% used, resets in 3h");
    expect(budget(w)).toBeNull();
  });

  it("AE3: too early to judge, with and without past windows", () => {
    // 10 minutes into a five-hour window; a usual peak of 40 % adds 38.7 % for the rest.
    const early = (history: ClosedWindow[]) => win("Current session", 3, FIVE_HOURS - 10 * MIN_MS, FIVE_HOURS, history);
    const withHistory = early(closed(37, 8));
    expect(windowView(withHistory, NOW).status).toBe("early");
    expect(note(withHistory)).toBe("Too early, usually ~39%, resets in 4h 50m");
    expect(note(withHistory, ru)).toBe("Рано судить, обычно ~39%, сброс через 4ч 50м");
    expect(note(early([]))).toBe("Too early, resets in 4h 50m");
    expect(note(early([]), ru)).toBe("Рано судить, сброс через 4ч 50м");
  });

  it("AE4: an early window above 100 % by the usual pace does not warn", () => {
    const w = win("Current session", 3, FIVE_HOURS - 6 * MIN_MS, FIVE_HOURS, closed(110, 8));
    const v = windowView(w, NOW);
    expect(v).toMatchObject({ status: "early", tone: "muted", marker: null, runOutAt: null });
    expect(budget(w)).toBeNull();
    expect(headline(en, [v], NOW)).toBeNull();
  });

  it("AE2: the current pace speaks when the usual one runs out", () => {
    // 20 % after 2.5 h: 40 % at the reset; a usual peak of 200 % gives 120 %.
    const w = win("Current session", 20, FIVE_HOURS / 2, FIVE_HOURS, closed(200, 3));
    const v = windowView(w, NOW);
    expect(v).toMatchObject({ status: "ok", tone: "normal" });
    expect(headline(en, [v], NOW)?.text).toMatch(/^On track/);
  });

  it("keeps the hit and no-forecast notes", () => {
    expect(note(win("Current session", 100, 2 * HOUR_MS, FIVE_HOURS))).toBe("Limit reached – resets in 2h");
    const unknown: LimitWindow = { ...win("Opus", 40, 2 * HOUR_MS, FIVE_HOURS), durationMs: null, forecast: null };
    expect(note(unknown)).toBe("No forecast yet – resets in 2h");
    expect(note({ ...unknown, resetsAt: null })).toBe("No reset time");
  });
});

describe("pace details", () => {
  it("marks the main projection when both are shown", () => {
    const w = win("Current session", 20, FIVE_HOURS / 2, FIVE_HOURS, closed(200, 3));
    expect(paceDetails(en, w)).toBe("Current pace: 40% by reset (main forecast)\nUsual pace (3 past windows): 120%");
    expect(paceDetails(ru, w)).toBe("По текущему темпу к сбросу: 40% (основной прогноз)\nПо прошлым окнам (3): 120%");
  });

  it("shows one plain line with one projection", () => {
    expect(paceDetails(en, win("Current session", 20, FIVE_HOURS / 2, FIVE_HOURS))).toBe("Current pace: 40% by reset");
    const early = win("Current session", 3, FIVE_HOURS - 10 * MIN_MS, FIVE_HOURS, closed(37, 8));
    expect(paceDetails(en, early)).toBe("Usual pace (8 past windows): 39%");
  });
});

describe("pace state", () => {
  const view = (w: LimitWindow) => windowView(w, NOW);
  const head = (ws: LimitWindow[], s = en) => headline(s, ws.map(view), NOW);
  // 40 % one hour into five hours: 200 % at the reset, out in 1 h 30 m.
  const short = () => win("Current session", 40, 4 * HOUR_MS, FIVE_HOURS);

  it("AE1: 80 % ten minutes before the reset on an even pace is calm", () => {
    const w = win("Current session", 80, 10 * MIN_MS, FIVE_HOURS);
    expect(view(w)).toMatchObject({ status: "ok", raw: "calm", pace: "calm", tone: "normal" });
    expect(note(w)).toBe("Lasts, ~83% used, resets in 10m");
    expect(head([w])?.tone).toBe("normal");
  });

  it("AE3: 92 % five minutes before the reset is tight, amber, with the tight note", () => {
    const w = win("Current session", 92, 5 * MIN_MS, FIVE_HOURS);
    expect(view(w)).toMatchObject({ status: "ok", raw: "tight", tone: "amber" });
    expect(note(w)).toBe("Tight, ~94% used, resets in 5m");
    expect(note(w, ru)).toBe("Впритык, к сбросу ~94%, сброс через 5м");
    expect(head([w])).toEqual({ text: `Tight: ~94% by the ${formatTime(en, NOW + 5 * MIN_MS)} reset.`, tone: "amber" });
    expect(head([w], ru)?.text).toBe(`Впритык: ~94% до сброса в ${formatTime(ru, NOW + 5 * MIN_MS)}.`);
  });

  it("AE2: will not last is amber; thirty minutes before the run-out it is critical and red", () => {
    expect(view(short())).toMatchObject({ status: "out", raw: "short", tone: "amber" });
    const soon = short();
    expect(head([soon])).toMatchObject({ text: `5-hour limit runs out at ${formatTime(en, view(soon).runOutAt!)}.`, tone: "amber", runsOut: soon });
    // 90 % after 4 h: 22.5 %/h, out in 27 minutes.
    const w = win("Current session", 90, HOUR_MS, FIVE_HOURS);
    expect(view(w)).toMatchObject({ status: "out", raw: "critical", pace: "critical", tone: "red" });
    expect(note(w)).toMatch(/^Runs out at .+, 33m before reset$/);
    expect(head([w])).toMatchObject({ text: "5-hour limit runs out in 27m.", tone: "red", runsOut: w });
    expect(head([w], ru)?.text).toBe("Лимит 5 часов кончится через 27м.");
    // The weekly window has its own name, any other goes by its label.
    const named = (label: string) => head([{ ...w, label }], ru)?.text;
    expect(named("Weekly limit")).toBe("Недельный лимит кончится через 27м.");
    expect(named("Fable")).toBe("Fable кончится через 27м.");
  });

  it("P1: without a pace the window is not coloured; only a reached limit is red", () => {
    const early = win("Current session", 3, FIVE_HOURS - 5 * MIN_MS, FIVE_HOURS);
    expect(view(early)).toMatchObject({ status: "early", raw: null, pace: null, tone: "muted" });
    const unknown = (used: number): LimitWindow => ({ ...win("Opus", used, 2 * DAY_MS, WEEK), durationMs: null, forecast: null });
    expect(view(unknown(80))).toMatchObject({ status: "idle", pace: null, tone: "muted" });
    expect(view(unknown(92))).toMatchObject({ status: "idle", pace: null, tone: "muted" });
    expect(view(unknown(100))).toMatchObject({ status: "hit", pace: "hit", tone: "red" });
  });

  it("a held state colours the window while every text follows the current pace", () => {
    // Calm now (32 % after 2 h: 80 % at the reset), still held as will-not-last by the server.
    const w = { ...win("Current session", 32, 3 * HOUR_MS, FIVE_HOURS), pace: "short" as const };
    expect(w.forecast!.current).toMatchObject({ runOutAt: null });
    expect(view(w)).toMatchObject({ status: "ok", raw: "calm", pace: "short", tone: "amber" });
    expect(note(w)).toBe("Lasts, ~80% used, resets in 3h");
    expect(budget(w)).toBeNull();
    expect(head([w])?.text).toMatch(/^On track/);
  });

  it("reads a window stored before the upgrade from its raw state", () => {
    const { pace: _pace, ...old } = short();
    expect(view(old as LimitWindow)).toMatchObject({ status: "out", raw: "short", pace: "short", tone: "amber" });
  });

  it("turns critical between polls when the run-out comes within a tenth of the window", () => {
    const w = { ...win("Current session", 90, HOUR_MS, FIVE_HOURS), pace: "short" as const };
    expect(view(w)).toMatchObject({ raw: "critical", pace: "critical", tone: "red" });
    expect(head([w])?.text).toBe("5-hour limit runs out in 27m.");
  });

  it("AE8: a tight weekly window speaks over a calm session", () => {
    const session = win("Current session", 20, 3 * HOUR_MS, FIVE_HOURS);
    const weekly = win("Weekly limit", 87, DAY_MS / 2, WEEK);
    expect(view(session).raw).toBe("calm");
    expect(view(weekly).raw).toBe("tight");
    expect(head([session, weekly])?.text).toMatch(/^Tight: ~94% by/);
  });

  it("orders the headline: hit, critical, short, tight, calm", () => {
    const hit = win("Weekly limit", 100, DAY_MS, WEEK);
    const crit = win("Current session", 90, HOUR_MS, FIVE_HOURS);
    const tight = win("Weekly limit", 87, DAY_MS / 2, WEEK);
    const calm = win("Current session", 20, 3 * HOUR_MS, FIVE_HOURS);
    expect(head([calm, tight, short(), crit, hit])?.text).toMatch(/^Limit reached/);
    expect(head([calm, tight, short(), crit])?.text).toMatch(/runs out in/);
    expect(head([calm, tight, short()])?.text).toMatch(/runs out at/);
    expect(head([calm, tight])?.text).toMatch(/^Tight/);
    expect(head([calm])?.text).toMatch(/^On track/);
  });
});

describe("even-pace tick", () => {
  it("sits where an even pace would be now", () => {
    expect(evenPercent({ resetsAt: NOW + 3 * HOUR_MS, durationMs: FIVE_HOURS }, NOW)).toBeCloseTo(40);
    expect(windowView(win("Current session", 30, 3 * HOUR_MS, FIVE_HOURS), NOW).even).toBeCloseTo(40);
  });

  it("is absent without a duration, without a reset or after the reset", () => {
    expect(evenPercent({ resetsAt: NOW + HOUR_MS, durationMs: null }, NOW)).toBeNull();
    expect(evenPercent({ resetsAt: null, durationMs: FIVE_HOURS }, NOW)).toBeNull();
    expect(evenPercent({ resetsAt: NOW, durationMs: FIVE_HOURS }, NOW)).toBeNull();
  });

  it("clamps a reset further away than the window", () => {
    expect(evenPercent({ resetsAt: NOW + 2 * FIVE_HOURS, durationMs: FIVE_HOURS }, NOW)).toBe(0);
  });
});

describe("percent mode: left", () => {
  const left = { ...en, percentMode: "left" as const };
  const leftRu = { ...ru, percentMode: "left" as const };

  it("defaults to the share left and reads anything unknown as it", () => {
    expect(PERCENT_MODE.parse(undefined)).toBe("left");
    expect(PERCENT_MODE.parse("x")).toBe("left");
    expect(PERCENT_MODE.parse("used")).toBe("used");
  });

  it("speaks of the share left at the reset", () => {
    // 30 % after 2 of 5 hours: 75 % used, 25 % left at the reset.
    const w = win("Current session", 30, 3 * HOUR_MS, FIVE_HOURS);
    expect(note(w, left)).toBe("Lasts, ~25% left, resets in 3h");
    expect(note(w, leftRu)).toBe("Хватит, к сбросу останется ~25%, сброс через 3ч");
    expect(paceDetails(left, w)).toBe("Current pace: 25% left by reset");
  });

  it("formats a percent for titles", () => {
    expect(limitPercentText(left, 41)).toBe("59% left");
    expect(limitPercentText(leftRu, 41)).toBe("осталось 59%");
    expect(limitPercentText(en, 41)).toBe("41%");
    expect(limitPercent(left, 120)).toBe(0);
  });
});

it("exposes the same widget keys and unit keys in both languages", () => {
  expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
  expect(Object.keys(ru.unit)).toEqual(Object.keys(en.unit));
  expect([en.locale, ru.locale]).toEqual(["en-US", "ru-RU"]);
});
