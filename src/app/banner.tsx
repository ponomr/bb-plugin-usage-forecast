// Composer band of a thread, after the band of claude-code-usage-quota-mod
// (see NOTICE). The header has the headline, the auto-compact switch with the
// threshold it acts at and the compact button; the collapsed row has a bar per limit
// window and the context bar. The expanded view keeps words for the headline:
// one line per window, for the context and per other provider, then a foot row
// with the past compacts, the providers without data, the thread's tokens and
// the refresh. Details open on tap (the context's, another provider's windows) or
// are tooltips (the pace notes). On a phone the expanded part scrolls inside a
// capped height, so the header with the collapse button never leaves the screen.

import { useState, type ReactNode } from "react";
import type { LimitsSnapshot, ProviderLimits, ThreadState } from "../shared/contract";
import { planText } from "../shared/plan";
import { formatPercent } from "../shared/thresholds";
import { CompactButton, ContextPanel, ContextSummary } from "./context-row";
import { threadCostTitle, formatClock, formatSpan, formatTokens, shortWindowLabel, statusText } from "./format";
import { autoCompactNext } from "./auto-compact-next";
import { useCompact, useComposerBusy, useComposerThreadId, useDeadlineNow, useExpanded, useHiddenProviders, useHideProvider, useNow, useProviderName, useSetOverride, useSnapshot, useContextState, useTokens, type CompactState, useBandShown, useStrings } from "./hooks";
import { autoCompactOn, bannerView, bandAlert, contextView, headline, threadHost, windowView, type BannerView } from "./model";
import { hasLastTurn, LastTurnButton, LastTurnNote, ThreadCostFigure } from "./thread-cost";
import { formatTokenCount, type TokenPair } from "../shared/tokens";
import { BandQuotaHint } from "./quota-hint";
import { quotaHint } from "./quota-hint-model";
import { RecentCompacts } from "./settings-section";
import { CardActions } from "./card-actions";
import { headerProviders } from "./header-model";
import { CONTROL_HEIGHT, CONTROL_HOVER, ICON_BUTTON, Ink, PHONE_EDGE_36, Switch, Toned } from "./ui";
import { Button } from "../../components/ui/button";
import { CollapsedRow, WindowList, WindowPercent, ProviderHeader, Credits, ProviderBlock, quietStatus } from "./banner-windows";

function Status({ view, now }: { view: BannerView; now: number }) {
  const s = useStrings();
  const nameOf = useProviderName();
  switch (view.kind) {
    case "loading":
      return <span className="inline-block h-3 w-40 animate-pulse rounded bg-muted" aria-label={s.loading} />;
    case "error":
      return <Toned tone="red">{s.unavailable(view.message)}</Toned>;
    case "empty":
      return <span className="text-muted-foreground">{s.noDataYet}</span>;
    case "reasons":
      return <span className="text-muted-foreground">{view.text}</span>;
    case "limits": {
      const { primary } = view;
      const head = headline(s, primary.windows.map((w) => windowView(w, now)), now);
      const reason = statusText(s, primary.status, primary.message);
      const plan = planText(primary.planLabel, primary.planMultiplier);
      return (
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          {head === null ? (
            <span className="text-muted-foreground">
              {nameOf(primary.providerId)}
              {plan === null ? "" : ` · ${plan}`}
            </span>
          ) : (
            <span data-testid="headline">
              <Ink tone={head.tone} className="font-medium">
                {head.text}
              </Ink>
            </span>
          )}
          {reason === null ? null : <Toned tone="amber">{reason}</Toned>}
          {view.staleSince === null ? null : (
            <span data-testid="stale">
              <Toned tone="amber">{s.hostStale(formatClock(s, view.staleSince, now))}</Toned>
            </span>
          )}
        </span>
      );
    }
  }
}

/**
 * The band header's controls, as direct items of its flex row: the switch with the threshold, what
 * comes next, Compact. The switch acts on this thread's override at the thread's current threshold;
 * past it the server checks the context when the turn ends. Compact beside it acts now. The threshold itself is
 * set in the plugin settings, or for one thread in the context card, so a number typed here cannot
 * silently become a thread override.
 */
