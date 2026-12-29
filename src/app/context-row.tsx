// The thread's context: the segmented bar with its breakdown, the compact
// button and the per-thread auto-compact override. The expanded band has one row
// for it (ContextSummary) that opens the rest of the panel; the thread context
// card (Mac) shows the whole panel and adds the full override.

import { useEffect, useState } from "react";
import {
  CONTEXT_LIMIT_MAX_TOKENS,
  CONTEXT_LIMIT_MIN_TOKENS,
  THRESHOLD_MAX_PERCENT,
  THRESHOLD_MIN_PERCENT,
  normalizeOverride,
  type ThreadOverride,
  type ThreadState,
} from "../shared/contract";
import { formatPercent } from "../shared/thresholds";
import { autoCompactNext } from "./auto-compact-next";
import { contextPercent, contextTitle, formatSpan, formatTokens, shortTokens, usedOfLimit } from "./format";
import { useCompact, useDeadlineNow, useCardBusy, useProviderName, useSetOverride, useContextState, type CompactState, useStrings } from "./hooks";
import type { Strings } from "./i18n";
import { contextView } from "./model";
import { Ink, SegmentBar, SMALL_BUTTON, Swatch, Toned } from "./ui";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";

/**
 * Hidden until the thread state is known, and when the provider cannot
 * compact and the summary fallback is off.
 */
export function CompactButton({ state, compact, className = "" }: { state: ThreadState | undefined; compact: CompactState; className?: string }) {
  const s = useStrings();
  if (state === undefined || !(state.compactSupported || state.summaryClear)) return null;
  const title = state.active ? s.compactBusyTitle : state.summaryClear ? s.summaryClearTitle : s.compactTitle;
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} title={title}>
      <Button
        size="sm"
        variant="outline"
        className={SMALL_BUTTON}
        disabled={state.active || compact.pending}
        onClick={compact.compact}
      >
        {compact.pending ? s.compacting : s.compact}
      </Button>
      {compact.error === null ? null : (
        <Toned tone="red" className="text-xs">
          {compact.error}
        </Toned>
      )}
    </span>
  );
}

export function parseThreshold(text: string): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= THRESHOLD_MIN_PERCENT && n <= THRESHOLD_MAX_PERCENT ? n : null;
}

/**
 * A per-thread limit typed in thousands of tokens: "" means the settings'
 * limit (undefined), a number in range means that many thousand tokens, and
 * anything else is invalid (null).
 */
export function parseLimit(text: string): number | undefined | null {
  const t = text.trim();
  if (t === "") return undefined;
  if (!/^\d{1,4}$/.test(t)) return null;
  const tokens = Number(t) * 1000;
  return tokens >= CONTEXT_LIMIT_MIN_TOKENS && tokens <= CONTEXT_LIMIT_MAX_TOKENS ? tokens : null;
}

/** The thread's working limit in thousands of tokens; blank returns to the settings. */
function LimitControl({ state }: { state: ThreadState }) {
  const s = useStrings();
  const { set, pending, error } = useSetOverride(state.threadId);
  const current = state.override.limitTokens === undefined ? "" : String(Math.round(state.override.limitTokens / 1000));
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const parsed = parseLimit(draft);
  const commit = () => {
    if (parsed === null) return setDraft(current);
    if (draft.trim() === current) return;
    const { limitTokens: _dropped, ...rest } = state.override;
    set(normalizeOverride(parsed === undefined ? rest : { ...rest, limitTokens: parsed }));
  };
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="text-muted-foreground">{s.limitLabel}</span>
      <Input
        aria-label={s.limitLabel}
        title={s.limitRange(CONTEXT_LIMIT_MIN_TOKENS / 1000, CONTEXT_LIMIT_MAX_TOKENS / 1000)}
        placeholder={s.mode.inherit}
        inputMode="numeric"
        className="h-6 w-36 px-1 text-xs tabular-nums max-md:pointer-coarse:w-48"
        value={draft}
        disabled={pending}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
      {parsed === null ? (
        <Toned tone="amber">{s.limitRange(CONTEXT_LIMIT_MIN_TOKENS / 1000, CONTEXT_LIMIT_MAX_TOKENS / 1000)}</Toned>
      ) : null}
      {error === null ? null : <Toned tone="red">{error}</Toned>}
    </span>
  );
}

const MODES: readonly ThreadOverride["autoCompact"][] = ["inherit", "off", "on"];

