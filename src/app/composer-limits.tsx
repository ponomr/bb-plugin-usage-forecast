// The thread provider's 5-hour and weekly windows at the composer, by the
// `composerLimits` setting: a tile of two bars or two rings beside the model
// picker. bb's official place for a composer action is by the microphone, so
// the action moves its own element to the end of the row's first group; when
// bb's markup is not as known (docs/host-facts.md, Composer) it stays by the
// microphone. Its own free width decides what the tile shows: it never takes
// room from the model's name. A folded composer on a phone has no such row:
// there a thin line over it shows the same windows and the context, unless the
// band is on. bb's composer is a plugin too, and its utility classes load after
// these and win over them: a class for one width only is `!important` here. A
// press on any of them opens one card, drawn by the banner: the row goes away
// when the composer folds, and the card must outlive it.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { experimental_usePluginId, useComposer } from "@get-bb/plugin-sdk/app";
import type { LimitWindow, ProviderLimits, ThreadState } from "../shared/contract";
import type { ComposerLimits } from "../shared/setting-enums";
import { formatPercent } from "../shared/thresholds";
import { WindowPercent } from "./banner-windows";
import { contextPercent, formatClock, formatResetAt, formatResetIn, phoneWindowLabel, shortWindowLabel, showsLeft, usedOfLimit, windowLabel } from "./format";
import { composerView, headerProviders, headerWindows, type ComposerView } from "./header-model";
import { gauge } from "./header-widget";
import { useBandShown, useComposerLimits, useComposerThreadId, useHiddenProviders, useNow, usePhone, useProviderName, useSnapshot, useStrings, useThreadState } from "./hooks";
import type { Strings } from "./i18n";
import { keptNote, staleNote } from "./indicator";
import { loopTab } from "./keys";
import { autoCompactOn, contextView, windowNote, windowView, type ContextView } from "./model";
import { Ring } from "./ring";
import { createStore } from "./store";
import { Bar, CONTROL_HOVER, ICON_BUTTON, Ink, PHONE_EDGE_32, SURFACE, Toned } from "./ui";
import { windowFigure } from "./window-figure";
import { cn } from "../../lib/utils";

type Shown = Exclude<ComposerLimits, "off">;
/** The card's width on a desktop. */
const CARD_WIDTH = 344;

/** The open card: the composer it belongs to and the control that opened it. */
const openCard = createStore<{ key: string; anchor: HTMLElement } | null>(null);

function useOpenCard(key: string) {
  const open = useSyncExternalStore(openCard.subscribe, openCard.get, openCard.get);
  return open?.key === key ? open : null;
}

interface Limits {
  /** The composer's thread; undefined while it loads. */
  state: ThreadState | undefined;
  /** Null while the limits or the thread load. */
  view: ComposerView | null;
  now: number;
}

function useLimits(): Limits {
  const s = useStrings();
  const threadId = useComposerThreadId();
  const now = useNow();
  const hidden = useHiddenProviders();
  const snapshot = useSnapshot().data;
  const data = useThreadState(threadId).data;
  const state = data?.threadId === threadId ? data : undefined;
  return { state, view: composerView(s, snapshot, state, now, hidden), now };
}

const ownWindows = (view: ComposerView | null): LimitWindow[] => [view?.own?.session, view?.own?.weekly].filter((w): w is LimitWindow => w != null);

/** What a control says: the provider, each window in words, the context when it shows one, and how old the numbers are. */
function controlLabel(s: Strings, name: string | null, view: ComposerView, now: number, context: string | null): string {
  const parts = [...ownWindows(view).map((w) => gauge(s, w, now).title), ...(context === null ? [] : [context])];
  const kept = view.own === null || view.staleSince !== null ? "" : keptNote(s, view.own.provider, now);
  return `${name === null ? "" : `${name} · `}${parts.join(" · ")}${staleNote(s, view.staleSince, now)}${kept}`;
}