function AutoCompactControls({ state, compact, now, expanded }: { state: ThreadState; compact: CompactState; now: number; expanded: boolean }) {
  const s = useStrings();
  const { set, pending, error } = useSetOverride(state.threadId);
  const enabled = autoCompactOn(state);
  const current = state.override.thresholdPercent ?? state.autoCompact.thresholdPercent;
  // The thread's own limit survives a mode change.
  const keep = state.override.limitTokens === undefined ? {} : { limitTokens: state.override.limitTokens };

  return (
    <>
      <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap" title={s.autoCompactHint}>
        <Switch
          checked={enabled}
          label={s.autoCompact}
          disabled={pending}
          onChange={(on) => set(on ? { ...keep, autoCompact: "on", thresholdPercent: current } : { ...keep, autoCompact: "off" })}
        />
        <span className="text-muted-foreground" data-testid="auto-compact-at">
          {s.autoCompactAt(formatPercent(state.autoCompact.effectiveThresholdPercent))}
        </span>
      </span>
      <NextText state={state} enabled={enabled} now={now} expanded={expanded} />
      <CompactButton state={state} compact={compact} className="ml-auto" />
      {error === null ? null : <Toned tone="red">{error}</Toned>}
    </>
  );
}

/**
 * Why auto-compact has not run yet, or what it will check next; nothing while it is off or the context
 * is below its threshold. It is cut before anything else in the row: it only
 * takes the room the rest leaves, as shrinking would take a hair off the headline too and wrap it. Under
 * 28rem (a phone) there is no room beside the switch: the collapsed band leaves it out and the
 * expanded one gives it the next line.
 */
function NextText({ state, enabled, now, expanded }: { state: ThreadState; enabled: boolean; now: number; expanded: boolean }) {
  const s = useStrings();
  const next = autoCompactNext(state, enabled, now);
  if (next === null || next.kind === "unknown" || next.kind === "below") return null;
  const t = s.autoCompactNext;
  const text =
    next.kind === "planned"
      ? t.planned(formatSpan(s, next.at - now))
      : next.kind === "cooldown"
        ? t.cooldown(formatClock(s, next.until, now))
        : t[next.kind];
  return (
    <span
      className={`-ml-1.5 min-w-0 flex-1 truncate text-muted-foreground @2xl:max-w-max @2xl:grow-[1000] ${expanded ? "@max-md:order-1 @max-md:ml-0 @max-md:basis-full" : "hidden @md:block"}`}
      title={text}
      data-testid="auto-compact-next"
      data-next={next.kind}
    >
      <span className="@max-md:hidden">· </span>
      {text}
    </span>
  );
}

/** A one-line row that opens its content on tap; closed by default. */
function Disclosure({ summary, children, ...rest }: { summary: ReactNode; children: ReactNode; "data-provider"?: string }) {
  const s = useStrings();
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-1" {...rest}>
      <button
        type="button"
        className={`flex min-w-0 items-baseline gap-1.5 py-[3px] text-left max-md:pointer-coarse:py-2 ${PHONE_EDGE_36}`}
        aria-expanded={open}
        title={open ? s.hideDetails : s.showDetails}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden className="w-3 shrink-0 text-muted-foreground">
          {open ? "▾" : "▸"}
        </span>
        <span className="min-w-0 flex-1">{summary}</span>
      </button>
      {open ? <div className="pl-4">{children}</div> : null}
    </section>
  );
}

/**
 * Another provider on one line: its name and each window's percent, the windows
 * on tap. Without windows only the reason. `canHide` is false for the thread's
 * own provider, which the band always shows. Codex's reset credits stay in view
 * under the line, outside the closed windows.
 */
