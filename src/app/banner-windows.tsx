// Limit rows shared by the collapsed and expanded composer band.

import type { ProviderLimits, ThreadState } from "../shared/contract";
import { planText } from "../shared/plan";
import { formatPercent } from "../shared/thresholds";
import { contextPercent, formatClock, formatCost, limitPercent, formatResetAt, formatSpan, providerName, shortWindowLabel, statusText, usedOfLimit, windowLabel } from "./format";
import { useStrings } from "./hooks";
import { contextView, paceDetails, windowBudget, windowNote, windowView, type WindowView } from "./model";
import { ResetCreditsRow } from "./reset-credits";
import { Bar, Ink, SegmentBar, Toned } from "./ui";
import { cn } from "../../lib/utils";

/** Hidden in a band narrower than 36rem. */
const NARROW_HIDDEN = "hidden shrink-0 @xl:inline";
/** A collapsed-row item: its content plus an equal share of the free space, so the bars grow alike. */
const ITEM_CLASS = "flex min-w-0 flex-auto items-center gap-1.5 overflow-hidden";
/** A collapsed-row bar: fills its item, hidden in a band narrower than 24rem. */
const BAR_FIT = "hidden min-w-3 flex-1 @sm:flex";

/** A window's bar: the part left or used, the forecast tick and the even-pace tick, mirrored with it. */
export function WindowBar({ view, ticks = true, className }: { view: WindowView; ticks?: boolean; className?: string }) {
  const s = useStrings();
  const at = (p: number | null) => (p === null || !ticks ? null : limitPercent(s, p));
  return <Bar percent={limitPercent(s, view.window.usedPercent)} tone={view.tone} marker={at(view.marker)} even={at(view.even)} className={className} />;
}

/** A window's percent left or used, in its tone. */
export function WindowPercent({ view, className }: { view: WindowView; className?: string }) {
  const s = useStrings();
  return (
    <Ink tone={view.tone} className={className}>
      {formatPercent(limitPercent(s, view.window.usedPercent))}
    </Ink>
  );
}

/**
 * A window's reset on its own: in a row the time left ("4h 12m"), in a card
 * (`exact`) the local time ("Sat 19:59"); the tooltip has the other form.
 */
export function ResetTime({ resetsAt, now, exact = false, className = NARROW_HIDDEN }: { resetsAt: number; now: number; exact?: boolean; className?: string }) {
  const s = useStrings();
  const span = formatSpan(s, Math.max(0, resetsAt - now));
  // A reset that has passed has no time to name: both forms show the countdown's "<1m".
  const at = resetsAt > now ? formatResetAt(s, resetsAt, now) : span;
  return (
    <span className={cn(className, "text-muted-foreground tabular-nums")} title={exact ? span : at}>
      {exact ? at : span}
    </span>
  );
}

export function CollapsedRow({ provider, state, now }: { provider: ProviderLimits | null; state: ThreadState | undefined; now: number }) {
  const s = useStrings();
  const ctx = state?.context ? contextView(state.context) : null;
  return (
    // One line at any width. The free space goes to the items in equal shares and their bars
    // stretch to fill it; when space runs out the bars shrink, the reset times and the
    // context size drop out below 36rem and the bars below 24rem (a phone).
    <div className="flex min-w-0 flex-nowrap items-center gap-x-4 overflow-hidden" data-testid="collapsed-row">
      {provider?.windows.map((w) => {
        const v = windowView(w, now);
        return (
          <span
            key={`${w.label}:${w.model ?? ""}`}
            className={ITEM_CLASS}
            data-window={w.label}
            title={windowLabel(s, w.label, w.model)}
          >
            <span className="min-w-0 truncate font-semibold">{shortWindowLabel(s, w.label, w.model)}</span>
            {w.resetsAt === null ? null : <ResetTime resetsAt={w.resetsAt} now={now} />}
            <WindowBar view={v} className={BAR_FIT} />
            <WindowPercent view={v} className="shrink-0 font-medium tabular-nums" />
          </span>
        );
      })}
      {ctx === null ? null : (
        <span className={ITEM_CLASS} data-window="context" title={s.contextTitle(ctx.limitTokens, ctx.windowTokens)}>
          <span className="shrink-0 font-semibold">{s.contextShort}</span>
          <span className={`${NARROW_HIDDEN} text-muted-foreground tabular-nums`}>
            {usedOfLimit(ctx.usedTokens, ctx.limitTokens, ctx.estimated)}
          </span>
          <SegmentBar view={ctx} className={BAR_FIT} />
          <Ink tone={ctx.tone} className="shrink-0 font-medium tabular-nums">
            {contextPercent(ctx.percent, ctx.estimated)}
          </Ink>
        </span>
      )}
    </div>
  );
}

/** A note in the window's colour: one with a pace state that is not calm. Others stay muted. */
const paceToned = (v: WindowView) => v.pace !== null && v.tone !== "normal";

export function WindowList({ provider, now }: { provider: ProviderLimits; now: number }) {
  const s = useStrings();
  return (
    <ul className="flex flex-col gap-2">
      {provider.windows.map((w) => {
        const v = windowView(w, now);
        const budget = windowBudget(s, v, now);
        const note = windowNote(s, v, now);
        return (
          <li key={`${w.label}:${w.model ?? ""}`} className="flex flex-col gap-0.5" data-window={w.label} title={paceDetails(s, w)}>
            <span className="flex items-center gap-2">
              <span className="w-20 shrink-0 font-semibold">{windowLabel(s, w.label, w.model)}</span>
              <WindowBar view={v} className="flex-1" />
              <WindowPercent view={v} className="w-9 text-right font-medium tabular-nums" />
            </span>
            <span className={paceToned(v) ? "" : "text-muted-foreground"}>
              {paceToned(v) ? <Toned tone={v.tone}>{note}</Toned> : note}
              {w.cost ? <span className="text-muted-foreground"> · {formatCost(s, w.cost)}</span> : null}
            </span>
            {budget === null ? null : (
              <span className="text-muted-foreground" data-testid="window-budget">
                {budget}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ProviderHeader({ provider, now }: { provider: ProviderLimits; now: number }) {
  const s = useStrings();
  const reason = statusText(s, provider.status, provider.message);
  // Windows kept from an earlier answer while the latest poll failed.
  const keptFrom = provider.status === "ok" || provider.windows.length === 0 ? null : provider.measuredAt;
  const plan = planText(provider.planLabel, provider.planMultiplier);
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-semibold">{providerName(s, provider.providerId)}</span>
      {plan === null ? null : <span className="text-muted-foreground">{plan}</span>}
      {reason === null ? null : <Toned tone="amber">{reason}</Toned>}
      {keptFrom === null ? null : <span className="text-muted-foreground">{s.dataFrom(formatClock(s, keptFrom, now))}</span>}
    </span>
  );
}

/** Codex's reset credits on the thread's host, under Codex's windows; nothing for other providers. */
export function Credits({ provider, hostId, now }: { provider: ProviderLimits; hostId: string | null; now: number }) {
  return provider.providerId === "codex" ? <ResetCreditsRow credits={provider.resetCredits} hostId={hostId} now={now} /> : null;
}

export function ProviderBlock({ provider, hostId, now }: { provider: ProviderLimits; hostId: string | null; now: number }) {
  return (
    <section className="flex flex-col gap-1" data-provider={provider.providerId}>
      <ProviderHeader provider={provider} now={now} />
      {provider.windows.length === 0 ? null : <WindowList provider={provider} now={now} />}
      <Credits provider={provider} hostId={hostId} now={now} />
    </section>
  );
}
