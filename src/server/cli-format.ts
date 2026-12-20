// Text output for usage status and reset credits.

import type { CodexResetResult, CompactLogEntry, LimitsSnapshot, LimitWindow, PoolAccount, PoolLimits, ProviderLimits } from "../shared/contract";
import { lastingBudget, mainProjection, type LastingBudget } from "../shared/forecast";
import { forecastWarns, formatPercent } from "../shared/thresholds";
import { showsModelTag } from "../shared/windows";
import type { PaceState } from "../shared/pace";
import { accountBlocks, hostName } from "../shared/accounts";
import { planText } from "../shared/plan";
import { isHidden } from "../shared/hidden-providers";
import { STALE_AFTER_MS, type HeadroomEntry, type HeadroomReport } from "../shared/headroom";
import type { ResetCreditsSummary } from "../shared/codex-resets";

/** The CLI's name for a host that has neither a name nor an id. */
export const DEFAULT_HOST = "default host";

const STATUS_WORDS: Record<ProviderLimits["status"], string> = {
  ok: "ok",
  not_installed: "not installed",
  unauthenticated: "no usage access",
  expired: "session expired",
  error: "error",
};

export function formatTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatBudget(b: LastingBudget): string {
  return b.per === "rest" ? `${formatPercent(b.percent)} until reset` : `${formatPercent(b.percent)}/${b.per}`;
}

/** The main projection worded as the band words it; `runs out` only strictly above 100 %. */
function formatPace(w: LimitWindow, f: NonNullable<LimitWindow["forecast"]>, now: number): string | null {
  if (f.early) return "too early to judge";
  const main = mainProjection(f);
  if (main === null) return null;
  if (!forecastWarns(main.projectedPercent)) return `at this pace lasts to reset (${formatPercent(main.projectedPercent)} at reset)`;
  // A projection above 100 % always has a run-out time; this guards a malformed forecast.
  if (main.runOutAt === null || w.resetsAt === null) return null;
  const budget = lastingBudget({ usedPercent: w.usedPercent, resetsAt: w.resetsAt, durationMs: w.durationMs, now });
  // "8h", not "8h 0m": the shortfall reads as the band's.
  const before = formatDuration(w.resetsAt - main.runOutAt).replace(/ 0[hm]$/, "");
  return `at this pace runs out ${formatTime(main.runOutAt)} (${before} before reset)${
    budget === null ? "" : `, budget ${formatBudget(budget)}`
  }`;
}

const PACE_WORDS: Record<PaceState, string> = {
  calm: "calm",
  tight: "tight",
  short: "will not last",
  critical: "critical",
  hit: "used up",
};

function formatWindow(w: LimitWindow, now: number): string {
  const model = showsModelTag(w.label, w.model) ? ` [${w.model}]` : "";
  const state = w.pace != null ? ` [${PACE_WORDS[w.pace]}]` : "";
  const parts = [`${w.label}${model}: ${formatPercent(w.usedPercent)}${state}`];
  if (w.resetsAt !== null) parts.push(w.resetsAt > now ? `resets in ${formatDuration(w.resetsAt - now)}` : "reset passed");
  if (w.cost) parts.push(`$${(w.cost.usedUsdCents / 100).toFixed(2)} of $${(w.cost.limitUsdCents / 100).toFixed(2)}`);
  const f = w.forecast;
  if (f?.status === "hit") {
    parts.push("limit reached");
  } else if (f) {
    const at: string[] = [];
    const pace = formatPace(w, f, now);
    if (pace !== null) at.push(pace);
    // The usual pace is a reference, unless it is what `pace` already worded.
    if (f.learned && (f.early || mainProjection(f) !== f.learned)) {
      at.push(`usual pace ${formatPercent(f.learned.projectedPercent)} (${f.learned.basedOnWindows} windows)`);
    }
    if (at.length) parts.push(`${at.join("; ")}${f.warning ? " [over 100%]" : ""}`);
  } else if (w.durationMs === null) {
    parts.push("no forecast: unknown window length");
  }
  return `    ${parts.join(", ")}`;
}

