// Limit rows of the collapsed and expanded composer band; the limits card shares the window row.

import type { LimitWindow, ProviderLimits, ProviderStatus, ThreadState } from "../shared/contract";
import { planText } from "../shared/plan";
import { formatPercent } from "../shared/thresholds";
import { contextTitle, formatClock, formatCost, limitPercent, formatResetAt, formatRunOut, formatSpan, shortWindowLabel, statusText, windowLabel } from "./format";
import { useProviderName, useStrings } from "./hooks";
import { contextView, paceDetails, windowBudget, windowNote, windowView, type WindowView } from "./model";
import { ResetCreditsRow } from "./reset-credits";
import { Bar, Ink, SegmentBar, Toned } from "./ui";
import { cn } from "../../lib/utils";

/** Hidden in a band narrower than 36rem. */
const NARROW_HIDDEN = "hidden shrink-0 @xl:inline";
/** A collapsed-row item: its content plus an equal share of the free space, so the bars grow alike. */
const ITEM_CLASS = "flex min-w-0 flex-auto items-center gap-1 overflow-hidden @sm:gap-1.5";
/** A collapsed-row bar: fills its item, hidden in a band narrower than 24rem. */
const BAR_FIT = "hidden min-w-3 flex-1 @sm:flex";
/**
 * The context's «used» on a phone: shown where it fits beside three windows, else the
 * windows' labels would be cut. The calm row shares its line with the toggle, 3rem.
 */
const USED_FIT = {
  calm: { word: "hidden @min-[20.5rem]:inline", bare: "@min-[20.5rem]:hidden" },
  full: { word: "hidden @min-[17.5rem]:inline", bare: "@min-[17.5rem]:hidden" },
};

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

/** `calm`: the row is the whole band, with the toggle on its line. */
export function CollapsedRow({ provider, state, now, calm = false }: { provider: ProviderLimits | null; state: ThreadState | undefined; now: number; calm?: boolean }) {
  const s = useStrings();
  const ctx = state?.context ? contextView(state.context) : null;
  const used = USED_FIT[calm ? "calm" : "full"];
  return (
    // One line at any width. The free space goes to the items in equal shares and their bars
    // stretch to fill it; when space runs out the bars shrink, the reset times drop out
    // and the context's label gets short below 36rem, and the bars drop out below 24rem (a phone).
    <div className="flex min-w-0 flex-nowrap items-center gap-x-2 overflow-hidden @sm:gap-x-4" data-testid="collapsed-row">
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
        <span className={ITEM_CLASS} data-window="context" title={contextTitle(s, ctx)}>
          <span className={`${NARROW_HIDDEN} font-semibold`}>{s.context}</span>
          <span className="shrink-0 font-semibold @xl:hidden">{s.contextShort}</span>
          <SegmentBar view={ctx} className={BAR_FIT} />
          {/* In words: the limits beside it may show the share left. The tokens are in the tooltip and the expanded band. */}
          <Ink tone={ctx.tone} className="shrink-0 font-medium tabular-nums">
            <span className={used.word}>{s.contextUsed(formatPercent(ctx.percent))}</span>
            <span className={used.bare}>{formatPercent(ctx.percent)}</span>
          </Ink>
        </span>
      )}
    </div>
  );
}

/**
 * One window on one line: its short label, bar, percent and time to the reset;
 * the pace note is the tooltip. A window that runs out before its reset says
 * when under the line, unless the band's headline has said it (`said`). The
 * limits card and the expanded band share it; `band` adds the bar's ticks, a
 * bold label and the window's cost.
 */