/** The button of the tile and of the line; a press opens the card, another one closes it. */
function CardButton({ label, className, children, "data-testid": testId }: { label: string; className: string; children: ReactNode; "data-testid": string }) {
  const { key } = useComposer();
  const open = useOpenCard(key) !== null;
  return (
    <button
      type="button"
      className={cn("h-8 min-w-0 cursor-pointer items-center rounded-lg leading-none whitespace-nowrap tabular-nums focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring", CONTROL_HOVER, PHONE_EDGE_32, open && "bg-foreground/10", className)}
      aria-label={label}
      title={label}
      aria-expanded={open}
      aria-haspopup="dialog"
      data-testid={testId}
      // The press must not blur the editor: a phone's composer would fold and take the tile away before the click.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => openCard.set(open ? null : { key, anchor: e.currentTarget })}
    >
      {children}
    </button>
  );
}

// --- The tile ----------------------------------------------------------------

/** Two bars, a row per window; the bars shorten with the room and go below 80 px. */
function TileBars({ windows, now }: { windows: readonly LimitWindow[]; now: number }) {
  const s = useStrings();
  return (
    <span className="grid grid-cols-[auto_auto] items-center gap-x-1 text-[11px] leading-[13px] @min-[80px]:grid-cols-[auto_auto_auto]! @min-[92px]:gap-x-1.5!" data-style="bars">
      {windows.map((w) => {
        const { percent, tone } = windowFigure(s, w, now);
        return (
          <span key={w.label} className="contents" data-window={w.label} data-tone={tone}>
            <span className="text-left text-muted-foreground">{phoneWindowLabel(s, w.label)}</span>
            <Bar percent={percent ?? 0} tone={tone} className="hidden h-[5px] w-4 @min-[80px]:flex! @min-[92px]:w-6! @min-[114px]:w-10!" />
            <Ink tone={percent === null ? "muted" : tone} className="text-right font-medium">
              {percent === null ? "—" : formatPercent(percent)}
            </Ink>
          </span>
        );
      })}
    </span>
  );
}

/** Two rings with the percent inside. From 82 px (a phone) they are a little smaller to fit the labels; narrower there are no labels. */
function TileRings({ windows, now }: { windows: readonly LimitWindow[]; now: number }) {
  const s = useStrings();
  return (
    <span className="flex items-center gap-1 text-[10px] @min-[104px]:gap-1.5! @min-[104px]:text-[11px]! @min-[130px]:gap-3!" data-style="rings">
      {windows.map((w) => {
        const { percent, tone } = windowFigure(s, w, now);
        return (
          <span key={w.label} className="flex items-center gap-px @min-[104px]:gap-1!" data-window={w.label} data-tone={tone}>
            <span className="hidden text-muted-foreground @min-[82px]:inline!">{phoneWindowLabel(s, w.label)}</span>
            <Ring percent={percent} tone={tone} size={28} width={3} inside={11.5} className="size-6 @min-[82px]:size-[22px]! @min-[104px]:size-6! @min-[130px]:size-7!" />
          </span>
        );
      })}
    </span>
  );
}

/** Under 58 px of its own the tile is not there at all. */
const TILE = {
  bars: { Body: TileBars, padding: "px-1 @min-[114px]:px-2!" },
  rings: { Body: TileRings, padding: "px-0 @min-[104px]:px-1! @min-[130px]:px-2!" },
} satisfies Record<Shown, unknown>;

/** The composer action: the tile beside the model picker. */
export function ComposerTile() {
  const mode = useComposerLimits();
  return mode === "off" ? null : <Tile mode={mode} />;
}

function Tile({ mode }: { mode: Shown }) {
  const s = useStrings();
  const nameOf = useProviderName();
  const { view, now } = useLimits();
  const marker = useRef<HTMLSpanElement>(null);
  const host = useModelSideHost(marker);
  const windows = ownWindows(view);
  const { Body, padding } = TILE[mode];
  const button =
    view === null || view.own === null || windows.length === 0 ? null : (
      <CardButton label={controlLabel(s, nameOf(view.own.provider.providerId), view, now, null)} className={`hidden @min-[58px]:inline-flex! ${padding}`} data-testid="composer-limits">
        <Body windows={windows} now={now} />
      </CardButton>
    );
  return (
    <>
      <span ref={marker} hidden />
      {host === undefined || button === null ? null : host === null ? (
        // By the microphone nothing else sets the width the tile fits itself to.
        <span className="@container flex w-[min(7rem,24vw)] justify-end" data-place="microphone">
          {button}
        </span>
      ) : (
        createPortal(button, host)
      )}
    </>
  );
}

