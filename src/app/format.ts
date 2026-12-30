// Formatters for the UI text: provider names, statuses, spans, token counts,
// times. Each takes the string table of the current language.

import type { CompactLogEntry, ProviderStatus, ThreadContext, ThreadCost } from "../shared/contract";
import { formatUsd } from "../shared/costs";
import { formatPercent } from "../shared/thresholds";
import { DAY_MS, HOUR_MS, MIN_MS, showsModelTag } from "../shared/windows";
import type { Strings } from "./i18n";

const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  "claude-code": "Claude Code",
  codex: "Codex",
};

export function providerName(s: Strings, providerId: string | null): string {
  if (providerId === null) return s.provider;
  return Object.hasOwn(PROVIDER_NAMES, providerId) ? PROVIDER_NAMES[providerId]! : providerId;
}

/** A provider's name by its id; the app's own (`useProviderName`) knows bb's names too. */
export type NameOf = (providerId: string) => string;

/** Why a provider has no fresh data, or null for `ok`. */
export function statusText(s: Strings, status: ProviderStatus, message: string | null = null): string | null {
  if (status === "ok") return null;
  if (status === "error" && message) return s.statusError(message);
  return s.status[status];
}

/** "60%", or "~60%" for an estimated fill. */
export function contextPercent(percent: number, estimated: boolean): string {
  return `${estimated ? "~" : ""}${formatPercent(percent)}`;
}

/** "90k / 150k": the fill against the working limit. */
export function usedOfLimit(usedTokens: number, limitTokens: number): string {
  return `${shortTokens(usedTokens)} / ${shortTokens(limitTokens)}`;
}

/** The hover text of the context's row: the fill against the working limit, and the model window when it is larger. */
export function contextTitle(s: Strings, ctx: Pick<ThreadContext, "usedTokens" | "limitTokens" | "windowTokens" | "estimated">): string {
  const used = `${ctx.estimated ? "~" : ""}${shortTokens(ctx.usedTokens)}`;
  return s.contextTitle(used, shortTokens(ctx.limitTokens), ctx.limitTokens < ctx.windowTokens ? shortTokens(ctx.windowTokens) : null);
}

/** The hover text of a thread's cost: the figure, from when it counts, and what it is an estimate of. */
export function threadCostTitle(s: Strings, { usd, since, partial }: ThreadCost): string {
  const from = since === null ? null : new Intl.DateTimeFormat(s.locale, { day: "numeric", month: "long" }).format(since);
  return `${s.threadCostTitle(formatUsd(usd), s.tokensCost(from))}${partial ? ` ${s.threadCostPart}` : ""} ${s.tokensCostTitle}`;
}

