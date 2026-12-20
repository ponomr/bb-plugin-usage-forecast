// `bb usage-forecast …`. Calls the same service as the RPC.

import { cliCommand, defineCli, PluginCliError, type PluginCliRegistration } from "@get-bb/plugin-sdk";
import { CONTEXT_LIMIT_MAX_TOKENS, CONTEXT_LIMIT_MIN_TOKENS, overrideSchema, threadIdSchema, THRESHOLD_MAX_PERCENT, THRESHOLD_MIN_PERCENT, type HostLimits, type LimitsSnapshot, type ThreadState } from "../shared/contract";
import { formatPercent } from "../shared/thresholds";
import { isHidden } from "../shared/hidden-providers";
import { headroomReport, windowVerdict } from "../shared/headroom";
import { formatTokenCount, localPeriodStarts, type TokenPair } from "../shared/tokens";
import { providerCompactsAtPercent } from "./threads";
import type { Service } from "./rpc";
import { CODEX_PROVIDER_ID } from "./codex-resets";
import type { TokenCounter, TokenThreadRow, TokenView } from "./token-counter";
import { DEFAULT_HOST, formatHeadroom, formatDuration, formatStatus, formatResetResult, formatCredits } from "./cli-format";
import { hostName } from "../shared/accounts";

export { poolAccountLabel, formatTime, formatDuration, formatStatus, formatResetResult, formatCredits } from "./cli-format";

const n = (v: number) => v.toLocaleString("en-US");

/** The host `codex-reset` acts on: `--host`, else the only host with Codex. */
function codexResetHost(s: LimitsSnapshot, host: string | undefined): HostLimits {
  const withCodex = s.hosts.filter((h) => h.hostId !== null && h.providers.some((p) => p.providerId === CODEX_PROVIDER_ID && p.status === "ok"));
  if (host !== undefined) {
    const id = headroomHost(s, host);
    const found = s.hosts.find((h) => h.hostId === id);
    if (found === undefined || found.hostId === null) throw new PluginCliError(`Unknown host "${host}"`, { code: "not_found" });
    return found;
  }
  if (withCodex.length === 1) return withCodex[0]!;
  if (withCodex.length === 0) throw new PluginCliError("No connected host has Codex signed in", { code: "not_found" });
  throw new PluginCliError(`Codex runs on several hosts; give --host (${withCodex.map((h) => hostName(h, DEFAULT_HOST)).join(", ")})`, { code: "invalid" });
}

/**
 * The snapshot for `status --json`: every window with its verdict at `now`
 * and every provider with `hidden` from the setting, added at print time.
 */
function statusJson(s: LimitsSnapshot, now: number, hidden: readonly string[] = []) {
  return {
    ...s,
    hosts: s.hosts.map((h) => ({
      ...h,
      providers: h.providers.map((p) => ({
        ...p,
        hidden: isHidden(hidden, p.providerId),
        windows: p.windows.map((w) => ({ ...w, verdict: windowVerdict(w, now) })),
      })),
    })),
    pool: s.pool
      ? {
          ...s.pool,
          accounts: s.pool.accounts.map((a) => ({
            ...a,
            hidden: isHidden(hidden, a.providerId),
            windows: a.windows.map((w) => ({ ...w, verdict: windowVerdict(w, now) })),
          })),
        }
      : null,
  };
}

/**
 * What `--host` or `--thread` limits `headroom` to: the host id (undefined for
 * every host) and, for `--thread`, the thread's own provider, which stays in
 * the ranking when hidden, as in the band.
 */