function formatEntry(e: CompactLogEntry): string {
  const before = e.beforePercent === null ? "?" : formatPercent(e.beforePercent);
  const after = e.afterPercent === null ? "?" : formatPercent(e.afterPercent);
  const message = e.message ? `: ${e.message}` : "";
  return `  ${formatTime(e.at)}  ${e.threadId}  ${before} -> ${after}  ${e.result} (${e.trigger})${message}`;
}

function formatProvider(
  lines: string[],
  p: ProviderLimits,
  now: number,
  on: string,
  hidden: readonly string[],
  label: string = p.providerId,
): void {
  const name = planText(p.planLabel, p.planMultiplier);
  const plan = name === null ? "" : ` (${name})`;
  const status = p.status === "error" && p.message ? `error: ${p.message}` : STATUS_WORDS[p.status];
  const mark = isHidden(hidden, p.providerId) ? " [hidden]" : "";
  lines.push(`  ${label}${plan}${on}: ${status}${mark}`);
  if (p.windows.length && p.status !== "ok" && p.measuredAt !== null) {
    lines.push(`    last good data from ${formatTime(p.measuredAt)}`);
  }
  for (const w of p.windows) lines.push(formatWindow(w, now));
  if (p.resetCredits) lines.push(`    ${formatCredits(p.resetCredits)}`);
}

/** "reset credits: 2, the next expires 2026-12-12 10:00 UTC (Full reset (Weekly + 5 hr))". */
export function formatCredits(c: ResetCreditsSummary): string {
  if (c.available === 0) return "reset credits: none";
  const expiry = c.nextExpiresAt === null ? "" : `, the next expires ${formatTime(c.nextExpiresAt)}`;
  const title = c.title === null ? "" : ` (${c.title})`;
  return `reset credits: ${c.available}${expiry}${title}`;
}

/** The words for a redeem's answer. */
export function formatResetResult(r: CodexResetResult, host: string): string {
  switch (r.status) {
    case "not_installed":
      return `Codex is not installed on ${host}.`;
    case "unsupported":
      return `Codex on ${host} does not support reset credits; update Codex.`;
    case "error":
      return `Reset failed on ${host}: ${r.message}`;
    case "ok": {
      const left = r.available === null ? "" : ` Credits left: ${r.available}.`;
      if (r.outcome === "reset") return `Codex limits reset on ${host}.${left}`;
      if (r.outcome === "nothingToReset") return `Codex reports nothing to reset on ${host}.${left}`;
      if (r.outcome === "noCredit") return `No reset credit is available on ${host}.`;
      if (r.outcome === "alreadyRedeemed") return `The credit was already redeemed.${left}`;
      return `Codex answered "${r.outcome}".${left}`;
    }
  }
}

/** `hidden`: the parsed `hiddenProviders` setting; those providers get the mark `[hidden]`. */
/** A pool account's name: the provider id, numbered when the pool has several of that provider ("codex 2"). */
export function poolAccountLabel(a: Pick<PoolAccount, "providerId" | "number" | "count">): string {
  return a.count > 1 ? `${a.providerId} ${a.number}` : a.providerId;
}

/** The `status` block of bb's Account Pooler. */
function formatPool(pool: PoolLimits, now: number, hidden: readonly string[]): string[] {
  const lines: string[] = [];
  if (pool.polledAt === null) lines.push("Account pool: not polled yet.");
  else lines.push(`Account pool, polled ${formatTime(pool.polledAt)} (${formatDuration(now - pool.polledAt)} ago)`);
  if (pool.pollError) lines.push(`Last pool poll failed: ${pool.pollError}`);
  if (pool.polledAt !== null && pool.accounts.length === 0 && !pool.pollError) lines.push("  No accounts in the pool.");
  for (const a of pool.accounts) {
    formatProvider(lines, a, now, "", hidden, poolAccountLabel(a));
    if (a.picked === true) lines.push("    given to new chats by the pool");
    // Kept windows of a failed read, or the pool's own last readings, carry their time.
    if (a.windows.length > 0 && a.measuredAt !== null && (a.status !== "ok" || now - a.measuredAt > STALE_AFTER_MS)) {
      lines.push(`    data from ${formatTime(a.measuredAt)}`);
    }
  }
  return lines;
}

