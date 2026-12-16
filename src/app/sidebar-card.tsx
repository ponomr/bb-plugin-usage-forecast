// The card the footer ring and the header limits open: every provider's windows. With more than
// one host, or with bb's Account Pooler on, the hosts and the pool are tabs and the card shows
// one of them: first the pool when it is first, else the host of the ring's worst window. Compact (к1): one line per window (label, bar,
// percent, time to reset); the forecast is the bar's colour, its words are the
// row's tooltip, and only a window that runs out before its reset names the
// time. Big numbers (`cardStyle`, or the style switch at the start of the action row): each window's percent in large type over
// its short label, the note and pace in its tooltip. The plan and the other hosts of an account are the name's tooltip.
// The last tab, Tokens, swaps the limits for the token view (tokens-panel.tsx); on one host a
// Limits tab stands before it.

import { useLayoutEffect, useRef, useState } from "react";
import type { ExperimentalSidebarFooterDisclosureProps } from "@get-bb/plugin-sdk/app";
import type { HostLimits, LimitWindow } from "../shared/contract";
import type { ResetCreditsSummary } from "../shared/codex-resets";
import { ResetCreditsRow } from "./reset-credits";
import { planText } from "../shared/plan";
import { ResetTime, WindowBar, WindowPercent } from "./banner";
import { formatClock, formatRunOut, limitPercent, providerName, shortWindowLabel, statusText, windowLabel } from "./format";
import { errorText, useCardStyle, useHiddenProviders, useNow, useSnapshot, useStrings } from "./hooks";
import type { Strings } from "./i18n";
import { indicatorView, type IndicatorProvider } from "./indicator";
import { hostStale, paceDetails, windowNote, windowView } from "./model";
import { cn } from "../../lib/utils";
import { CardActions } from "./card-actions";
import { isPoolAccount, poolStaleAt } from "./pool";
import { TokensPanel } from "./tokens-panel";
import { CONTROL_HOVER, Ink, Toned } from "./ui";

/** One tab of the card's tab row. */
function CardTab({ selected, onSelect, children, id }: { selected: boolean; onSelect: () => void; children: React.ReactNode; id: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      data-tab={id}
      className={cn(
        "cursor-pointer rounded-md px-2 py-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        selected ? "bg-muted font-semibold" : cn("text-muted-foreground hover:text-foreground", CONTROL_HOVER),
      )}
      onClick={onSelect}
    >
      {children}
    </button>
  );
}

function runOutParts(s: Strings, at: number, now: number): [string, string | null] {
  const { time, weekday } = formatRunOut(s, at, now);
  return [time, weekday];
}

function WindowRow({ window: w, now }: { window: LimitWindow; now: number }) {
  const s = useStrings();
  const v = windowView(w, now);
  const note = windowNote(s, v, now);
  const details = paceDetails(s, w);
  // A label with no short form ("Fable") stays whole: its first letter says nothing here.
  // A window nobody has used since its last reset has no reset yet: a dash, not 100% left or 0% used.
  const notStarted = w.resetsAt === null && w.usedPercent === 0;
  const label = Object.hasOwn(s.shortWindow, w.label) ? shortWindowLabel(s, w.label, w.model) : windowLabel(s, w.label, w.model);
  return (
    <li className="flex flex-col" data-window={w.label} title={details === undefined ? note : `${note}\n${details}`}>
      <span className="flex items-center gap-2">
        <span className="w-12 shrink-0 truncate text-muted-foreground">{label}</span>
        <WindowBar view={v} ticks={false} className="min-w-0 flex-1" />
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
      {v.status === "out" && v.runOutAt !== null ? (
        <Toned tone={v.tone}>
          <span data-testid="window-runs-out">{s.runsOutShort(...runOutParts(s, v.runOutAt, now))}</span>
        </Toned>
      ) : null}
    </li>
  );
}

