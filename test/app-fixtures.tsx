// Fixtures for the app tests: snapshots, thread states and a render helper
// with counting RPC handlers.

import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { ComponentType } from "react";
import {
  normalizeOverride,
  usageForecastContract,
  type CodexResetResult,
  type CompactLogEntry,
  type CompactResult,
  type HostLimits,
  type LimitsSnapshot,
  type LimitWindow,
  type ProviderLimits,
  type ThreadOverride,
  type ThreadState,
  type Tokens,
  type TokensInput,
  type TokenDays,
  type TokenDaysInput,
  type TokenMarks,
  type TokenProjects,
  type TokenProjectThreads,
  type TokenProjectThreadsInput,
  type TokenThreads,
} from "../src/shared/contract";
import type { CardStyle } from "../src/shared/setting-enums";
import { HOUR_MS } from "../src/shared/windows";

export const T = "thr_a";

export function win(label: string, usedPercent: number, over: Partial<LimitWindow> = {}): LimitWindow {
  return {
    label,
    usedPercent,
    resetsAt: Date.now() + 2 * HOUR_MS,
    model: null,
    cost: null,
    durationMs: 5 * HOUR_MS,
    forecast: {
      status: "running",
      current: { projectedPercent: usedPercent, runOutAt: null },
      learned: null,
      main: "current",
      early: false,
      warning: false,
    },
    pace: null,
    ...over,
  };
}

export function forecastOf(current: number, learned: number | null = null): LimitWindow["forecast"] {
  return {
    status: "running",
    current: { projectedPercent: current, runOutAt: null },
    learned: learned === null ? null : { projectedPercent: learned, runOutAt: null, basedOnWindows: 3 },
    main: "current",
    early: false,
    warning: current > 100,
  };
}

export function provider(providerId: string, windows: LimitWindow[], over: Partial<ProviderLimits> = {}): ProviderLimits {
  return {
    providerId,
    status: "ok",
    message: null,
    planLabel: null,
    planMultiplier: null,
    checkedAt: Date.now(),
    measuredAt: Date.now(),
    observedAt: Date.now(),
    windows,
    ...over,
  };
}

export function snapshot(providers: ProviderLimits[], over: Partial<LimitsSnapshot> = {}): LimitsSnapshot {
  return { polledAt: Date.now(), pollError: null, hosts: [host(null, providers)], recentCompactions: [], ...over };
}

/** One host's record; `hostId` null is the record of an install whose hosts are not known yet. */
export function host(hostId: string | null, providers: ProviderLimits[], over: Partial<HostLimits> = {}): HostLimits {
  return {
    hostId,
    name: hostId,
    connected: true,
    primary: hostId === null,
    polledAt: Date.now(),
    pollError: null,
    providers,
    ...over,
  };
}

export function entry(i: number, over: Partial<CompactLogEntry> = {}): CompactLogEntry {
  return {
    threadId: `thr_${i}`,
    providerId: "codex",
    at: Date.now() - i * 60_000,
    trigger: "auto",
    beforePercent: 85,
    afterPercent: 30,
    result: "compacted",
    message: null,
    ...over,
  };
}

export function threadState(over: Partial<ThreadState> = {}): ThreadState {
  return {
    threadId: T,
    providerId: "claude-code",
    hostId: null,
    active: false,
    context: {
      usedTokens: 90_000,
      windowTokens: 150_000,
      limitTokens: 150_000,
      // A Claude Code limit set above the point where it compacts on its own.
      limitSource: "provider",
      percent: 60,
      estimated: false,
      autoCompactAtTokens: 117_000,
      categories: [{ id: "messages", label: "Messages", tokens: 90_000, kind: "used" }],
    },
    override: { autoCompact: "inherit" },
    autoCompact: { enabled: false, thresholdPercent: 80, effectiveThresholdPercent: 76, effectiveThresholdTokens: 114_000, source: "settings" },
    compactSupported: true,
    summaryClear: false,
    cooldownUntil: null,
    ...over,
  };
}

export interface Backend {
  snapshot: LimitsSnapshot;
  /** The `refresh` answer; the snapshot at once by default. */
  refresh?: () => Promise<LimitsSnapshot>;
  thread: ThreadState;
  compact: () => Promise<CompactResult>;
  hideProvider: (input: { providerId: string }) => Promise<{ hiddenProviders: string[] }>;
  /** The `tokens` answer; nothing counted by default. */
  tokens: (input: TokensInput) => Promise<Tokens>;
  /** The `tokenDays` answer; nothing counted by default. */
  tokenDays: (input: TokenDaysInput) => Promise<TokenDays>;
  /** The `tokenThreads` answer; no threads by default. */
  tokenThreads: (input: { from: number | null; limit: number }) => Promise<TokenThreads>;
  /** The `tokenProjects` answer; no projects by default. */
  tokenProjects: (input: { from: number | null }) => Promise<TokenProjects>;
  /** The `tokenProjectThreads` answer; no threads by default. */
  tokenProjectThreads: (input: TokenProjectThreadsInput) => Promise<TokenProjectThreads>;
  /** The `tokenMarks` answer; nothing counted by default. */
  tokenMarks: (input: { marks: number[] }) => Promise<TokenMarks>;
  /** The `codexReset` answer; a reset with one credit left by default. */
  codexReset: (input: { hostId: string }) => Promise<CodexResetResult>;
  /** The `setCardStyle` answer; echoes the input by default. */
  setCardStyle: (input: { cardStyle: CardStyle }) => Promise<{ cardStyle: CardStyle }>;
  calls: { method: string; input: unknown }[];
  overrides: ThreadOverride[];
}