const ACTION_ROW = "[data-promptbox-action-row]";
const ACTION_GROUP = "[data-promptbox-standard-actions]";

/**
 * This plugin's own element at the end of the action row's first group ("+"
 * and the model picker), which takes only the width left free there. Null when
 * the row is not as known; undefined before the first look.
 */
function useModelSideHost(marker: React.RefObject<HTMLElement | null>): HTMLElement | null | undefined {
  const pluginId = experimental_usePluginId();
  const [host, setHost] = useState<HTMLElement | null | undefined>(undefined);
  useLayoutEffect(() => {
    const row = marker.current?.closest<HTMLElement>(ACTION_ROW) ?? null;
    if (row === null) {
      setHost(null);
      return;
    }
    const target = document.createElement("div");
    target.dataset.bbPlugin = pluginId;
    target.dataset.bbPluginRoot = "";
    target.className = "usage-forecast-composer";
    // `order` keeps it last when bb adds a control to the group later.
    Object.assign(target.style, { flex: "1 1 0", minWidth: "0", order: "1", display: "flex", alignItems: "center", containerType: "inline-size" });
    const attach = () => {
      const group = Array.from(row.querySelectorAll<HTMLElement>(ACTION_GROUP)).find((el) => !el.contains(marker.current)) ?? null;
      if (group === null) target.remove();
      else if (target.parentElement !== group) group.append(target);
      setHost(group === null ? null : target);
    };
    // bb can draw the group anew; the row itself lives as long as this action does.
    const observer = new MutationObserver(attach);
    observer.observe(row, { childList: true });
    attach();
    return () => {
      observer.disconnect();
      target.remove();
    };
  }, [marker, pluginId]);
  return host;
}

// --- The line over a folded composer -------------------------------------------

/** The composer banner: the phone's thin line, and the card whichever control opened it. */
export function ComposerLine() {
  const mode = useComposerLimits();
  return mode === "off" ? null : <LineAndCard mode={mode} />;
}

function LineAndCard({ mode }: { mode: Shown }) {
  const { key, layout } = useComposer();
  const limits = useLimits();
  const phone = usePhone();
  const band = useBandShown();
  const open = useOpenCard(key);
  const line = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      if (openCard.get()?.key === key) openCard.set(null);
    },
    [key],
  );
  const close = (refocus: boolean) => {
    openCard.set(null);
    if (!refocus || open === null) return;
    // The composer may have folded under the card: then the line stands for the tile.
    (open.anchor.isConnected ? open.anchor : line.current?.querySelector("button"))?.focus({ preventScroll: true });
  };
  return (
    <>
      {phone && layout === "compact" && !band ? (
        <div ref={line}>
          <Line mode={mode} limits={limits} />
        </div>
      ) : null}
      {open === null || limits.view === null ? null : <Card limits={{ ...limits, view: limits.view }} anchor={open.anchor} phone={phone} onClose={close} />}
    </>
  );
}

/** Where auto-compact acts in this thread, in percent of the working limit; undefined while it is off. */
const compactAt = (state: ThreadState | undefined) => (state !== undefined && autoCompactOn(state) ? state.autoCompact.effectiveThresholdPercent : undefined);

function Line({ mode, limits: { state, view, now } }: { mode: Shown; limits: Limits }) {
  const s = useStrings();
  const nameOf = useProviderName();
  const windows = ownWindows(view);
  const ctx = state?.context ? contextView(state.context) : null;
  if (view === null || (windows.length === 0 && ctx === null)) return null;
  const context = ctx === null ? null : `${s.context}: ${s.contextUsed(contextPercent(ctx.percent, ctx.estimated))}`;
  const name = view.own === null ? null : nameOf(view.own.provider.providerId);
  return (
    <CardButton label={controlLabel(s, name, view, now, context)} className="flex w-full gap-3 px-2.5 text-xs" data-testid="composer-line">
      {windows.map((w) => {
        const { percent, tone } = windowFigure(s, w, now);
        return (
          <span key={w.label} className={cn("flex items-center gap-1.5", mode === "bars" && "min-w-0 flex-1")} data-window={w.label} data-tone={tone}>
            {mode === "rings" ? <Ring percent={percent} tone={tone} size={16} width={3} /> : null}
            <span className="text-muted-foreground">{phoneWindowLabel(s, w.label)}</span>
            {mode === "bars" ? <Bar percent={percent ?? 0} tone={tone} className="h-[5px] max-w-11 min-w-2 flex-1" /> : null}
            <Ink tone={percent === null ? "muted" : tone} className="font-medium">
              {percent === null ? "—" : formatPercent(percent)}
            </Ink>
          </span>
        );
      })}
      {ctx === null ? null : <LineContext mode={mode} ctx={ctx} at={compactAt(state)} />}
    </CardButton>
  );
}

