// The header limits at the top right of the page, in a pill with the corners
// of bb's own header buttons (`rounded-md`, so they follow the theme), by the
// `headerShow` setting: the 5-hour and weekly windows of one provider, each
// with its label, bar, percent and reset, one row per window (`bars`) or all
// in one line (`line`); the provider's icon and the 5-hour percent in large type (`icon`);
// or each provider's worst window by its bb icon (`providers`). Narrower than
// 40rem (a phone) the pill is the worst window's name over its percent, with
// `icon` the same as on a desktop. A press opens the limits card below it. bb has no
// header slot, so an app overlay moves its own element into the visible page
// header row, before the header's actions, as the Downshift plugin does; a
// page without a header row (home) gets the fixed dock that plugins share
// (docs/host-facts.md, Page header).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { experimental_ProviderIcon as ProviderIcon, experimental_usePluginId, experimental_useProviders, useBbContext } from "@get-bb/plugin-sdk/app";
import type { LimitWindow, ProviderLimits, ThreadCost } from "../shared/contract";
import type { HeaderShow } from "../shared/setting-enums";
import { formatPercent } from "../shared/thresholds";
import { threadCostTitle, formatResetIn, formatSpan, limitPercent, limitPercentText, phoneWindowLabel, shortWindowLabel, windowLabel, type NameOf } from "./format";
import { headerProviders, headerView, worstWindowOf } from "./header-model";
import { keptNote, staleNote } from "./indicator";
import { useHeaderShow, useHiddenProviders, useNow, useProviderName, useSnapshot, useStrings, useThreadCost, useThreadState } from "./hooks";
import type { Strings } from "./i18n";
import { loopTab } from "./keys";
import { windowView, type WindowView } from "./model";
import { LimitsCard } from "./sidebar-card";
import { hasLastTurn, LastTurnButton, LastTurnNote, ThreadCostFigure } from "./thread-cost";
import { clampPercent, Bar, CompactReset, Ink, PHONE_EDGE_32, SURFACE, SURFACE_HOVER } from "./ui";

const HEADER_ROW = "[data-testid=app-page-header-content-row]";
const DOCK = "data-bb-header-addons";
/** The card's width, 22rem. */
const CARD_WIDTH = 352;
/** The last turn's note: 18rem. */
const NOTE_WIDTH = 288;

/** The desktop pill's layouts: a plain row, `bars`' grid (both windows share its columns) and `line`'s equal columns, so the two bars compare. */
const DESKTOP_ROW = "hidden items-center gap-3 sm:inline-flex";
const DESKTOP_GRID =
  "hidden grid-cols-[repeat(4,auto)] items-center gap-x-[7px] gap-y-0.5 whitespace-nowrap text-left text-xs leading-none tabular-nums sm:inline-grid";
const DESKTOP_LINE = "hidden auto-cols-fr grid-flow-col gap-3.5 sm:inline-grid";

/** The visible page header row, else the shared fixed dock (created when missing). */
function headerParent(): HTMLElement {
  const header = Array.from(document.querySelectorAll<HTMLElement>(HEADER_ROW)).find((el) => el.getClientRects().length > 0);
  if (header !== undefined) return header;
  let dock = document.querySelector<HTMLElement>(`[${DOCK}]`);
  if (dock === null) {
    dock = document.createElement("div");
    dock.setAttribute(DOCK, "");
    Object.assign(dock.style, {
      position: "fixed",
      top: "max(8px, env(safe-area-inset-top))",
      right: "max(48px, calc(env(safe-area-inset-right) + 44px))",
      display: "flex",
      alignItems: "center",
      gap: "4px",
      pointerEvents: "auto",
      zIndex: "90",
    });
    document.body.append(dock);
  }
  return dock;
}

function releaseEmptyDock() {
  for (const dock of Array.from(document.querySelectorAll<HTMLElement>(`[${DOCK}]`))) if (dock.childElementCount === 0) dock.remove();
}

/** An element of this plugin's own that follows the header row. */
function useHeaderHost(enabled: boolean): HTMLElement | null {
  const pluginId = experimental_usePluginId();
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const target = document.createElement("div");
    target.dataset.bbPlugin = pluginId;
    target.dataset.bbPluginRoot = "";
    target.className = "usage-forecast-header";
    // The phone's header row passes no pointer events through.
    Object.assign(target.style, { position: "relative", pointerEvents: "auto", flex: "0 0 auto", display: "flex", alignItems: "center" });
    target.style.setProperty("-webkit-app-region", "no-drag");
    let frame = 0;
    const attach = () => {
      frame = 0;
      const parent = headerParent();
      if (target.parentElement === parent) return;
      if (parent.hasAttribute(DOCK)) parent.append(target);
      else parent.insertBefore(target, parent.lastElementChild);
      releaseEmptyDock();
    };
    const observer = new MutationObserver(() => {
      if (frame === 0) frame = requestAnimationFrame(attach);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("popstate", attach);
    attach();
    setHost(target);
    return () => {
      observer.disconnect();
      window.removeEventListener("popstate", attach);
      cancelAnimationFrame(frame);
      target.remove();
      releaseEmptyDock();
      setHost(null);
    };
  }, [enabled, pluginId]);
  return host;
}