function OverrideControl({ state }: { state: ThreadState }) {
  const s = useStrings();
  const { set, pending, error } = useSetOverride(state.threadId);
  const current = state.override.thresholdPercent ?? state.autoCompact.thresholdPercent;
  const [draft, setDraft] = useState(String(current));
  useEffect(() => setDraft(String(current)), [current]);
  const parsed = parseThreshold(draft);
  const mode = state.override.autoCompact;
  // The thread's own limit survives a mode change.
  const keep = state.override.limitTokens === undefined ? {} : { limitTokens: state.override.limitTokens };

  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2">
        <span>{s.threadAutoCompact}</span>
        <select
          aria-label={s.threadAutoCompact}
          className="rounded border border-input bg-transparent px-1 py-0.5"
          value={mode}
          disabled={pending}
          onChange={(e) => set({ ...keep, autoCompact: e.target.value as ThreadOverride["autoCompact"] })}
        >
          {MODES.map((m) => (
            <option key={m} value={m}>
              {s.mode[m]}
            </option>
          ))}
        </select>
      </label>
      {mode === "on" ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (parsed !== null) set({ ...keep, autoCompact: "on", thresholdPercent: parsed });
          }}
        >
          <span>{s.thresholdShort}</span>
          <Input
            aria-label={s.thresholdLabel}
            inputMode="numeric"
            className="h-6 w-16 px-1 text-xs"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" className={SMALL_BUTTON} disabled={parsed === null || pending}>
            {s.apply}
          </Button>
        </form>
      ) : null}
      {mode === "on" && parsed === null ? (
        <Toned tone="amber">{s.thresholdRange(THRESHOLD_MIN_PERCENT, THRESHOLD_MAX_PERCENT)}</Toned>
      ) : null}
      {error === null ? null : <Toned tone="red">{error}</Toned>}
    </div>
  );
}

function autoCompactLine(s: Strings, state: ThreadState, now: number): string {
  const a = state.autoCompact;
  const forThread = a.source === "thread";
  if (!a.enabled) return s.autoOff(forThread);
  const actsAt = a.effectiveThresholdPercent === a.thresholdPercent ? null : formatPercent(a.effectiveThresholdPercent);
  const atTokens = a.effectiveThresholdTokens === null ? null : shortTokens(a.effectiveThresholdTokens);
  const paused = state.cooldownUntil !== null && state.cooldownUntil > now ? formatSpan(s, state.cooldownUntil - now) : null;
  return s.autoOn(formatPercent(a.thresholdPercent), actsAt, atTokens, forThread, paused);
}

/** The tokens left to the threshold auto-compact acts at, or how far past it the context is; null when it cannot act or nothing is measured. */
function autoCompactHeadroom(s: Strings, state: ThreadState, enabled: boolean): { text: string; reached: boolean } | null {
  const { context, autoCompact } = state;
  const threshold = autoCompact.effectiveThresholdTokens;
  if (!enabled || !(state.compactSupported || state.summaryClear) || context === null || threshold === null) return null;

  const remaining = Math.round(threshold - context.usedTokens);
  // The server compares the unrounded percentage; the RPC's token threshold is rounded.
  const reached = context.percent >= autoCompact.effectiveThresholdPercent;
  const t = s.autoCompactHeadroom;
  if (remaining === 0) return { text: context.estimated ? t.estimatedAt : reached ? t.reached : t.lessThanOne, reached };
  const tokens = Math.abs(remaining);
  const words = context.estimated && tokens >= 10_000
    ? t.estimatedThousands(formatTokens(tokens / 1000))
    : t.tokens(`${context.estimated ? "≈ " : ""}${formatTokens(tokens)}`, tokens);
  // On a phone the line may wrap, but not inside the amount.
  const amount = words.replace(/\s/g, "\u00a0");
  return { text: reached ? t.over(amount) : t.left(amount), reached };
}

/** The context on the expanded band's one line: the bar, the percent and the tokens of the limit. */
export function ContextSummary({ state }: { state: ThreadState }) {
  const s = useStrings();
  const ctx = state.context;
  const view = ctx === null ? null : contextView(ctx);
  return (
    <span className="flex items-center gap-2" title={ctx === null ? undefined : contextTitle(s, ctx)} data-testid="context-summary">
      <span className="shrink-0 font-semibold">{s.context}</span>
      {ctx === null || view === null ? (
        <span className="text-muted-foreground">{s.notMeasured}</span>
      ) : (
        <>
          <SegmentBar view={view} className="min-w-0 flex-1" />
          <Ink tone={view.tone} className="shrink-0 font-medium tabular-nums">
            {contextPercent(view.percent, view.estimated)}
          </Ink>
          <span className="shrink-0 text-muted-foreground tabular-nums">{usedOfLimit(ctx.usedTokens, ctx.limitTokens)}</span>
        </>
      )}
    </span>
  );
}

/**
 * The context bar, fill, free space and breakdown, the limit, then the compact
 * notes and the cache estimate. `band`: opened under ContextSummary, without
 * what that row and the band's auto-compact switch already show; a planned
 * compact moves here from the band's header, to stand beside the cache.
 */