function OtherProvider({ provider, hostId, now, canHide }: { provider: ProviderLimits; hostId: string | null; now: number; canHide: boolean }) {
  const s = useStrings();
  const summary = (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <ProviderHeader provider={provider} now={now} />
      {provider.windows.map((w) => (
        <span key={`${w.label}:${w.model ?? ""}`} className="tabular-nums">
          <span className="text-muted-foreground">{shortWindowLabel(s, w.label, w.model)} </span>
          <WindowPercent view={windowView(w, now)} />
        </span>
      ))}
    </span>
  );
  const hide = canHide ? <HideButton providerId={provider.providerId} /> : null;
  const credits = (
    <div className="pl-4 empty:hidden">
      <Credits provider={provider} hostId={hostId} now={now} />
    </div>
  );
  if (provider.windows.length === 0) {
    // Nothing to open: the button sits on the line, outside any other button.
    return (
      <>
        <section data-provider={provider.providerId} className="flex flex-wrap items-baseline gap-x-2 pl-4">
          {summary}
          {hide}
        </section>
        {credits}
      </>
    );
  }
  return (
    <>
      <Disclosure summary={summary} data-provider={provider.providerId}>
        <WindowList provider={provider} now={now} />
        {hide}
      </Disclosure>
      {credits}
    </>
  );
}