async function headroomTarget(
  service: Service,
  s: LimitsSnapshot,
  host: string | undefined,
  thread: string | undefined,
  hidden: readonly string[],
): Promise<{ hostId: string | undefined; keep: string | null }> {
  if (thread === undefined) return { hostId: headroomHost(s, host), keep: null };
  const threadId = parseThreadId(thread);
  // One host answers for every thread; the thread is read only to keep its hidden provider.
  if (s.hosts.length <= 1) {
    if (hidden.length === 0) return { hostId: undefined, keep: null };
    return { hostId: undefined, keep: (await service.thread(threadId)).providerId ?? null };
  }
  const state = await service.thread(threadId);
  if (state.hostId === null) throw new PluginCliError(`Could not resolve the host of thread ${threadId}`, { code: "not_found" });
  if (!s.hosts.some((h) => h.hostId === state.hostId)) {
    throw new PluginCliError(`The host of thread ${threadId} has no limits yet`, { code: "not_found" });
  }
  return { hostId: state.hostId, keep: state.providerId ?? null };
}

/** The host id `--host` limits `headroom` to; undefined for every host. */
function headroomHost(s: LimitsSnapshot, host: string | undefined): string | undefined {
  if (host === undefined) return undefined;
  const lower = host.toLowerCase();
  const found = s.hosts.find((h) => h.hostId === host) ?? s.hosts.find((h) => h.name?.toLowerCase() === lower);
  if (found === undefined) {
    const known = s.hosts.map((h) => hostName(h, DEFAULT_HOST)).join(", ") || "none";
    throw new PluginCliError(`Unknown host "${host}"; known hosts: ${known}`, { code: "not_found" });
  }
  return found.hostId ?? undefined;
}

export function formatThread(t: ThreadState, now: number): string {
  const lines = [`Thread ${t.threadId}${t.providerId ? ` (${t.providerId})` : ""}: ${t.active ? "answering" : "idle"}`];
  const c = t.context;
  if (c) {
    const tokens = `${c.estimated ? "~" : ""}${n(c.usedTokens)} of ${n(c.limitTokens)} tokens`;
    lines.push(`Context: ${formatPercent(c.percent)} (${tokens}${c.estimated ? ", estimated" : ""})`);
    const providerName = t.providerId ?? "provider";
    const limitFrom = {
      thread: "from this thread",
      provider: `from the ${providerName} setting`,
      reported: `where ${providerName} compacts on its own`,
      settings: "from the global setting",
      window: "the model window",
    }[c.limitSource];
    lines.push(`Limit: ${n(c.limitTokens)} tokens (${limitFrom}), window ${n(c.windowTokens)}`);
    const providerAt = providerCompactsAtPercent(c);
    if (providerAt !== null && c.autoCompactAtTokens !== null) {
      lines.push(`Provider compacts on its own at ${n(c.autoCompactAtTokens)} tokens (${formatPercent(providerAt)} of the window)`);
    }
    for (const cat of c.categories.filter((x) => x.kind === "used" && x.tokens > 0)) {
      lines.push(`  ${cat.label}: ${n(cat.tokens)}`);
    }
  } else {
    lines.push("Context: no measurement yet");
  }
  const a = t.autoCompact;
  const source = a.source === "thread" ? "this thread" : "settings";
  const capped =
    a.effectiveThresholdPercent !== a.thresholdPercent ? `, acts at ${formatPercent(a.effectiveThresholdPercent)}` : "";
  const atTokens = a.effectiveThresholdTokens === null ? "" : ` = ${n(a.effectiveThresholdTokens)} tokens`;
  lines.push(
    a.enabled
      ? `Auto-compact: on at ${formatPercent(a.thresholdPercent)}${capped}${atTokens} (from ${source})`
      : `Auto-compact: off (from ${source})`,
  );
  const limitOverride = t.override.limitTokens === undefined ? "" : `, limit ${n(t.override.limitTokens)} tokens`;
  lines.push(`Override: ${t.override.autoCompact}${t.override.thresholdPercent ? ` ${t.override.thresholdPercent}%` : ""}${limitOverride}`);
  if (t.cooldownUntil !== null) lines.push(`Cooldown: ${formatDuration(t.cooldownUntil - now)} left`);
  if (a.plannedAt !== undefined) lines.push(`Planned compact: in ${formatDuration(Math.max(0, a.plannedAt - now))}, before the prompt cache expires`);
  if (!t.compactSupported) {
    lines.push(
      t.summaryClear
        ? "Compact: not supported by this provider; compact summarises and clears the context instead"
        : "Compact: not supported by this provider",
    );
  }
  return lines.join("\n");
}