export function WindowRow({ window: w, now, band = false, said = false }: { window: LimitWindow; now: number; band?: boolean; said?: boolean }) {
  const s = useStrings();
  const v = windowView(w, now);
  const title = [windowNote(s, v, now), windowBudget(s, v, now), paceDetails(s, w)].filter((line) => line != null).join("\n");
  // A label with no short form ("Fable") stays whole: its first letter says nothing here.
  const label = Object.hasOwn(s.shortWindow, w.label) ? shortWindowLabel(s, w.label, w.model) : windowLabel(s, w.label, w.model);
  // A window nobody has used since its last reset has no reset yet: a dash, not 100% left or 0% used.
  const notStarted = w.resetsAt === null && w.usedPercent === 0;
  const runOut = v.status === "out" && v.runOutAt !== null && !said ? formatRunOut(s, v.runOutAt, now) : null;
  return (
    <li className="flex flex-col" data-window={w.label} title={title}>
      <span className="flex items-center gap-2">
        <span className={cn("w-12 shrink-0 truncate", band ? "font-semibold" : "text-muted-foreground")}>{label}</span>
        <WindowBar view={v} ticks={band} className="min-w-0 flex-1" />
        {notStarted ? (
          <span className="w-9 shrink-0 text-right text-muted-foreground" data-testid="window-not-started">
            —
          </span>
        ) : (
          <WindowPercent view={v} className="w-9 shrink-0 text-right font-medium tabular-nums" />
        )}
        {/* The time left to the reset ("4d 17h"); its tooltip has the local time. */}
        <span className="w-14 shrink-0 whitespace-nowrap text-right" data-testid="window-reset">
          {w.resetsAt === null ? null : <ResetTime resetsAt={w.resetsAt} now={now} className="" />}
        </span>
      </span>
      {runOut === null ? null : (
        <Toned tone={v.tone}>
          <span data-testid="window-runs-out">{s.runsOutShort(runOut.time, runOut.weekday)}</span>
        </Toned>
      )}
      {band && w.cost ? <span className="text-muted-foreground">{formatCost(s, w.cost)}</span> : null}
    </li>
  );
}

/** `said`: the window whose run-out the headline names. */
export function WindowList({ provider, now, said }: { provider: ProviderLimits; now: number; said?: LimitWindow }) {
  return (
    <ul className="flex flex-col gap-1">
      {provider.windows.map((w) => (
        <WindowRow key={`${w.label}:${w.model ?? ""}`} window={w} now={now} band said={said !== undefined && said.label === w.label && said.model === w.model} />
      ))}
    </ul>
  );
}

/** Statuses that ask nothing of the user: the provider is not set up here or gives no limits. An expired sign-in or an error does. */
export const quietStatus = (status: ProviderStatus) => status !== "expired" && status !== "error";

/** The provider's name with its plan as the tooltip, and why it has no fresh data unless the header has said it (`said`). */
export function ProviderHeader({ provider, now, said = false }: { provider: ProviderLimits; now: number; said?: boolean }) {
  const s = useStrings();
  const nameOf = useProviderName();
  const reason = said ? null : statusText(s, provider.status, provider.message);
  // Windows kept from an earlier answer while the latest poll failed.
  const keptFrom = provider.status === "ok" || provider.windows.length === 0 ? null : provider.measuredAt;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-semibold" title={planText(provider.planLabel, provider.planMultiplier) ?? undefined}>
        {nameOf(provider.providerId)}
      </span>
      {reason === null ? null : <Toned tone={quietStatus(provider.status) ? "muted" : "amber"}>{reason}</Toned>}
      {keptFrom === null ? null : <span className="text-muted-foreground">{s.dataFrom(formatClock(s, keptFrom, now))}</span>}
    </span>
  );
}

/** Codex's reset credits on the thread's host, under Codex's windows; nothing for other providers. */
export function Credits({ provider, hostId, now }: { provider: ProviderLimits; hostId: string | null; now: number }) {
  return provider.providerId === "codex" ? <ResetCreditsRow credits={provider.resetCredits} hostId={hostId} now={now} /> : null;
}

/** The thread's provider in the expanded band; its status is in the band's header. */
export function ProviderBlock({ provider, hostId, now, said }: { provider: ProviderLimits; hostId: string | null; now: number; said?: LimitWindow }) {
  return (
    <section className="flex flex-col gap-1" data-provider={provider.providerId}>
      <ProviderHeader provider={provider} now={now} said />
      {provider.windows.length === 0 ? null : <WindowList provider={provider} now={now} said={said} />}
      <Credits provider={provider} hostId={hostId} now={now} />
    </section>
  );
}