/** One window: what it shows and says. */
interface Gauge {
  key: string;
  label: string;
  view: WindowView;
  /** The used percent, 0–100. */
  percent: number;
  /** The time left to the reset. */
  reset: string | null;
  title: string;
}

export function gauge(s: Strings, w: LimitWindow, now: number): Gauge {
  const view = windowView(w, now);
  const percent = limitPercent(s, clampPercent(w.usedPercent));
  const state = view.pace === null ? "" : `, ${s.paceStateName[view.pace]}`;
  const reset = w.resetsAt === null ? null : formatSpan(s, Math.max(0, w.resetsAt - now));
  return {
    key: w.label,
    label: shortWindowLabel(s, w.label, w.model),
    view,
    percent,
    reset,
    title: `${windowLabel(s, w.label, w.model)}: ${limitPercentText(s, w.usedPercent)}${state}${reset === null ? "" : `, ${formatResetIn(s, w.resetsAt, now)}`}`,
  };
}

/**
 * One window as a row of the pill's grid, in the limits card's order: label,
 * bar, percent, reset. The wrapper has no box of its own, so both windows
 * share the columns. No pace ticks: at this size they said nothing.
 */
function HeaderBarRow({ g }: { g: Gauge }) {
  return (
    <span className="contents" title={g.title} data-gauge={g.key} data-tone={g.view.tone}>
      <span className="font-semibold">{g.label}</span>
      <Bar percent={g.percent} tone={g.view.tone} className="h-1 w-11" />
      <Ink tone={g.view.tone} className="text-right font-semibold">
        {formatPercent(g.percent)}
      </Ink>
      <CompactReset reset={g.reset} />
    </span>
  );
}

/** One window of the single line: label, percent and reset in a row over a thin bar as wide as the row. */
function HeaderLineGauge({ g }: { g: Gauge }) {
  return (
    <span className="flex flex-col gap-[3px] whitespace-nowrap" title={g.title} data-gauge={g.key} data-tone={g.view.tone}>
      <span className="flex items-center gap-1.5">
        <span className="font-semibold">{g.label}</span>
        <Ink tone={g.view.tone} className="mr-auto font-semibold tabular-nums">
          {formatPercent(g.percent)}
        </Ink>
        <CompactReset reset={g.reset} />
      </span>
      <Bar percent={g.percent} tone={g.view.tone} className="h-[3px] w-full" />
    </span>
  );
}

/** One provider for `providers`: its worst window's percent and that window's reset. */
type ProviderGauge = Gauge & { providerId: string };

function providerGauge(s: Strings, p: ProviderLimits, now: number, nameOf: NameOf): ProviderGauge | null {
  const w = worstWindowOf(p.windows, now);
  if (w === null) return null;
  const g = gauge(s, w, now);
  return { ...g, providerId: p.providerId, title: `${nameOf(p.providerId)} · ${g.title}${keptNote(s, p, now)}` };
}

/** bb's record of an agent provider when it has artwork, else null. */
function useProviderArt(): (id: string) => { id: string; logoUrl?: string | null; icon?: { glyph: string } | null } | null {
  const { providers } = experimental_useProviders();
  return (id) => {
    const p = providers.find((x) => x.id === id);
    if (p === undefined || (!p.logoUrl && !p.icon)) return null;
    return { id: p.id, logoUrl: p.logoUrl, icon: p.icon };
  };
}

type ProviderArt = ReturnType<typeof useProviderArt>;

/** bb's icon of the provider, or a short label when bb has none. */
function ProviderMark({ id, artOf, className }: { id: string; artOf: ProviderArt; className: string }) {
  const s = useStrings();
  const art = artOf(id);
  const name = useProviderName()(id);
  if (art !== null) return <ProviderIcon providerKind="agent" provider={art} className={`${className} shrink-0`} aria-label={name} />;
  return (
    <span className="font-semibold" data-provider-label="">
      {Object.hasOwn(s.providerShort, id) ? s.providerShort[id]! : name.slice(0, 2).toUpperCase()}
    </span>
  );
}

/** `icon`: the provider's icon and one window's 5-hour percent in large type; a provider without that window shows its other one, named. */
function IconGauge({ g, providerId, artOf }: { g: Gauge; providerId: string; artOf: ProviderArt }) {
  const named = g.label !== shortWindowLabel(useStrings(), "Current session");
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" data-gauge={g.key} data-provider={providerId} data-tone={g.view.tone}>
      <ProviderMark id={providerId} artOf={artOf} className="size-[18px]" />
      {named ? <span className="font-semibold">{g.label}</span> : null}
      <Ink tone={g.view.tone} className="text-xl leading-none font-semibold tabular-nums">
        {formatPercent(g.percent)}
      </Ink>
    </span>
  );
}