function parseThreadId(value: string): string {
  const parsed = threadIdSchema.safeParse(value);
  if (!parsed.success) throw new PluginCliError("Thread id must be 1-128 characters", { code: "invalid" });
  return parsed.data;
}

// --- Tokens ------------------------------------------------------------------

/** Threads listed by `tokens`, most recently updated first. */
const TOKENS_RECENT_THREADS = 10;

/** What `tokens` reads: the counter, and the process's time zone. */
interface CliTokens {
  counter: Pick<TokenCounter, "view" | "recentThreads" | "backfillState">;
  /** IANA name of the time zone the day and month starts are in. */
  timeZone?: () => string;
  /** Local day and month starts of `now`; the process's local time by default. */
  periods?: (now: number) => { dayStart: number; monthStart: number };
}

interface TokensReport {
  timeZone: string;
  dayStart: number;
  monthStart: number;
  providers: TokenView["providers"];
  threads: TokenThreadRow[];
  backfill: { done: boolean; threadsRead: number; threadsFailed: number };
}

async function tokensReport(tokens: CliTokens, now: number): Promise<TokensReport> {
  const { dayStart, monthStart } = (tokens.periods ?? localPeriodStarts)(now);
  const [view, threads, backfill] = await Promise.all([
    tokens.counter.view(null, dayStart, monthStart),
    tokens.counter.recentThreads(TOKENS_RECENT_THREADS),
    tokens.counter.backfillState(),
  ]);
  return {
    timeZone: (tokens.timeZone ?? (() => Intl.DateTimeFormat().resolvedOptions().timeZone))(),
    dayStart,
    monthStart,
    providers: view.providers,
    threads,
    backfill: { done: backfill.done, threadsRead: backfill.threadsRead, threadsFailed: backfill.threadsFailed },
  };
}

const pairText = (p: TokenPair) => `${formatTokenCount(p.work, "en")} (${formatTokenCount(p.all, "en")})`;

function formatTokensReport(r: TokensReport): string {
  const collecting = r.backfill.done
    ? []
    : [`First collection of past threads is running: ${r.backfill.threadsRead} read, ${r.backfill.threadsFailed} failed.`];
  if (r.providers.length === 0 && r.threads.length === 0) return ["No token data yet.", ...collecting].join("\n");
  const lines = [`Tokens in BB threads without cache reads (with them in brackets); day and month in ${r.timeZone}.`];
  for (const p of r.providers) lines.push(`  ${p.providerId}: today ${pairText(p.today)}, month ${pairText(p.month)}`);
  if (r.threads.length > 0) {
    lines.push("Recent threads:");
    for (const t of r.threads) lines.push(`  ${t.threadId} ${t.providerId} ${formatTokenCount(t.work, "en")}`);
  }
  lines.push(...collecting);
  return lines.join("\n");
}

/**
 * `hidden` reads the parsed `hiddenProviders` setting: `status` marks those
 * providers and `headroom` leaves them out. Without `tokens` there is no
 * `tokens` command.
 */