/** One of the foot row's choices; its content opens under the row. */
function FootToggle({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-foreground ${CONTROL_HEIGHT}`}
      aria-expanded={open}
      onClick={onClick}
    >
      <span aria-hidden>{open ? "▾" : "▸"}</span>
      <span>{children}</span>
    </button>
  );
}

/** The expanded band's last row: past compacts and providers without data (each opens under it), the thread's tokens, the data's age, refresh and settings. */
function FootRow({
  compactions,
  noData,
  threadId,
  providerId,
  hostId,
  polledAt,
  now,
}: {
  compactions: LimitsSnapshot["recentCompactions"];
  noData: ProviderLimits[];
  threadId: string;
  providerId: string | null;
  hostId: string | null;
  polledAt: number | null;
  now: number;
}) {
  const s = useStrings();
  const [open, setOpen] = useState<"compacts" | "noData" | "cost" | null>(null);
  const flip = (part: "compacts" | "noData" | "cost") => setOpen(open === part ? null : part);
  const cost = useTokens(threadId).data?.thread?.cost;
  return (
    <div className="flex flex-col gap-1 border-t pt-1" data-testid="band-foot">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {compactions.length === 0 ? null : (
          <FootToggle open={open === "compacts"} onClick={() => flip("compacts")}>
            {s.compactsCount(compactions.length)}
          </FootToggle>
        )}
        {noData.length === 0 ? null : (
          <FootToggle open={open === "noData"} onClick={() => flip("noData")}>
            {s.noDataCount(noData.length)}
          </FootToggle>
        )}
        <TokensLine threadId={threadId} providerId={providerId} costOpen={open === "cost"} onCost={() => flip("cost")} />
        <div className="ml-auto">
          <CardActions polledAt={polledAt} now={now} />
        </div>
      </div>
      {open === "cost" && hasLastTurn(cost) ? <LastTurnNote cost={cost} /> : null}
      {open === "compacts" && compactions.length > 0 ? <RecentCompacts entries={compactions} now={now} heading={false} /> : null}
      {open === "noData" && noData.length > 0 ? (
        <div className="flex flex-col gap-1" data-testid="no-data">
          {noData.map((p) => (
            <OtherProvider key={p.providerId} provider={p} hostId={hostId} now={now} canHide />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Hides another provider here, in the sidebar sign and in pushes (the `hiddenProviders` setting). */
function HideButton({ providerId }: { providerId: string }) {
  const s = useStrings();
  const name = useProviderName()(providerId);
  const hideProvider = useHideProvider();
  return (
    <button
      type="button"
      className={`inline-flex items-center text-muted-foreground underline-offset-2 hover:underline ${CONTROL_HEIGHT}`}
      aria-label={s.hideProviderLabel(name)}
      title={s.hideProviderLabel(name)}
      data-testid="hide-provider"
      onClick={() => hideProvider(providerId)}
    >
      {s.hideProvider}
    </button>
  );
}

const fullPair = (p: TokenPair) => `${formatTokens(p.work)} (${formatTokens(p.all)})`;

/**
 * UF-12 R8: the thread's own total and cost, "Thread: 86k · ≈ $4.20"; with
 * the last turn's part of it the cost is a button (UF-52). The tooltip adds its provider's sums for today and the month. No line without
 * the thread's data, and none while the query loads or after it failed.
 */
function TokensLine({ threadId, providerId, costOpen, onCost }: { threadId: string; providerId: string | null; costOpen: boolean; onCost: () => void }) {
  const s = useStrings();
  const data = useTokens(threadId).data;
  if (data === undefined || data.thread === null) return null;
  const sums = providerId === null ? undefined : data.providers.find((p) => p.providerId === providerId);
  const { cost } = data.thread;
  const title = s.tokensTitle(fullPair(data.thread), sums === undefined ? null : fullPair(sums.today), sums === undefined ? null : fullPair(sums.month));
  return (
    <span className="text-muted-foreground tabular-nums" data-testid="tokens-line" title={cost === undefined ? title : `${title} ${threadCostTitle(s, cost)}`}>
      {s.tokensThread(formatTokenCount(data.thread.work, s.lang))}
      {cost === undefined ? null : " · "}
      {cost === undefined ? null : hasLastTurn(cost) ? <LastTurnButton cost={cost} open={costOpen} onClick={onCost} /> : <ThreadCostFigure cost={cost} />}
    </span>
  );
}

/** The calm band without a thread, for the settings page preview: the header's first provider. */
export function BandPreview() {
  const now = useNow();
  const provider = headerProviders(useStrings(), useSnapshot().data, undefined, now, useHiddenProviders())[0] ?? null;
  return (
    <div className="@container rounded-lg border border-border bg-card px-3 py-1.5 text-xs" data-testid="band-preview">
      <CollapsedRow provider={provider} state={undefined} now={now} />
    </div>
  );
}

/** The band, unless the `showBand` setting is off. */
export function Banner() {
  return useBandShown() ? <Band /> : null;
}

function Band() {
  const s = useStrings();
  const threadId = useComposerThreadId();
  const busy = useComposerBusy();
  const snapshot = useSnapshot();
  const thread = useContextState(threadId, busy);
  const compact = useCompact(threadId);
  const [expanded, setExpanded] = useExpanded();
  const now = useDeadlineNow(thread.data?.autoCompact.plannedAt);
  const hidden = useHiddenProviders();
  const nameOf = useProviderName();
  if (threadId === null) return null;

  const state = thread.data;
  const view = bannerView(s, snapshot.data, snapshot.error?.message ?? null, state, now, hidden, nameOf);
  const host = snapshot.data === undefined ? null : threadHost(snapshot.data.hosts, state?.hostId);
  const ownHost = host === null || typeof host === "string" ? null : host;
  const primary = view.kind === "limits" ? view.primary : null;
  const said = primary === null ? undefined : headline(s, primary.windows.map((w) => windowView(w, now)), now)?.runsOut;
  const own = state?.providerId ?? null;
  const others = view.kind === "limits" ? view.others : [];
  // A provider that is not set up here or gives no limits goes behind «No data»; one that needs the user (an expired sign-in, an error) keeps its line, and so does the thread's own.
  const listed = others.filter((p) => p.windows.length > 0 || p.providerId === own || !quietStatus(p.status));
  const ctx = state?.context ? contextView(state.context) : null;
  // C2: while all is calm and the details are closed, the band is the one row of windows.
  const alert = bandAlert(view, ctx?.tone ?? null, now);
  // Nothing to say about the limits: every window lasts, no stale data (P4), no provider error (an expired sign-in).
  const quiet =
    view.kind === "limits" &&
    !bandAlert(view, null, now) &&
    view.staleSince === null &&
    statusText(s, view.primary.status, view.primary.message) === null;
  const calm = !expanded && !alert && quiet;
  // Only the context opened the band: a narrow one leaves the headline out, so the controls get the first row.
  const contextOnly = !expanded && quiet;
  const toggle = (
    // The vendored Button takes no title: the tooltip sits on a wrapper.
    // Under 24rem it reaches into the band's padding: on a 360 px phone Compact fits beside the switch only so.
    <span className="-mr-2 inline-flex shrink-0 @sm:mr-0" title={expanded ? s.hideDetails : s.showDetails}>
      <Button
        size="sm"
        variant="ghost"
        className={`${ICON_BUTTON} px-0 text-xs ${CONTROL_HOVER}`}
        aria-label={expanded ? s.hideDetails : s.showDetails}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? "▲" : "▼"}
      </Button>
    </span>
  );

  if (calm) {
    return (
      <div className="@container px-3 py-1.5 text-xs" data-testid="usage-banner" data-band="calm">
        <div className="flex min-w-0 items-center gap-x-3">
          <div className="min-w-0 flex-1">
            <CollapsedRow provider={primary} state={state} now={now} calm />
          </div>
          {toggle}
        </div>
      </div>
    );
  }

  return (
    <div className="@container flex flex-col gap-2 px-3 py-1.5 text-xs [&:has([data-compact-plan])_[data-next=planned]]:hidden" data-testid="usage-banner" data-band={expanded ? "expanded" : alert ? "alert" : "full"}>
      {/* 42rem and wider: one row, never wrapped. The controls' box dissolves into it, so what
          comes next is cut first and the headline keeps its words. Narrower (a phone): the
          headline and the toggle share the first row; the controls take the next one when
          expanded or on an alert, or the headline's place when it has nothing to say. */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 @sm:gap-x-3 @2xl:flex-nowrap">
        <span className={`min-w-0 flex-1 @2xl:basis-auto ${contextOnly ? "hidden @2xl:block" : ""}`} data-testid="status">
          <Status view={view} now={now} />
        </span>
        {state === undefined ? null : (
          <div
            className={`${expanded || alert ? "flex" : "hidden"} min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 @sm:gap-x-3 @2xl:contents ${contextOnly ? "flex-1" : "order-1 w-full"}`}
            data-testid="controls"
          >
            <AutoCompactControls state={state} compact={compact} now={now} expanded={expanded} />
          </div>
        )}
        {toggle}
      </div>

      {expanded ? null : <CollapsedRow provider={primary} state={state} now={now} />}
      <BandQuotaHint key={threadId} hint={quotaHint(snapshot.data, state, now, hidden)} now={now} />

      {expanded ? (
        <div
          // On a phone the last row's invisible edge needs room, or it would make the box scroll.
          className="flex max-h-[45dvh] flex-col gap-1.5 overflow-y-auto overscroll-contain border-t pt-2 max-md:pointer-coarse:pb-1"
          data-testid="banner-details"
        >
          <div className="grid gap-x-7 gap-y-1 @2xl:grid-cols-2">
            {primary === null ? null : <ProviderBlock provider={primary} hostId={ownHost?.hostId ?? null} now={now} said={said} />}
            <div className="flex min-w-0 flex-col gap-1">
              {state === undefined ? null : (
                <Disclosure summary={<ContextSummary state={state} />}>
                  <ContextPanel state={state} band />
                </Disclosure>
              )}
              {listed.map((p) => (
                <OtherProvider key={p.providerId} provider={p} hostId={ownHost?.hostId ?? null} now={now} canHide={p.providerId !== own} />
              ))}
            </div>
          </div>
          {ownHost?.pollError && view.kind !== "error" ? <Toned tone="amber">{s.pollFailed(ownHost.pollError)}</Toned> : null}
          <FootRow
            compactions={snapshot.data?.recentCompactions ?? []}
            noData={others.filter((p) => !listed.includes(p))}
            threadId={threadId}
            providerId={own}
            hostId={ownHost?.hostId ?? null}
            polledAt={ownHost?.polledAt ?? null}
            now={now}
          />
        </div>
      ) : null}
    </div>
  );
}