function ProviderItem({ g, artOf }: { g: ProviderGauge; artOf: ProviderArt }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={g.title} data-provider={g.providerId} data-tone={g.view.tone}>
      <ProviderMark id={g.providerId} artOf={artOf} className="size-3.5" />
      <Ink tone={g.view.tone} className="font-semibold tabular-nums">
        {formatPercent(g.percent)}
      </Ink>
      {g.reset === null ? null : <span className="font-normal text-muted-foreground tabular-nums">{g.reset}</span>}
    </span>
  );
}

/** B5, below 40rem: the worst window's name over its percent, the percent in its tone. Narrower than a line of both, so the thread's title keeps its room. */
function PhoneWindow({ window: w, now }: { window: LimitWindow; now: number }) {
  const s = useStrings();
  const g = gauge(s, w, now);
  return (
    <span className="flex flex-col items-center gap-0.5 font-semibold whitespace-nowrap tabular-nums" data-phone="" data-tone={g.view.tone}>
      <span className="text-[11px] leading-none text-muted-foreground">{phoneWindowLabel(s, w.label)}</span>
      <Ink tone={g.view.tone}>{formatPercent(g.percent)}</Ink>
    </span>
  );
}

/** The app overlay; renders into the header: the limits by `headerShow`, the thread's cost by `apiCost`. */
export function HeaderLimits() {
  const style = useHeaderShow();
  const cost = useThreadCost(useBbContext().threadId);
  const host = useHeaderHost(style !== "off" || cost !== null);
  if (host === null) return null;
  return createPortal(
    <>
      {cost === null ? null : <ThreadCostText cost={cost} />}
      {style === "off" ? null : <HeaderPill style={style} />}
    </>,
    host,
  );
}

/** The open thread's cost beside the limits. Below 64rem the header has no room: the band's token line has it. */
function ThreadCostText({ cost }: { cost: ThreadCost }) {
  const s = useStrings();
  return (
    <span className="mr-2 hidden whitespace-nowrap text-[13px] text-muted-foreground tabular-nums leading-none lg:inline" title={threadCostTitle(s, cost)} data-testid="header-thread-cost">
      {hasLastTurn(cost) ? <LastTurnPopup cost={cost} /> : <ThreadCostFigure cost={cost} />}
    </span>
  );
}

function LastTurnPopup({ cost }: { cost: ThreadCost & { lastTurnUsd: number } }) {
  const s = useStrings();
  const popup = usePopup();
  return (
    <>
      <LastTurnButton cost={cost} open={popup.open} onClick={() => popup.setOpen(!popup.open)} buttonRef={popup.button} />
      {popup.open ? (
        <Popover anchor={popup.button.current} cardRef={popup.card} label={s.lastTurnLabel} width={NOTE_WIDTH} testId="last-turn-card" className="w-[min(18rem,calc(100vw-16px))] p-3">
          <LastTurnNote cost={cost} />
        </Popover>
      ) : null}
    </>
  );
}

/** A button's popup: a press outside both, or Escape, closes it. */
function usePopup() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!button.current?.contains(target) && !card.current?.contains(target)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return { open, setOpen, button, card };
}