export function ContextPanel({ state, band = false }: { state: ThreadState; band?: boolean }) {
  const s = useStrings();
  const now = useDeadlineNow(state.autoCompact.plannedAt, state.cacheExpiresAt);
  const cacheLeft = (state.cacheExpiresAt ?? 0) - now;
  const nameOf = useProviderName();
  const ctx = state.context;
  const view = ctx === null ? null : contextView(ctx);
  // An explicit switch-off is shown immediately, before the next RPC read.
  const enabled = state.autoCompact.enabled && state.override.autoCompact !== "off";
  const headroom = autoCompactHeadroom(s, state, enabled);
  const next = autoCompactNext(state, enabled, now);
  return (
    <div className="flex flex-col gap-1.5" data-testid="context-details">
      {ctx === null || view === null ? (
        band ? null : (
          <span className="text-muted-foreground">
            {s.context}: {s.notMeasured}
          </span>
        )
      ) : (
        <>
          {band ? null : (
            <>
              <SegmentBar view={view} />
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>
                  <span className="font-medium">{s.context}</span>{" "}
                  <Ink tone={view.tone} className="font-medium tabular-nums">
                    {s.contextUsed(contextPercent(view.percent, view.estimated))}
                  </Ink>
                </span>
                <span
                  className="text-muted-foreground tabular-nums"
                  title={`${ctx.estimated ? "~" : ""}${formatTokens(ctx.usedTokens)} / ${formatTokens(ctx.limitTokens)}`}
                >
                  {s.freeOf(shortTokens(view.freeTokens), shortTokens(view.limitTokens))}
                </span>
              </div>
            </>
          )}
          {headroom === null ? null : (
            <div className="font-semibold tabular-nums" data-testid="context-headroom">
              {headroom.reached ? <Toned tone="amber">{headroom.text}</Toned> : headroom.text}
            </div>
          )}
          <div className="text-muted-foreground" data-testid="context-limit">
            {s.limitLine(
              shortTokens(ctx.limitTokens),
              ctx.limitSource,
              state.providerId === null ? s.provider : nameOf(state.providerId),
              ctx.limitTokens < ctx.windowTokens ? shortTokens(ctx.windowTokens) : null,
            )}
          </div>
          {view.segments[0]?.key === "used" ? null : (
            <ul className="flex flex-col gap-0.5" aria-label={s.contextBreakdown}>
              {view.segments.map((seg) =>
                seg.key === "used" ? null : (
                  <li key={seg.key} className="flex items-center gap-1.5">
                    <Swatch segment={seg.key} />
                    <span className="flex-1">{s.categories[seg.key]}</span>
                    <span className="text-muted-foreground tabular-nums">{shortTokens(seg.tokens)}</span>
                  </li>
                ),
              )}
            </ul>
          )}
          {ctx.autoCompactAtTokens && ctx.limitSource !== "reported" ? (
            <div className="text-muted-foreground">
              {s.providerCompactsAt(shortTokens(ctx.autoCompactAtTokens), formatPercent((ctx.autoCompactAtTokens / ctx.windowTokens) * 100))}
            </div>
          ) : null}
        </>
      )}
      {state.compactSupported ? null : (
        <div className="text-muted-foreground">{state.summaryClear ? s.summaryClearNote : s.compactUnsupported}</div>
      )}
      {band && !state.autoCompact.enabled ? null : <div className="text-muted-foreground">{autoCompactLine(s, state, now)}</div>}
      {next?.kind === "planned" ? (
        <div className="text-muted-foreground first-letter:uppercase" data-compact-plan>{s.autoCompactNext.planned(formatSpan(s, next.at - now))}</div>
      ) : next?.kind === "afterTurn" && !band ? (
        <div className="text-muted-foreground first-letter:uppercase">{s.autoCompactNext.afterTurn}</div>
      ) : null}
      {state.active || cacheLeft <= 0 ? null : (
        <div className="border-l-2 border-sky-500/50 pl-1.5 tabular-nums" data-testid="cache-left">
          {s.cacheLeft(cacheLeft < 60_000 ? 0 : Math.round(cacheLeft / 60_000))}
        </div>
      )}
      <LimitControl state={state} />
    </div>
  );
}

/** The thread context card section (Mac). Renders nothing until the state loads. */
export function ContextCardSection({ threadId }: { threadId: string }) {
  const busy = useCardBusy(threadId);
  const thread = useContextState(threadId, busy);
  const compact = useCompact(threadId);
  if (thread.data === undefined) {
    return thread.error === null ? null : (
      <Toned tone="red" className="text-xs">
        {thread.error.message}
      </Toned>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-xs">
      <ContextPanel state={thread.data} />
      <div>
        <CompactButton state={thread.data} compact={compact} />
      </div>
      <OverrideControl state={thread.data} />
    </div>
  );
}