/** Big numbers: the window's percent in large type over its short label. */
function WindowBig({ window: w, now }: { window: LimitWindow; now: number }) {
  const s = useStrings();
  const v = windowView(w, now);
  const note = windowNote(s, v, now);
  const details = paceDetails(s, w);
  const notStarted = w.resetsAt === null && w.usedPercent === 0;
  const label = Object.hasOwn(s.shortWindow, w.label) ? shortWindowLabel(s, w.label, w.model) : windowLabel(s, w.label, w.model);
  return (
    <li className="flex flex-col items-start" data-window={w.label} title={details === undefined ? note : `${note}\n${details}`}>
      {notStarted ? (
        <span className="text-[30px] font-bold leading-8 text-muted-foreground" data-testid="window-not-started">
          —
        </span>
      ) : (
        <Ink tone={v.tone} className="text-[30px] font-bold leading-8 tabular-nums">
          {Math.round(limitPercent(s, w.usedPercent))}
          <span className="ml-px text-base font-semibold opacity-80">%</span>
        </Ink>
      )}
      <span className="max-w-16 truncate text-[10px] leading-3 text-muted-foreground">{label}</span>
    </li>
  );
}

/**
 * `credits`: the shown host's own Codex reset credits; a provider shared
 * across hosts may show another host's answer, and the credit is redeemed on
 * the shown host.
 */
function ProviderSection({
  entry,
  hostId,
  credits,
  now,
}: {
  entry: IndicatorProvider;
  hostId: string | null;
  credits: ResetCreditsSummary | undefined;
  now: number;
}) {
  const s = useStrings();
  const { provider, alsoOn, account } = entry;
  const plan = planText(provider.planLabel, provider.planMultiplier);
  // Several pool accounts of one provider are told apart by number, in pool order.
  const name = account !== undefined && account.count > 1 ? `${providerName(s, provider.providerId)} ${account.number}` : providerName(s, provider.providerId);
  const pooled = isPoolAccount(provider);
  const status = pooled && provider.status !== "ok" ? statusText(s, provider.status, provider.message) : null;
  const staleAt = pooled && status === null && provider.windows.length > 0 ? poolStaleAt(provider, now) : null;
  const also = alsoOn.length === 0 ? undefined : s.alsoOn(alsoOn.join(", "));
  const extra = [plan, also].filter((x) => x != null).join(" · ") || undefined;
  const big = useCardStyle() === "big";
  return (
    <section className="flex flex-col gap-0.5" data-provider={provider.providerId}>
      <span
        className="self-start font-semibold"
        data-testid="provider-name"
        title={extra}
        aria-label={extra === undefined ? undefined : `${name}, ${extra}`}
      >
        {name}
      </span>
      {status === null ? null : <Toned tone="amber">{status}</Toned>}
      {staleAt === null ? null : <Toned tone="amber">{s.poolStale(formatClock(s, staleAt, now))}</Toned>}
      <ul className={big ? "flex flex-wrap gap-x-4 gap-y-1" : "flex flex-col"} data-style={big ? "big" : "rows"}>
        {provider.windows.map((w) =>
          big ? (
            <WindowBig key={`${w.label}:${w.model ?? ""}`} window={w} now={now} />
          ) : (
            <WindowRow key={`${w.label}:${w.model ?? ""}`} window={w} now={now} />
          ),
        )}
      </ul>
      {provider.providerId === "codex" && !pooled ? <ResetCreditsRow credits={credits ?? provider.resetCredits} hostId={hostId} now={now} /> : null}
    </section>
  );
}

/**
 * Keeps an open card from shrinking: its min-height follows the tallest
 * height it has had since it opened. The sidebar card hangs from the footer
 * and the header card from the header, so a shorter style or host would move
 * the host tabs (sidebar) or the style switch (header) under the pointer. The
 * card grows when it must and is measured afresh on its next opening. The
 * action row sits at the bottom, so the spare height goes above it and the
 * style switch stays put too. `on` false (the settings preview) lets the card
 * follow its content.
 */
function useSteadyHeight(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const tallest = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || !on) return;
    const height = el.getBoundingClientRect().height;
    if (height > tallest.current) {
      tallest.current = height;
      el.style.minHeight = `${height}px`;
    }
  });
  return ref;
}

/** The time of the host's last good data, else its last poll. */
function staleSince(host: HostLimits): number {
  const measured = host.providers.filter((p) => p.windows.length > 0).map((p) => p.measuredAt).filter((t): t is number => t !== null);
  return measured.length > 0 ? Math.max(...measured) : host.polledAt!;
}

export function SidebarCard(_props: ExperimentalSidebarFooterDisclosureProps) {
  return <LimitsCard />;
}

/**
 * The limits card of the sidebar ring and of the header limits. `onNavigate`
 * runs before the settings button leaves the page (the header closes its
 * popover); `className` replaces the size and scroll of the sidebar card;
 * `steady` false lets the card shrink (see `useSteadyHeight`).
 */