export function HeaderPill({ style }: { style: Exclude<HeaderShow, "off"> }) {
  const s = useStrings();
  const { threadId } = useBbContext();
  const now = useNow();
  const hidden = useHiddenProviders();
  const snapshot = useSnapshot().data;
  const thread = useThreadState(threadId).data;
  const artOf = useProviderArt();
  const nameOf = useProviderName();
  const { open, setOpen, button, card } = usePopup();

  // The thread's own state only once it is the open thread's.
  const own = thread?.threadId === threadId ? thread : undefined;
  const view = headerView(s, snapshot, own, now, hidden);

  useEffect(() => setOpen(false), [threadId, setOpen]);

  const windows = view === null ? [] : [view.session, view.weekly].filter((w): w is LimitWindow => w !== null);
  const gauges = windows.map((w) => gauge(s, w, now));
  const providers =
    style === "providers" ? headerProviders(s, snapshot, own, now, hidden).flatMap((p) => providerGauge(s, p, now, nameOf) ?? []) : [];
  const empty = style === "providers" ? providers.length === 0 : gauges.length === 0;

  // The phone's window: the worst of what the desktop pill shows.
  const worst = worstWindowOf(style === "providers" ? providers.map((g) => g.view.window) : windows, now);
  // Two lines on a phone: 44 px wide with its border, and taller when the text is enlarged. `icon` and the dash keep the pill's own size.
  const phoneSize = style !== "icon" && worst !== null ? "max-sm:h-auto max-sm:min-h-8 max-sm:min-w-[44px] max-sm:px-[5px] max-sm:py-0.5" : "";

  // Always the 5-hour window: the sidebar ring and the composer's limits show the week.
  const lead = style === "icon" && view !== null ? (view.session ?? view.weekly) : null;
  const icon =
    view === null || lead === null ? null : (
      <IconGauge g={gauge(s, lead, now)} providerId={view.provider.providerId} artOf={artOf} />
    );

  const name = view === null ? null : nameOf(view.provider.providerId);
  const staleAt = view?.staleAt ?? null;
  // One provider's failed read on a host that answers; the host's or the pool's own note goes first.
  const kept = view === null || staleAt !== null ? "" : keptNote(s, view.provider, now);
  const label = empty
    ? `${s.indicatorLabel}: ${s.noLimitsData}`
    : style === "providers"
      ? providers.map((g) => g.title).join(" · ")
      : `${name} · ${gauges.map((g) => g.title).join(" · ")}${staleNote(s, staleAt, now)}${kept}`;

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`inline-flex h-8 cursor-pointer items-center justify-center gap-3 rounded-md px-2 text-[13px] leading-none sm:px-3 ${phoneSize} ${PHONE_EDGE_32} ${SURFACE} ${SURFACE_HOVER} focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring`}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="header-limits"
        data-style={style}
        data-data={empty ? "none" : staleAt === null && kept === "" ? "current" : "stale"}
        onClick={() => setOpen(!open)}
      >
        {/* Narrower than 40rem (a phone) the header has no room for the windows: B5, the worst one's name over its percent; `icon` fits. */}
        <span className="sm:hidden" data-testid="header-limits-phone">
          {icon ?? (worst === null ? <span className="text-muted-foreground">—</span> : <PhoneWindow window={worst} now={now} />)}
        </span>
        <span
          className={empty ? DESKTOP_ROW : style === "bars" ? DESKTOP_GRID : style === "line" ? DESKTOP_LINE : DESKTOP_ROW}
          data-testid="header-limits-desktop"
        >
          {empty ? <span className="text-muted-foreground">—</span> : null}
          {style === "icon"
            ? icon
            : style === "providers"
              ? providers.map((g) => <ProviderItem key={g.providerId} g={g} artOf={artOf} />)
              : gauges.map((g) => (style === "bars" ? <HeaderBarRow key={g.key} g={g} /> : <HeaderLineGauge key={g.key} g={g} />))}
        </span>
      </button>
      {open ? (
        <Popover anchor={button.current} cardRef={card} label={s.indicatorLabel} width={CARD_WIDTH} testId="header-limits-card" className="w-[min(22rem,calc(100vw-16px))]">
          <LimitsCard onNavigate={() => setOpen(false)} className="max-h-[min(24rem,70dvh)] overflow-y-auto overscroll-contain" />
        </Popover>
      ) : null}
    </>
  );
}

interface PopoverProps {
  anchor: HTMLElement | null;
  cardRef: React.RefObject<HTMLDivElement | null>;
  label: string;
  /** Its width in px, the same as in `className`. */
  width: number;
  testId: string;
  className: string;
  children: React.ReactNode;
}

/** A card fixed below its button and kept inside the viewport. It takes the focus when it opens: on the chosen host tab, else on itself. */
function Popover({ anchor, cardRef, label, width: wanted, testId, className, children }: PopoverProps) {
  const pluginId = experimental_usePluginId();
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  useLayoutEffect(() => {
    const update = () => {
      if (anchor === null) return;
      const r = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      // Under the button's right edge, moved left of it only as far as the card fits: its width, at most the viewport less 8px a side.
      const width = Math.min(wanted, vw - 16);
      setPlace({ top: Math.round(r.bottom + 6), right: Math.max(8, Math.min(Math.round(vw - r.right), vw - width - 8)) });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [anchor, wanted]);
  const placed = place !== null;
  useEffect(() => {
    if (!placed) return;
    const card = cardRef.current;
    (card?.querySelector<HTMLElement>("[role=tab][aria-selected=true]") ?? card)?.focus({ preventScroll: true });
  }, [placed, cardRef]);
  if (place === null) return null;
  return createPortal(
    <div
      ref={cardRef}
      data-bb-plugin={pluginId}
      data-bb-plugin-root=""
      role="dialog"
      tabIndex={-1}
      onKeyDown={loopTab}
      aria-label={label}
      data-testid={testId}
      className={`fixed z-[100] overflow-hidden rounded-lg shadow-lg outline-none ${SURFACE} ${className}`}
      style={{ top: place.top, right: place.right }}
    >
      {children}
    </div>,
    document.body,
  );
}