function LineContext({ mode, ctx, at }: { mode: Shown; ctx: ContextView; at: number | undefined }) {
  const s = useStrings();
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5" data-window="context" data-tone={ctx.tone}>
      {mode === "rings" ? <Ring percent={ctx.percent} tone="context" size={16} width={3} tick={at} /> : null}
      {/* In words: the limits beside it may show the share left. */}
      <span className="text-muted-foreground">{s.usedWord}</span>
      {mode === "bars" ? <Bar percent={ctx.percent} tone="context" even={at} className="h-[5px] w-[30px] max-[359px]:hidden!" /> : null}
      <Ink tone={ctx.tone} className="font-medium">
        {contextPercent(ctx.percent, ctx.estimated)}
      </Ink>
    </span>
  );
}

// --- The card --------------------------------------------------------------------

/**
 * The details: above the tile on a desktop, a sheet at the bottom of a phone.
 * It is not one of bb's composer popups: those give the focus back to the
 * editor, which would open the phone's keyboard.
 */
function Card({ limits: { state, view, now }, anchor, phone, onClose }: { limits: Limits & { view: ComposerView }; anchor: HTMLElement; phone: boolean; onClose: (refocus: boolean) => void }) {
  const s = useStrings();
  const nameOf = useProviderName();
  const pluginId = experimental_usePluginId();
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const update = () => {
      if (phone) return setPlace({});
      // The composer folded or was drawn anew: the card stays where it is.
      if (!anchor.isConnected) return;
      const r = anchor.getBoundingClientRect();
      setPlace({
        left: Math.max(8, Math.min(Math.round(r.left), window.innerWidth - CARD_WIDTH - 8)),
        bottom: Math.round(window.innerHeight - r.top + 6),
        maxHeight: Math.max(160, Math.round(r.top - 14)),
      });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [anchor, phone]);
  const placed = place !== null;
  useEffect(() => {
    if (placed) card.current?.focus({ preventScroll: true });
  }, [placed]);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!card.current?.contains(target) && !anchor.contains(target)) close.current(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current(true);
    };
    // On a phone the shade takes the press, so that it does not land on what is under it.
    if (!phone) document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [anchor, phone]);
  if (place === null) return null;

  const provider = view.own?.provider ?? null;
  const kept = provider === null || view.staleSince !== null ? "" : keptNote(s, provider, now);
  const ctx = state?.context ? contextView(state.context) : null;
  const at = compactAt(state);
  return createPortal(
    <div data-bb-plugin={pluginId} data-bb-plugin-root="">
      {phone ? <button type="button" tabIndex={-1} aria-label={s.close} className="fixed inset-0 z-[100] cursor-default bg-black/40" data-testid="composer-limits-shade" onClick={() => onClose(false)} /> : null}
      <div
        ref={card}
        role="dialog"
        aria-label={s.indicatorLabel}
        aria-modal={phone || undefined}
        tabIndex={-1}
        onKeyDown={loopTab}
        data-testid="composer-limits-card"
        className={cn(
          "fixed z-[101] flex flex-col gap-1.5 overflow-y-auto overscroll-contain shadow-lg outline-none tabular-nums",
          SURFACE,
          phone ? "inset-x-0 bottom-0 max-h-[80dvh] rounded-t-2xl px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm" : "w-[min(344px,calc(100vw-16px))] rounded-lg px-3 py-2.5 text-xs",
        )}
        style={place}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate font-semibold">
            {provider === null ? s.context : `${nameOf(provider.providerId)} · ${showsLeft(s) ? s.leftWord : s.usedWord}`}
          </span>
          <button type="button" className={`-mr-1 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md ${ICON_BUTTON} ${CONTROL_HOVER}`} aria-label={s.close} title={s.close} onClick={() => onClose(true)}>
            ✕
          </button>
        </div>
        {view.staleSince === null ? null : <Toned tone="amber">{s.hostStale(formatClock(s, view.staleSince, now))}</Toned>}
        {kept === "" ? null : <Toned tone="amber">{kept.replace(/^ · /, "")}</Toned>}
        {provider?.windows.map((w) => (
          <CardWindow key={`${w.label}:${w.model ?? ""}`} window={w} now={now} />
        ))}
        {ctx === null ? null : (
          <div className={provider === null ? "" : "border-t pt-1.5"} data-window="context">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">{s.context}</span>
              <Ink tone={ctx.tone} className="font-semibold">
                {s.contextUsed(contextPercent(ctx.percent, ctx.estimated))}
              </Ink>
            </div>
            <div className="text-muted-foreground">
              {usedOfLimit(ctx.usedTokens, ctx.limitTokens)}
              {at === undefined ? "" : ` · ${s.autoCompactAt(formatPercent(at))}`}
            </div>
          </div>
        )}
        {view.others.length === 0 ? null : (
          <div className="flex flex-col gap-1 border-t pt-1.5" data-testid="composer-limits-others">
            {view.others.map((p) => (
              <OtherProvider key={p.providerId} provider={p} now={now} />
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** A window: its label and percent, when it resets, and the forecast in words. */
function CardWindow({ window: w, now }: { window: LimitWindow; now: number }) {
  const s = useStrings();
  const { percent, tone } = windowFigure(s, w, now);
  const reset = formatResetIn(s, w.resetsAt, now);
  return (
    <div data-window={w.label}>
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 truncate font-medium">{windowLabel(s, w.label, w.model)}</span>
        <Ink tone={percent === null ? "muted" : tone} className="font-semibold">
          {percent === null ? "—" : formatPercent(percent)}
        </Ink>
        {reset === null ? null : (
          <span className="ml-auto text-right text-muted-foreground">
            {reset}
            {w.resetsAt !== null && w.resetsAt > now ? ` · ${formatResetAt(s, w.resetsAt, now)}` : ""}
          </span>
        )}
      </div>
      <div className="text-muted-foreground">{windowNote(s, windowView(w, now), now, false)}</div>
    </div>
  );
}

/** Another provider on one line: its two windows, or the ones it has when they are all models'. */
function OtherProvider({ provider, now }: { provider: ProviderLimits; now: number }) {
  const s = useStrings();
  const nameOf = useProviderName();
  const { session, weekly } = headerWindows(provider);
  const two = [session, weekly].filter((w): w is LimitWindow => w !== null);
  return (
    <div className="flex flex-wrap items-baseline gap-x-2.5" data-provider={provider.providerId} title={keptNote(s, provider, now).replace(/^ · /, "") || undefined}>
      <span className="min-w-0 flex-1 truncate">{nameOf(provider.providerId)}</span>
      {(two.length > 0 ? two : provider.windows).map((w) => (
        <span key={`${w.label}:${w.model ?? ""}`} className="whitespace-nowrap">
          <span className="text-muted-foreground">{shortWindowLabel(s, w.label, w.model)} </span>
          <WindowPercent view={windowView(w, now)} className="font-medium" />
        </span>
      ))}
    </div>
  );
}

/** The tile without a composer, for the settings page: the header's first provider; nothing to press. */
export function ComposerPreview({ mode }: { mode: Shown }) {
  const now = useNow();
  const provider = headerProviders(useStrings(), useSnapshot().data, undefined, now, useHiddenProviders())[0];
  if (provider === undefined) return null;
  const { session, weekly } = headerWindows(provider);
  const { Body } = TILE[mode];
  return (
    <div className="@container flex h-8 w-40 items-center" data-testid="composer-preview">
      <Body windows={[session, weekly].filter((w): w is LimitWindow => w !== null)} now={now} />
    </div>
  );
}