export function LimitsCard({ onNavigate, className, steady: keep = true }: { onNavigate?: () => void; className?: string; steady?: boolean }) {
  const s = useStrings();
  const now = useNow();
  const hidden = useHiddenProviders();
  const query = useSnapshot();
  // The tab the user picked; until then, and when its host is gone, the worst window's host.
  const [picked, setPicked] = useState<string | null>(null);
  const [tokens, setTokens] = useState(false);
  // The style is read here too, so a style press re-renders the card and its height is measured.
  useCardStyle();
  const steady = useSteadyHeight(keep);
  const snapshot = query.data;
  let body: React.ReactNode;
  let polledAt: number | null = null;
  if (snapshot === undefined) {
    body = query.error ? <Toned tone="amber">{errorText(query.error)}</Toned> : <span className="text-muted-foreground">{s.loading}</span>;
  } else {
    const view = indicatorView(snapshot, now, hidden);
    const shown = view.groups.find((g) => g.hostId === picked) ?? view.defaultGroup;
    const host = shown === undefined || shown.pool ? undefined : snapshot.hosts.find((h) => h.hostId === shown.hostId);
    const pool = shown?.pool === true ? (snapshot.pool ?? null) : null;
    polledAt = pool?.polledAt ?? host?.polledAt ?? snapshot.polledAt;
    const stale = host !== undefined && hostStale(host) && host.polledAt !== null;
    const unavailable =
      view.unavailable.length === 0 ? null : (
        <span className="text-muted-foreground" data-testid="hosts-unavailable">
          {s.hostsUnavailable(view.unavailable.join(", "))}
        </span>
      );
    body = (
      <>
        {view.groups.length === 0 && !tokens ? <span className="text-muted-foreground">{s.noLimitsData}</span> : null}
        <div role="tablist" className="flex flex-wrap gap-1">
          {view.showHosts && shown !== undefined ? (
            view.groups.map((group) => (
              <CardTab
                key={group.hostId ?? ""}
                id={group.pool ? "pool" : `host:${group.hostId ?? ""}`}
                selected={!tokens && group === shown}
                onSelect={() => {
                  setPicked(group.hostId);
                  setTokens(false);
                }}
              >
                {group.pool ? s.poolTab : group.hostName}
              </CardTab>
            ))
          ) : (
            <CardTab id="limits" selected={!tokens} onSelect={() => setTokens(false)}>
              {s.limitsTab}
            </CardTab>
          )}
          <CardTab id="tokens" selected={tokens} onSelect={() => setTokens(true)}>
            {s.tokensTab}
          </CardTab>
        </div>
        {tokens ? (
          <TokensPanel wide={false} />
        ) : shown === undefined ? null : (
          <section className="flex flex-col gap-1.5" data-host={shown.hostId ?? ""}>
            {stale ? <Toned tone="amber">{s.hostStale(formatClock(s, staleSince(host!), now))}</Toned> : null}
            {host?.pollError ? <Toned tone="amber">{s.pollFailed(host.pollError)}</Toned> : null}
            {pool?.pollError ? <Toned tone="amber">{s.pollFailed(pool.pollError)}</Toned> : null}
            {shown.pool && shown.providers.length === 0 && !pool?.pollError ? (
              <span className="text-muted-foreground">{s.noLimitsData}</span>
            ) : null}
            <div className="flex flex-col gap-1.5 [&>section+section]:border-border [&>section+section]:border-t [&>section+section]:pt-1.5">
              {shown.providers.map((entry) => (
                <ProviderSection
                  key={isPoolAccount(entry.provider) ? entry.provider.accountId : entry.provider.providerId}
                  entry={entry}
                  hostId={shown.hostId}
                  credits={host?.providers.find((p) => p.providerId === entry.provider.providerId)?.resetCredits}
                  now={now}
                />
              ))}
            </div>
          </section>
        )}
        {tokens ? null : unavailable}
      </>
    );
  }
  return (
    <div
      ref={steady}
      className={cn("box-border flex flex-col gap-1.5 px-3 py-2 text-xs leading-4", className ?? "max-h-[19rem] overflow-y-auto")}
      data-testid="limits-card"
    >
      {body}
      <div className="mt-auto">
        <CardActions polledAt={polledAt} now={now} onNavigate={onNavigate} short styleToggle />
      </div>
    </div>
  );
}