export function createCli(
  service: Service,
  now: () => number = Date.now,
  hidden: () => Promise<readonly string[]> = async () => [],
  tokens: CliTokens | null = null,
): PluginCliRegistration {
  const json = { json: { type: "boolean", description: "Print JSON" } } as const;
  return defineCli({
    name: "usage-forecast",
    summary: "Ultimate Usage Widgets: provider limits with forecasts, thread context and auto-compact",
    description:
      "Limits come from bb (system.usageLimits) and are polled on the server. Auto-compact runs when a thread goes idle with its context at or above the threshold.",
    commands: {
      status: cliCommand({
        summary: "Show limits of every provider, forecasts and the last compacts",
        options: {
          ...json,
          refresh: { type: "boolean", description: "Poll the providers now instead of showing the stored data" },
        },
        async run({ options }) {
          const snapshot = options.refresh ? await service.refresh() : await service.snapshot();
          const at = now();
          const ids = await hidden();
          return {
            exitCode: 0,
            stdout: options.json ? JSON.stringify(statusJson(snapshot, at, ids), null, 2) : formatStatus(snapshot, at, ids),
          };
        },
      }),
      headroom: cliCommand({
        summary: "Rank providers from the most headroom to the tightest",
        description:
          "One entry per provider account with a verdict (headroom, tight, short, critical, hit, unknown) from its tightest window. Data polled more than 30 minutes ago is marked stale.",
        options: {
          ...json,
          refresh: { type: "boolean", description: "Poll the providers now instead of using the stored data" },
          host: { type: "string", description: "Only accounts on this host (id or name)" },
          thread: { type: "string", description: "Only accounts on this thread's host" },
        },
        async run({ options }) {
          if (options.host !== undefined && options.thread !== undefined) {
            throw new PluginCliError("Give either --host or --thread, not both", { code: "invalid" });
          }
          const snapshot = options.refresh ? await service.refresh() : await service.snapshot();
          const at = now();
          const ids = await hidden();
          const { hostId, keep } = await headroomTarget(service, snapshot, options.host, options.thread, ids);
          const report = headroomReport(snapshot, at, { hostId, hidden: ids, keep });
          return { exitCode: 0, stdout: options.json ? JSON.stringify(report, null, 2) : formatHeadroom(report, snapshot, at) };
        },
      }),
      thread: cliCommand({
        summary: "Show a thread's context fill and its auto-compact settings",
        positionals: [{ name: "threadId", description: "thread id", required: true }],
        options: json,
        async run({ positionals, options }) {
          const state = await service.thread(parseThreadId(positionals.threadId));
          return { exitCode: 0, stdout: options.json ? JSON.stringify(state, null, 2) : formatThread(state, now()) };
        },
      }),
      compact: cliCommand({
        summary: "Compact a thread now",
        positionals: [{ name: "threadId", description: "thread id", required: true }],
        async run({ positionals }) {
          const threadId = parseThreadId(positionals.threadId);
          const result = await service.compact(threadId);
          if (!result.ok) throw new PluginCliError(result.message ?? "Compact failed", { code: "failed" });
          // Summary and clear runs in the background and returns no entry, only its message.
          if (result.entry === null && result.message !== null) return { exitCode: 0, stdout: `${threadId}: ${result.message}.` };
          const before = result.entry?.beforePercent;
          return {
            exitCode: 0,
            stdout: `Compact of ${threadId} started${before == null ? "" : ` at ${formatPercent(before)}`}.`,
          };
        },
      }),
      ...(tokens === null
        ? {}
        : {
            tokens: cliCommand({
              summary: "Show tokens spent in BB threads today, this month and per thread",
              description:
                "Counted from bb's token-usage events of each thread, without cache reads; the full sums are in brackets and in --json. Covers BB threads only. Today and this month are in the server's time zone.",
              options: json,
              async run({ options }) {
                const report = await tokensReport(tokens, now());
                return { exitCode: 0, stdout: options.json ? JSON.stringify(report, null, 2) : formatTokensReport(report) };
              },
            }),
          }),
      "codex-reset": cliCommand({
        summary: "Show Codex reset credits, or redeem one with --yes",
        description:
          "Codex grants credits that reset its weekly and 5-hour windows at once. Without --yes this shows the host's credits; with --yes it redeems one. A redeemed credit cannot be returned.",
        options: {
          ...json,
          host: { type: "string", description: "The host whose Codex to reset (id or name); needed with several" },
          yes: { type: "boolean", description: "Redeem one credit now" },
        },
        async run({ options }) {
          const snapshot = await service.snapshot();
          const host = codexResetHost(snapshot, options.host);
          const name = hostName(host, DEFAULT_HOST);
          const credits = host.providers.find((p) => p.providerId === CODEX_PROVIDER_ID)?.resetCredits ?? null;
          if (!options.yes) {
            if (options.json) return { exitCode: 0, stdout: JSON.stringify({ hostId: host.hostId, resetCredits: credits }, null, 2) };
            const line = credits === null ? "reset credits: not read yet" : formatCredits(credits);
            const hint = credits !== null && credits.available > 0 ? "\nRun with --yes to redeem one; it cannot be undone." : "";
            return { exitCode: 0, stdout: `Codex on ${name}: ${line}${hint}` };
          }
          if (credits !== null && credits.available === 0) throw new PluginCliError(`No Codex reset credits on ${name}`, { code: "not_found" });
          const result = await service.codexReset(host.hostId!);
          if (options.json) return { exitCode: result.status === "ok" ? 0 : 1, stdout: JSON.stringify(result, null, 2) };
          if (result.status !== "ok") throw new PluginCliError(formatResetResult(result, name), { code: "failed" });
          return { exitCode: 0, stdout: formatResetResult(result, name) };
        },
      }),
      override: cliCommand({
        summary: "Set auto-compact and the context limit for one thread",
        description:
          "Mode inherit, off or on sets auto-compact for the thread. --limit sets the thread's working context limit in tokens, ahead of the provider and global limits (0 returns to them); without --limit the stored limit is kept.",
        positionals: [
          { name: "threadId", description: "thread id", required: true },
          { name: "mode", description: "inherit, off or on", required: true },
        ],
        options: {
          threshold: {
            type: "integer",
            min: THRESHOLD_MIN_PERCENT,
            max: THRESHOLD_MAX_PERCENT,
            description: `Threshold in percent for "on" (${THRESHOLD_MIN_PERCENT}-${THRESHOLD_MAX_PERCENT})`,
          },
          limit: {
            type: "integer",
            min: 0,
            max: CONTEXT_LIMIT_MAX_TOKENS,
            description: `Working context limit in tokens for this thread (${CONTEXT_LIMIT_MIN_TOKENS}-${CONTEXT_LIMIT_MAX_TOKENS}); 0 returns to the provider and global limits`,
          },
        },
        async run({ positionals, options }) {
          const threadId = parseThreadId(positionals.threadId);
          if (options.limit !== undefined && options.limit !== 0 && options.limit < CONTEXT_LIMIT_MIN_TOKENS) {
            throw new PluginCliError(`--limit must be 0 or ${CONTEXT_LIMIT_MIN_TOKENS}-${CONTEXT_LIMIT_MAX_TOKENS}`, { code: "invalid" });
          }
          // Without --limit the thread keeps its stored limit.
          const stored = options.limit === undefined ? (await service.thread(threadId)).override.limitTokens : undefined;
          const limitTokens = options.limit === undefined ? stored : options.limit === 0 ? undefined : options.limit;
          const parsed = overrideSchema.safeParse({ autoCompact: positionals.mode, thresholdPercent: options.threshold, limitTokens });
          if (!parsed.success) throw new PluginCliError("Mode must be inherit, off or on", { code: "invalid" });
          if (parsed.data.autoCompact !== "on" && options.threshold !== undefined) {
            throw new PluginCliError("--threshold applies only to on", { code: "invalid" });
          }
          const { override } = await service.setThreadOverride(threadId, parsed.data);
          const detail = override.thresholdPercent ? ` at ${override.thresholdPercent}%` : "";
          const limit = override.limitTokens === undefined ? "" : ` Context limit: ${n(override.limitTokens)} tokens.`;
          return { exitCode: 0, stdout: `Auto-compact for ${threadId}: ${override.autoCompact}${detail}.${limit}` };
        },
      }),
    },
  });
}