export function formatStatus(s: LimitsSnapshot, now: number, hidden: readonly string[] = []): string {
  const pool = s.pool ? formatPool(s.pool, now, hidden) : [];
  const lines: string[] = s.pool?.position === "first" ? [...pool] : [];
  if (s.polledAt === null) lines.push("Limits: not polled yet.");
  else lines.push(`Limits, polled ${formatTime(s.polledAt)} (${formatDuration(now - s.polledAt)} ago)`);
  if (s.pollError) lines.push(`Last poll failed: ${s.pollError}`);
  if (s.hosts.length <= 1) {
    for (const p of s.hosts[0]?.providers ?? []) formatProvider(lines, p, now, "", hidden);
  } else {
    for (const block of accountBlocks(s.hosts)) {
      formatProvider(lines, block.provider, now, ` on ${block.members.map((m) => hostName(m.host, DEFAULT_HOST)).join(", ")}`, hidden);
      for (const { host, provider } of block.members) {
        if (host.connected) continue;
        const at = provider.measuredAt ?? host.polledAt;
        lines.push(`    ${hostName(host, DEFAULT_HOST)}: not connected${at === null ? "" : `, data from ${formatTime(at)}`}`);
      }
    }
  }
  if (s.pool?.position === "after") lines.push(...pool);
  lines.push(s.recentCompactions.length ? "Recent compacts:" : "Recent compacts: none");
  for (const e of s.recentCompactions) lines.push(formatEntry(e));
  return lines.join("\n");
}

/** What the tightest window says, after the verdict. */
function formatWorst(e: HeadroomEntry, now: number): string {
  const w = e.worstWindow;
  if (w === null) {
    if (e.status === "ok") return "no current windows";
    return e.status === "error" && e.message ? `error: ${e.message}` : STATUS_WORDS[e.status];
  }
  const model = showsModelTag(w.label, w.model) ? ` [${w.model}]` : "";
  const head = `${w.label}${model} ${formatPercent(w.usedPercent)}`;
  const resets = w.resetsInMs === null ? [] : [`resets in ${formatDuration(w.resetsInMs)}`];
  if (e.verdict === "hit") {
    return `${head}, limit reached${e.availableAt === null ? "" : `, available again in ${formatDuration(e.availableAt - now)}`}`;
  }
  if (e.verdict === "short" || e.verdict === "critical") {
    const out = w.runsOutAt === null ? "will not last to the reset" : `runs out in ${formatDuration(w.runsOutAt - now)}`;
    return [head, out, ...resets].join(", ");
  }
  if (w.state === "early") return [head, "too early to judge", ...resets].join(", ");
  if (w.projectedPercent === null) return [head, ...resets].join(", ");
  const at = w.resetsInMs === null ? "at reset" : `at reset in ${formatDuration(w.resetsInMs)}`;
  return `${head}, on pace for ${formatPercent(w.projectedPercent)} ${at}`;
}

export function formatHeadroom(r: HeadroomReport, s: LimitsSnapshot, now: number): string {
  if (r.polledAt === null) return "Headroom: not polled yet.";
  const lines = [`Headroom, polled ${formatTime(r.polledAt)} (${formatDuration(now - r.polledAt)} ago)`];
  if (r.stale) lines.push(`Stale: data is ${formatDuration(r.ageMs ?? 0)} old; run with --refresh to poll now.`);
  const several = s.hosts.length > 1;
  r.entries.forEach((e, i) => {
    const pooled = e.pool !== null;
    const label = e.pool === null ? e.providerId : poolAccountLabel({ providerId: e.providerId, ...e.pool });
    const on = pooled ? " in the account pool" : several ? ` on ${e.hosts.map((h) => h.hostName ?? h.hostId ?? "default host").join(", ")}` : "";
    const name = planText(e.planLabel, e.planMultiplier);
    const plan = name === null ? "" : ` (${name})`;
    // The whole report's stale line already covers an old poll; this marks one old account, as on a host that is not connected.
    const old = e.stale && !r.stale && e.measuredAt !== null ? `; measured ${formatDuration(now - e.measuredAt)} ago` : "";
    lines.push(`  ${i + 1}. ${label}${on}${plan}: ${e.verdict} – ${formatWorst(e, now)}${old}`);
  });
  if (r.entries.length === 0) lines.push("  No providers to rank.");
  if (r.hidden.length > 0) lines.push(`hidden: ${r.hidden.join(", ")}`);
  return lines.join("\n");
}