export function backend(over: Partial<Pick<Backend, "snapshot" | "refresh" | "thread" | "compact" | "hideProvider" | "tokens" | "tokenDays" | "tokenThreads" | "tokenProjects" | "tokenProjectThreads" | "tokenMarks" | "codexReset" | "setCardStyle">> = {}): Backend {
  return {
    snapshot: over.snapshot ?? snapshot([provider("claude-code", [win("Current session", 40)])]),
    refresh: over.refresh,
    thread: over.thread ?? threadState(),
    compact: over.compact ?? (async () => ({ ok: true, message: null, entry: null })),
    hideProvider: over.hideProvider ?? (async (input) => ({ hiddenProviders: [input.providerId] })),
    tokens: over.tokens ?? (async () => ({ thread: null, providers: [], backfillDone: true })),
    tokenDays: over.tokenDays ?? (async () => ({ providers: [], outSince: 0, since: null, backfillDone: true })),
    tokenThreads: over.tokenThreads ?? (async () => ({ threads: [], daysSince: 0 })),
    tokenProjects: over.tokenProjects ?? (async () => ({ projects: [], daysSince: 0 })),
    tokenProjectThreads: over.tokenProjectThreads ?? (async () => ({ threads: [], count: 0, all: 0 })),
    tokenMarks: over.tokenMarks ?? (async () => ({ providers: [], since: null, backfillDone: true })),
    codexReset: over.codexReset ?? (async () => ({ status: "ok", outcome: "reset", available: 1 })),
    setCardStyle: over.setCardStyle ?? (async (input) => input),
    calls: [],
    overrides: [],
  };
}

export function render<P extends object>(
  component: ComponentType<P>,
  props: P,
  b: Backend,
  options: {
    /** The thread open in the app, `T` by default; null for a page without one. */
    threadId?: string | null;
    /** The composer's layout, `expanded` by default. */
    layout?: "compact" | "expanded";
    /** The composer is sending a message. */
    isSubmitting?: boolean;
    /** The status of thread `T` in bb's own thread list; not listed by default. */
    status?: string;
    settings?: Record<string, string | number | boolean>;
    providers?: NonNullable<Parameters<typeof renderSlot>[2]>["providers"];
  } = {},
) {
  const log =
    <R,>(method: string, fn: (input: never) => R | Promise<R>) =>
    async (input: unknown) => {
      b.calls.push({ method, input });
      return fn(input as never);
    };
  return renderSlot({ component }, props, {
    experimental_rpcContract: usageForecastContract,
    pluginId: "usage-forecast",
    composer: {
      scope: { kind: "thread", threadId: T },
      isSubmitting: options.isSubmitting ?? false,
      ...(options.layout === undefined ? {} : { layout: options.layout }),
    },
    threadContextKind: "card",
    ...(options.status === undefined ? {} : { sidebarThreads: { threads: [{ id: T, status: options.status } as unknown as PluginSidebarThread] } }),
    context: { threadId: options.threadId === undefined ? T : options.threadId },
    ...(options.providers === undefined ? {} : { providers: options.providers }),
    // The tests below were written for the share used; the share left (the default) has its own tests.
    settings: { percentMode: "used", ...(options.settings ?? { autoCompact: "off", autoCompactThresholdPercent: 80 }) },
    rpc: {
      snapshot: log("snapshot", () => b.snapshot),
      refresh: log("refresh", () => b.refresh?.() ?? b.snapshot),
      thread: log("thread", () => b.thread),
      compact: log("compact", () => b.compact()),
      hideProvider: log("hideProvider", (input: { providerId: string }) => b.hideProvider(input)),
      tokens: log("tokens", (input: TokensInput) => b.tokens(input)),
      tokenDays: log("tokenDays", (input: TokenDaysInput) => b.tokenDays(input)),
      tokenThreads: log("tokenThreads", (input: { from: number | null; limit: number }) => b.tokenThreads(input)),
      tokenProjects: log("tokenProjects", (input: { from: number | null }) => b.tokenProjects(input)),
      tokenProjectThreads: log("tokenProjectThreads", (input: TokenProjectThreadsInput) => b.tokenProjectThreads(input)),
      tokenMarks: log("tokenMarks", (input: { marks: number[] }) => b.tokenMarks(input)),
      codexReset: log("codexReset", (input: { hostId: string }) => b.codexReset(input)),
      setCardStyle: log("setCardStyle", (input: { cardStyle: CardStyle }) => b.setCardStyle(input)),
      setClientLanguage: log("setClientLanguage", () => null),
      setThreadOverride: log("setThreadOverride", (input: { threadId: string; override: ThreadOverride }) => {
        b.overrides.push(input.override);
        const override = normalizeOverride(input.override);
        b.thread = { ...b.thread, override };
        return { override };
      }),
    },
  });
}

/** bb's provider directory with a name of its own for a third-party provider. */
export const GROK = { status: "ready", providers: [{ id: "acp-grok", displayName: "Grok Build" }] } as unknown as NonNullable<Parameters<typeof renderSlot>[2]>["providers"];

export const callsTo = (b: Backend, method: string) => b.calls.filter((c) => c.method === method);