/** 90000 → "90 000" with a plain space, so the text is the same in every locale build. */
export function formatTokens(tokens: number): string {
  return String(Math.round(tokens)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** 1 000 000 → "1M", 1 500 000 → "1.5M", 190 000 → "190k", 999 → "999". */
export function shortTokens(tokens: number): string {
  const n = Math.max(0, Math.round(tokens));
  if (n < 1000) return String(n);
  const k = Math.round(n / 1000);
  if (k < 1000) return `${k}k`;
  return `${Number((n / 1_000_000).toFixed(1))}M`;
}

const DAY_MIN = DAY_MS / MIN_MS;
const HOUR_MIN = HOUR_MS / MIN_MS;

/** A span rounded to minutes: "2d 20h", "4h 17m", "23m", "<1m". */
export function formatSpan(s: Strings, ms: number): string {
  const total = Math.round(ms / MIN_MS);
  if (total < 1) return `<1${s.unit.m}`;
  const days = Math.floor(total / DAY_MIN);
  const hours = Math.floor((total % DAY_MIN) / HOUR_MIN);
  const minutes = total % HOUR_MIN;
  if (days > 0) return hours > 0 ? `${days}${s.unit.d} ${hours}${s.unit.h}` : `${days}${s.unit.d}`;
  if (hours > 0) return minutes > 0 ? `${hours}${s.unit.h} ${minutes}${s.unit.m}` : `${hours}${s.unit.h}`;
  return `${minutes}${s.unit.m}`;
}

/** The reset in a sentence: "resets in 4h 12m". */
export function formatResetIn(s: Strings, resetsAt: number | null, now: number): string | null {
  if (resetsAt === null) return null;
  if (resetsAt <= now) return s.resetNow;
  return s.resetsIn(formatSpan(s, resetsAt - now));
}

/** The reset's local time on its own: "19:59" today, else "Sat 19:59". */
export function formatResetAt(s: Strings, resetsAt: number, now: number): string {
  const { time, weekday } = formatRunOut(s, resetsAt, now);
  return weekday === null ? time : `${weekday} ${time}`;
}

export function formatAgo(s: Strings, at: number, now: number): string {
  const ms = now - at;
  if (ms < MIN_MS) return s.justNow;
  return s.ago(formatSpan(s, ms));
}

/** Local time of day: "4:30 PM" or "16:30". */
export function formatTime(s: Strings, at: number): string {
  return new Date(at).toLocaleTimeString(s.locale, { hour: "numeric", minute: "2-digit" });
}

/** Local clock time, with the date when it is not today. */
export function formatClock(s: Strings, at: number, now: number): string {
  const date = new Date(at);
  const time = formatTime(s, at);
  if (new Date(now).toDateString() === date.toDateString()) return time;
  return `${date.toLocaleDateString(s.locale, { day: "numeric", month: "short" })}, ${time}`;
}

/** A moment as its local time when it is today, else as its short date («Dec 12»). */
export function formatDay(s: Strings, at: number, now: number): string {
  const date = new Date(at);
  if (new Date(now).toDateString() === date.toDateString()) return formatTime(s, at);
  return date.toLocaleDateString(s.locale, { day: "numeric", month: "short" });
}

/** A run-out moment: the local time, and the short weekday when it is not today. */
export function formatRunOut(s: Strings, at: number, now: number): { time: string; weekday: string | null } {
  const date = new Date(at);
  const today = new Date(now).toDateString() === date.toDateString();
  return { time: formatTime(s, at), weekday: today ? null : date.toLocaleDateString(s.locale, { weekday: "short" }) };
}

export function formatCost(s: Strings, cost: { usedUsdCents: number; limitUsdCents: number }): string {
  return s.cost(`$${(cost.usedUsdCents / 100).toFixed(2)}`, `$${(cost.limitUsdCents / 100).toFixed(2)}`);
}

export function compactEntryText(s: Strings, entry: CompactLogEntry, nameOf: NameOf = (id) => providerName(s, id)): string {
  const fill =
    entry.beforePercent === null
      ? ""
      : entry.afterPercent === null
        ? ` ${formatPercent(entry.beforePercent)}`
        : ` ${formatPercent(entry.beforePercent)} → ${formatPercent(entry.afterPercent)}`;
  return `${entry.threadId} (${entry.providerId === null ? s.provider : nameOf(entry.providerId)}), ${s.trigger[entry.trigger]}:${fill}, ${s.result[entry.result]}${
    entry.method === "summary" ? s.viaSummary : ""
  }`;
}


function withModel(name: string, label: string, model: string | null): string {
  return showsModelTag(label, model) ? `${name} [${model}]` : name;
}

/**
 * The standard window a label outside the table names by its span, such as
 * Antigravity's "Gemini Models: Five Hour Limit" → "Current session".
 */
function spanOf(label: string): "Current session" | "Weekly limit" | null {
  if (/\b(five[- ]hour|5[- ]?hours?|5h)\b/i.test(label)) return "Current session";
  if (/\bweekly\b/i.test(label)) return "Weekly limit";
  return null;
}

/** A grouped window's group in one word: its model tag's first word, else the label's part before ":". */
function groupOf(label: string, model: string | null): string | null {
  const source = model !== null && model !== "" ? model : label.includes(":") ? label.slice(0, label.indexOf(":")) : "";
  const word = source.trim().split(/\s+/)[0] ?? "";
  return word === "" ? null : word;
}

/** A window's name when it is, or its label spells out, the 5-hour or the weekly one; else null. */
function spanName(s: Strings, label: string, model: string | null): string | null {
  if (Object.hasOwn(s.shortWindow, label)) return withModel(s.shortWindow[label]!, label, model);
  const span = spanOf(label);
  if (span === null) return null;
  const group = groupOf(label, model);
  return group === null ? s.shortWindow[span]! : `${group} ${s.shortWindow[span]!}`;
}

/**
 * "Current session" → "5H", with the model tag, when any, in brackets; Antigravity's
 * "Gemini Models: Five Hour Limit" [Gemini] → "Gemini 5H"; any other label ("Fable") as it is.
 */
export function windowLabel(s: Strings, label: string, model: string | null = null): string {
  return spanName(s, label, model) ?? withModel(label, label, model);
}

/** The same for the tight rows of the header, the collapsed band and the floating widget: "Fable" → "F". */
export function shortWindowLabel(s: Strings, label: string, model: string | null = null): string {
  return spanName(s, label, model) ?? withModel((Array.from(label)[0] ?? "").toUpperCase(), label, model);
}

/** The phone header's name of a window, with no room for a group or a model tag: "Gemini 5H" → "5H", "Fable" → "F". */
export function phoneWindowLabel(s: Strings, label: string): string {
  const span = Object.hasOwn(s.shortWindow, label) ? label : spanOf(label);
  return span === null ? (Array.from(label)[0] ?? "").toUpperCase() : s.shortWindow[span]!;
}

/** True while limit indicators show the share left (the `percentMode` setting). */
export function showsLeft(s: Strings): boolean {
  return s.percentMode === "left";
}

/**
 * A limit window's percent as the indicators show it: the share left, or the
 * share used. Also mirrors a point on a bar or ring (a marker, the even-pace
 * tick) so it stays where the fill would be.
 */
export function limitPercent(s: Strings, usedPercent: number): number {
  return showsLeft(s) ? 100 - Math.max(0, Math.min(100, usedPercent)) : usedPercent;
}

/** The same in a title or label: "59% left" while showing the share left, else "41%". */
export function limitPercentText(s: Strings, usedPercent: number): string {
  const text = formatPercent(limitPercent(s, usedPercent));
  return showsLeft(s) ? s.percentLeft(text) : text;
}

/** A window in words, e.g. "5H: 92%, critical". */
export function windowText(s: Strings, w: { label: string; model: string | null; usedPercent: number }, pace: keyof Strings["paceStateName"] | null): string {
  return `${windowLabel(s, w.label, w.model)}: ${limitPercentText(s, w.usedPercent)}${pace === null ? "" : `, ${s.paceStateName[pace]}`}`;
}
