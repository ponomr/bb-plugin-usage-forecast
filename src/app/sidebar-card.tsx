// The card the footer ring and the header limits open: every provider's windows. With more than
// one host, or with bb's Account Pooler on, the hosts and the pool are tabs and the card shows
// one of them: first the pool when it is first, else the host of the ring's worst window. Compact (к1): one line per window (label, bar,
// percent, time to reset); the forecast is the bar's colour, its words are the
// row's tooltip, and only a window that runs out before its reset names the
// time. Big numbers (the style switch at the start of the action row): the 5-hour and
// weekly percents in large type under their labels and resets, other windows a line each
// (`window-figure.tsx`), with space instead of lines between the providers. The plan and the other hosts of an account are the name's tooltip;
// token sums live in the band, the home page widget and the CLI.

import { useLayoutEffect, useRef, useState } from "react";
import type { ExperimentalSidebarFooterDisclosureProps } from "@get-bb/plugin-sdk/app";
import type { HostLimits, LimitWindow, ProviderLimits } from "../shared/contract";
import type { ResetCreditsSummary } from "../shared/codex-resets";
import { ResetCreditsRow } from "./reset-credits";
import { planText } from "../shared/plan";
import { WindowRow } from "./banner-windows";
import { formatClock, providerName, statusText, windowLabel } from "./format";
import { headerWindows } from "./header-model";
import { errorText, useCardStyle, useHiddenProviders, useNow, useSnapshot, useStrings } from "./hooks";
import { choiceKeys } from "./keys";
import { indicatorView, type IndicatorProvider } from "./indicator";
import { hostStale } from "./model";
import { cn } from "../../lib/utils";
import { CardActions } from "./card-actions";
import { isPoolAccount, poolStaleAt } from "./pool";
import { tabClass, Toned } from "./ui";
import { WindowFigure, WindowFigureLine } from "./window-figure";

/**
 * Big numbers: the provider's 5-hour and weekly windows in two columns, the
 * same for every provider, and its other windows a line each. A provider with
 * neither gives the columns to its first two windows.
 */
function WindowsBig({ provider, now }: { provider: ProviderLimits; now: number }) {
  const s = useStrings();
  if (provider.windows.length === 0) return null;
  const { session, weekly } = headerWindows(provider);
  const known = [session, weekly].filter((w) => w !== null);
  const large = known.length > 0 ? known : provider.windows.slice(0, 2);
  const small = provider.windows.filter((w) => !large.includes(w));
  const item = (w: LimitWindow) => ({ window: w, label: windowLabel(s, w.label, w.model), now });
  return (
    <div className="flex flex-col gap-[7px] pt-1.5" data-style="big">
      <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
        {large.map((w) => (
          <li key={`${w.label}:${w.model ?? ""}`} className="min-w-0">
            <WindowFigure {...item(w)} />
          </li>
        ))}
      </ul>
      {small.length === 0 ? null : (
        <ul className="flex flex-wrap gap-x-4 gap-y-0.5">
          {small.map((w) => (
            <li key={`${w.label}:${w.model ?? ""}`} className="max-w-full">
              <WindowFigureLine {...item(w)} />
            </li>
          ))}
        </ul>
      )}
    </div>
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
  // Windows kept after a failed read, or the pool's own last readings, carry their time.
  const staleAt = pooled && provider.windows.length > 0 ? poolStaleAt(provider, now) : null;
  const picked = pooled && provider.picked === true;
  const also = alsoOn.length === 0 ? undefined : s.alsoOn(alsoOn.join(", "));
  const extra = [plan, also].filter((x) => x != null).join(" · ") || undefined;
  const big = useCardStyle() === "big";
  return (
    <section className="flex flex-col gap-0.5" data-provider={provider.providerId}>
      <span className="flex items-baseline gap-1.5">
        <span
          className="font-semibold"
          data-testid="provider-name"
          title={extra}
          aria-label={extra === undefined ? undefined : `${name}, ${extra}`}
        >
          {name}
        </span>
        {picked ? (
          <span className="rounded bg-muted px-1 text-[11px] leading-4 text-muted-foreground" data-testid="pool-pick" title={s.poolPickHint}>
            ✓ {s.poolPick}
          </span>
        ) : null}
      </span>
      {status === null ? null : <Toned tone="amber">{status}</Toned>}
      {staleAt === null ? null : <Toned tone="amber">{s.poolStale(formatClock(s, staleAt, now))}</Toned>}
      {big ? (
        <WindowsBig provider={provider} now={now} />
      ) : (
        <ul className="flex flex-col" data-style="rows">
          {provider.windows.map((w) => (
            <WindowRow key={`${w.label}:${w.model ?? ""}`} window={w} now={now} />
          ))}
        </ul>
      )}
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
  // The style is read here too, so a style press re-renders the card and its height is measured.
  const big = useCardStyle() === "big";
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
        {view.groups.length === 0 ? <span className="text-muted-foreground">{s.noLimitsData}</span> : null}
        {view.showHosts && shown !== undefined ? (
          <div role="tablist" className="flex flex-wrap gap-1" onKeyDown={choiceKeys}>
            {view.groups.map((group) => {
              const selected = group === shown;
              return (
                <button
                  key={group.hostId ?? ""}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className={tabClass(selected)}
                  onClick={() => setPicked(group.hostId)}
                >
                  {group.pool ? s.poolTab : group.hostName}
                </button>
              );
            })}
          </div>
        ) : null}
        {shown === undefined ? null : (
          <section className="flex flex-col gap-1.5" data-host={shown.hostId ?? ""}>
            {stale ? <Toned tone="amber">{s.hostStale(formatClock(s, staleSince(host!), now))}</Toned> : null}
            {host?.pollError ? <Toned tone="amber">{s.pollFailed(host.pollError)}</Toned> : null}
            {pool?.pollError ? <Toned tone="amber">{s.pollFailed(pool.pollError)}</Toned> : null}
            {shown.pool && shown.providers.length === 0 && !pool?.pollError ? (
              <span className="text-muted-foreground">{s.noLimitsData}</span>
            ) : null}
            <div className={big ? "flex flex-col gap-4 pt-1" : "flex flex-col gap-1.5 [&>section+section]:border-border [&>section+section]:border-t [&>section+section]:pt-1.5"}>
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
        {unavailable}
      </>
    );
  }
  return (
    <div
      ref={steady}
      className={cn("box-border flex flex-col gap-1.5 px-3 py-2 text-xs leading-4", className ?? "max-h-[min(24rem,50dvh)] overflow-y-auto")}
      data-testid="limits-card"
    >
      {body}
      <div className={big ? "mt-auto pt-2" : "mt-auto"}>
        <CardActions polledAt={polledAt} now={now} onNavigate={onNavigate} short styleToggle />
      </div>
    </div>
  );
}
