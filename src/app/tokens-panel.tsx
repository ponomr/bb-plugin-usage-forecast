// The token view: a period switch, the period's total with its in/out and
// cache share, a heatmap of local days coloured by the day's leading agent,
// and a table per agent, for the home page widget. Data: RPC
// `tokenDays` (src/server/token-counter.ts); model: tokens-model.ts.

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { cn } from "../../lib/utils";
import { providerColors, type ProviderColor } from "../shared/provider-colors";
import { PROJECT_THREADS_MAX, type TokenProjects, type TokenProjectThreads, type TokenThreads } from "../shared/contract";
import { formatTokenCount } from "../shared/tokens";
import { providerName } from "./format";
import {
  errorText,
  projectPath,
  readStored,
  threadPath,
  useApiCostOff,
  useHiddenProviders,
  useNow,
  useProviderDirectory,
  useSettingsLoaded,
  useSnapshot,
  useStrings,
  useSubscriptionPrices,
  useTokenDays,
  useTokenMarks,
  type TokensAsked,
  useProjectThreads,
  useTokenProjects,
  useTokenThreads,
  writeStored,
} from "./hooks";
import type { Strings } from "./i18n";
import { choiceKeys } from "./keys";
import { createStore } from "./store";
import { readLast, rebaseDays, writeLast } from "./tokens-last";
import { useDark } from "./theme";
import {
  cachedPercent,
  DEFAULT_TOKEN_PERIOD,
  HEAT_WEEKS,
  heatMonths,
  heatShown,
  perPercent,
  payback,
  type PaybackRow,
  type CostGap,
  type PeriodCost,
  periodCost,
  subscriptionPrices,
  periodFrom,
  plansByProvider,
  TOKEN_PERIODS,
  tokensModel,
  type HeatCell,
  type TokenPeriod,
  type PerPercent,
  type TokenRow,
  currentWindows,
} from "./tokens-model";
import type { LimitsSnapshot } from "../shared/contract";
import { DAY_MS, HOUR_MS } from "../shared/windows";
import { formatUsd } from "../shared/costs";
import { MONTH_MS } from "../shared/subscription-prices";
import { CONTROL_HEIGHT, CONTROL_HOVER, ICON_BUTTON, tabClass, Toned } from "./ui";

/** The period the user picked last, for every token view on the page. */
const periodStore = createStore<TokenPeriod>(DEFAULT_TOKEN_PERIOD);

/** A choice kept per device under `key`; `fallback` until one is picked. */
function storedChoice<T extends string>(key: string, values: readonly T[], fallback: T) {
  const stored = readStored(key);
  const store = createStore<T>(values.find((v) => v === stored) ?? fallback);
  return {
    ...store,
    set(value: T) {
      writeStored(key, value);
      store.set(value);
    },
  };
}

/** How much the widget shows: the totals, the totals with the heatmap, or everything. */
type TokensView = "folded" | "medium" | "full";
const TOKENS_VIEWS: readonly TokensView[] = ["folded", "medium", "full"];
export const VIEW_KEY = "usage-forecast:tokensView";
const viewStore = storedChoice(VIEW_KEY, TOKENS_VIEWS, "full");

/** The top list shows threads or projects. */
type TopView = "threads" | "projects";
const TOP_VIEWS: readonly TopView[] = ["threads", "projects"];
export const TOP_VIEW_KEY = "usage-forecast:tokensTopView";
const topViewStore = storedChoice(TOP_VIEW_KEY, TOP_VIEWS, "threads");

/** What the top list counts: the panel's period, or each provider's current 5-hour or weekly limit window. */
type TopScope = "period" | "five" | "week";
const TOP_SCOPES: readonly TopScope[] = ["period", "five", "week"];
const SCOPE_MS: Record<Exclude<TopScope, "period">, number> = { five: 5 * HOUR_MS, week: 7 * DAY_MS };
export const TOP_SCOPE_KEY = "usage-forecast:tokensTopScope";
const topScopeStore = storedChoice(TOP_SCOPE_KEY, TOP_SCOPES, "period");

/** A row of choices, one picked: a single Tab stop, arrows move and pick. With `icon` the text is the button's name. */
function Choices<T extends string>({
  label,
  testId,
  values,
  value,
  pick,
  text,
  icon,
  className,
}: {
  label: string;
  testId: string;
  values: readonly T[];
  value: T;
  pick: (value: T) => void;
  text: (value: T) => string;
  icon?: (value: T) => ReactNode;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex gap-1", className)} data-testid={testId} onKeyDown={choiceKeys}>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value}
          tabIndex={v === value ? 0 : -1}
          aria-label={icon && text(v)}
          title={icon && text(v)}
          data-choice={v}
          className={cn(tabClass(v === value), icon && "inline-grid h-6 w-7 place-items-center px-0 max-md:pointer-coarse:h-9 max-md:pointer-coarse:w-9")}
          onClick={() => pick(v)}
        >
          {icon ? icon(v) : text(v)}
        </button>
      ))}
    </div>
  );
}

/** A muted text button with a chevron that turns when open. */
function ToggleButton({ open, label, testId, onClick, className }: { open: boolean; label: string; testId: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground hover:text-foreground", CONTROL_HEIGHT, CONTROL_HOVER, className)}
      data-testid={testId}
      onClick={onClick}
    >
      {label}
      <span aria-hidden className={cn("text-[10px] transition-transform", open && "rotate-180")}>
        ▾
      </span>
    </button>
  );
}

/** Each view drawn as its blocks: `[x, y, width, height]` in a 16-unit box. */
const VIEW_BLOCKS: Record<TokensView, readonly (readonly [number, number, number, number])[]> = {
  folded: [[2, 6, 12, 4]],
  medium: [[2, 2.5, 12, 4], [2, 9.5, 12, 4]],
  full: [[2, 2, 12, 3.5], [2, 8.5, 5, 5.5], [9, 8.5, 5, 5.5]],
};

function ViewIcon({ view }: { view: TokensView }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.5}>
      {VIEW_BLOCKS[view].map(([x, y, width, height]) => (
        <rect key={`${x} ${y}`} x={x} y={y} width={width} height={height} rx={1} />
      ))}
    </svg>
  );
}

/** The heatmap's cell and its gap, px. */
const CELL = 16;
const GAP = 3;
/** The room beside the grid for the pointed day's figures, px: the space between them and «Claude Code 94%» in a monospaced theme font. */
const DAY_ROOM = 16 + 116;
/** How much of the provider's colour each level mixes into the empty cell's colour. */
const LEVEL_MIX = [0, 30, 50, 75, 100] as const;
const LEVELS = [0, 1, 2, 3, 4] as const;

/** Mixed into the empty cell's colour rather than made transparent: a faint day stays its hue in the dark theme. */
const levelColor = (hex: string, level: HeatCell["level"]) => `color-mix(in oklab, ${hex} ${LEVEL_MIX[level]}%, var(--muted))`;

/** The number of week columns that fit the element's width beside the day's figures; all of them before the first measure (and in tests). */
function useWeeksThatFit() {
  const ref = useRef<HTMLDivElement>(null);
  const [weeks, setWeeks] = useState(HEAT_WEEKS);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const measure = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) setWeeks(Math.floor((width - DAY_ROOM + GAP) / (CELL + GAP)));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, weeks };
}

const fmt = (s: Strings, n: number) => formatTokenCount(n, s.lang);
const percent = (p: number | null) => (p === null ? null : `${p}%`);

/** "16 Dec" for the heatmap's label; `long` ("16 December") inside a sentence, where a short month's dot would clash. */
function dayText(s: Strings, at: number, long = false): string {
  return new Intl.DateTimeFormat(s.locale, { day: "numeric", month: long ? "long" : "short" }).format(at);
}

function Dot({ color, dark }: { color: ProviderColor | undefined; dark: boolean }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ backgroundColor: color === undefined ? "currentColor" : dark ? color.dark : color.light }}
    />
  );
}

/** Why a provider's cost is not whole, in a sentence or two. */
function costGapText(s: Strings, g: CostGap): string {
  if (g.pending !== null) return (g.none ? s.costGap.none : s.costGap.pending)(fmt(s, g.pending));
  const parts = [g.from === null ? null : s.costGap[g.from.of](dayText(s, g.from.at, true)), g.waits && g.missed ? s.costGap.mixed : g.waits ? s.costGap.waits : g.missed ? s.costGap.missed : null];
  return parts.filter((p) => p !== null).join(" ");
}

/** A line per reason with the providers it holds for: "Claude Code, Codex · Costs are counted only from 27 December." */
function CostGaps({ s, gaps, nameOf }: { s: Strings; gaps: readonly CostGap[]; nameOf: (id: string) => string }) {
  const byText = new Map<string, string[]>();
  for (const g of gaps) byText.set(costGapText(s, g), [...(byText.get(costGapText(s, g)) ?? []), nameOf(g.providerId)]);
  return (
    <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground text-xs" data-testid="cost-gaps">
      {[...byText].map(([text, names]) => (
        <li key={text}>
          <span className="font-medium">{names.join(", ")}</span> · {text}
        </li>
      ))}
    </ul>
  );
}

/** The period's sum and what it is; with gaps it is named a part, and without any sum only that is said. */
function CostSum({ s, cost, className }: { s: Strings; cost: PeriodCost; className: string }) {
  const part = cost.gaps.length > 0;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" title={s.tokensCostTitle} data-testid="token-cost" data-part={part ? "" : undefined}>
      {cost.usd > 0 ? <strong className={cn("shrink-0 font-semibold text-foreground", className)}>≈ {formatUsd(cost.usd)}</strong> : null}{" "}
      {part ? (
        <Toned tone="amber" className="text-xs">
          {cost.usd > 0 ? s.tokensCostPart : s.tokensCostNone}
        </Toned>
      ) : (
        <span className="text-xs">{s.tokensCost(null)}</span>
      )}
    </span>
  );
}

/** The subscription's part for the compared time: «$12», «$5»; cents stay below that, where whole dollars would not match the ratio beside them. */
const shareUsd = (usd: number) => (usd >= 4.5 && usd < 10 ? `$${Math.round(usd)}` : formatUsd(usd));

/** A month over the heatmap: "Dec", «дек». Three letters: Russian short names have four and a dot in some months. */
const monthText = (s: Strings, at: number) => new Intl.DateTimeFormat(s.locale, { month: "short" }).format(at).slice(0, 3);

/** A day in words, a line each: "14 Dec", "212M", "≈ $38", "210M in", "2M out", "Claude Code 98%". */
function dayParts(s: Strings, day: HeatCell, nameOf: (id: string) => string): string[] {
  const parts =
    day.all <= 0
      ? [day.noData ? s.tokensNoDayData : s.tokensDayEmpty]
      : [
          fmt(s, day.all),
          day.usd === null ? null : `≈ ${formatUsd(day.usd)}`,
          day.usd !== null && day.usdPart ? s.costPart : null,
          ...(day.out === null ? [] : [s.tokensIn(fmt(s, day.all - day.out)), s.tokensOut(fmt(s, day.out))]),
          day.top === null ? null : `${nameOf(day.top)} ${Math.round(day.topShare * 100)}%`,
        ];
  return [dayText(s, day.start), ...parts].filter((p) => p !== null);
}

function Heatmap({
  s,
  cells,
  colors,
  dark,
  nameOf,
}: {
  s: Strings;
  cells: readonly HeatCell[];
  colors: Map<string, ProviderColor>;
  dark: boolean;
  nameOf: (id: string) => string;
}) {
  const { ref, weeks: fit } = useWeeksThatFit();
  const shown = heatShown(cells, fit);
  const weeks = Math.ceil(shown.length / 7);
  // The pointed day by its start: the columns shown change with the width.
  const [pointed, setPointed] = useState<number | null>(null);
  const focus = shown.find((c) => c.start === pointed) ?? shown.at(-1);
  const point = (e: PointerEvent) => {
    const index = (e.target as HTMLElement).dataset.index;
    if (index !== undefined) setPointed(shown[Number(index)]!.start);
  };
  const hexOf = (id: string | null) => {
    const color = id === null ? undefined : colors.get(id);
    return color === undefined ? null : dark ? color.dark : color.light;
  };
  const day = focus === undefined ? [] : dayParts(s, focus, nameOf);
  // The scale is drawn in the colour of the last day that has one.
  const scaleHex = hexOf(shown.map((c) => c.top).filter((top) => top !== null).at(-1) ?? null);
  const columns = `repeat(${weeks}, ${CELL}px)`;
  return (
    <div ref={ref} className="flex w-full flex-col gap-1.5">
      <span className="font-semibold">{s.tokensDaily}</span>
      <div className="flex gap-4">
        <div className="flex shrink-0 flex-col gap-1">
          <div aria-hidden className="grid text-[11px] text-muted-foreground leading-[14px]" style={{ gridTemplateColumns: columns, columnGap: GAP }} data-testid="heat-months">
            {heatMonths(shown).map((m) => (
              // Wider than its column: it runs over the next ones, which have no name.
              <span key={m.day} className="w-0 whitespace-nowrap" style={{ gridColumnStart: m.week + 1 }}>
                {monthText(s, m.day)}
              </span>
            ))}
          </div>
          {/* A picture of the table below: the pointer picks the day named beside it; that day is its text. */}
          <div
            role="img"
            aria-label={`${s.tokensDaily}: ${day.join(" · ")}`}
            className="grid"
            style={{ gridTemplateColumns: columns, gridTemplateRows: `repeat(7, ${CELL}px)`, gridAutoFlow: "column", gap: GAP }}
            onPointerDown={point}
            onPointerMove={point}
            // A lifted finger leaves too: its day stays, so a tap can be read.
            onPointerLeave={(e) => {
              if (e.pointerType !== "touch") setPointed(null);
            }}
            data-testid="heatmap"
            data-weeks={weeks}
          >
            {shown.map((cell, i) => {
              const hex = hexOf(cell.top);
              return (
                <span
                  key={cell.start}
                  className={cn("rounded-[2px]", hex === null && (cell.noData ? "bg-muted/40" : "bg-muted"), pointed === cell.start && "ring-1 ring-foreground")}
                  style={hex === null ? undefined : { backgroundColor: levelColor(hex, cell.level) }}
                  data-index={i}
                  data-level={cell.level}
                  data-top={cell.top ?? ""}
                />
              );
            })}
          </div>
        </div>
        <div
          className="wrap-anywhere mt-4 flex min-w-0 flex-col gap-0.5 text-muted-foreground text-xs tabular-nums"
          title={focus !== undefined && focus.usd !== null ? s.tokensCostTitle : undefined}
          data-testid="heat-label"
        >
          {day.map((part, i) => (
            <span key={part} className={i === 1 && focus!.all > 0 ? "font-semibold text-[15px] text-foreground leading-5" : undefined}>
              {part}
            </span>
          ))}
        </div>
      </div>
      {scaleHex === null ? null : (
        <div aria-hidden className="flex items-center gap-1 text-[11px] text-muted-foreground" data-testid="heat-scale">
          {s.tokensScale.less}
          {LEVELS.map((level) => (
            <span key={level} className="size-[11px] rounded-[2px]" style={{ backgroundColor: levelColor(scaleHex, level) }} />
          ))}
          {s.tokensScale.more}
        </div>
      )}
    </div>
  );
}

function AgentTable({
  s,
  rows,
  period,
  colors,
  dark,
  nameOf,
}: {
  s: Strings;
  rows: readonly TokenRow[];
  period: TokenPeriod;
  colors: Map<string, ProviderColor>;
  dark: boolean;
  nameOf: (id: string) => string;
}) {
  // A narrow card follows the period switch. Wider cards can compare periods side by side.
  const columns: readonly TokenPeriod[] = ["today", "d7", "d30", "all"];
  const cell = "wrap-anywhere py-0.5 pl-2 text-right tabular-nums @[36rem]:pl-3";
  const otherPeriod = "hidden @[36rem]:table-cell";
  return (
    <table className="w-full table-fixed border-collapse text-xs @[36rem]:table-auto @[36rem]:text-sm" data-testid="token-table">
      <thead>
        <tr className="text-muted-foreground">
          <th scope="col" className="py-0.5 text-left font-normal">{s.tokensColumns.agent}</th>
          {columns.map((c) => (
            <th key={c} scope="col" className={cn(cell, "font-normal", c === period ? "w-[23%] text-foreground @[36rem]:w-auto" : otherPeriod)}>
              {s.tokenPeriod[c]}
            </th>
          ))}
          <th scope="col" className={cn(cell, "w-[17%] font-normal @[36rem]:w-auto")}>{s.tokensColumns.cache}</th>
          <th scope="col" className={cn(cell, "w-[24%] font-normal @[36rem]:w-auto")}>{s.tokensColumns.plan}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.providerId} data-provider={row.providerId}>
            <td className="py-0.5">
              <span className="inline-flex max-w-full items-baseline gap-1.5">
                <Dot color={colors.get(row.providerId)} dark={dark} />
                <span className="min-w-0 wrap-anywhere">{nameOf(row.providerId)}</span>
              </span>
            </td>
            {columns.map((c) => (
              <td key={c} className={cn(cell, c === period ? "font-semibold" : otherPeriod)}>
                {fmt(s, row.periods[c].all)}
              </td>
            ))}
            <td className={cn(cell, "text-muted-foreground")}>{percent(cachedPercent(row.sums)) ?? "—"}</td>
            <td className={cn(cell, "text-muted-foreground")}>{row.plans.join(", ") || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "Fri 14:00": when a weekly window began. */
function startText(s: Strings, at: number): string {
  return new Intl.DateTimeFormat(s.locale, { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(at);
}

/** "1% ≈ $6.94 · 82% left ≈ $569 · 1% ≈ 650k new tokens"; without a price the tokens lead. */
function perPercentText(s: Strings, r: PerPercent): string {
  const tokens = s.tokensNew(fmt(s, r.workPerPercent));
  const text =
    r.usdPerPercent === null
      ? s.tokensPerPercent(tokens, r.leftPercent, fmt(s, r.workPerPercent * r.leftPercent))
      : `${s.tokensPerPercent(formatUsd(r.usdPerPercent), r.leftPercent, formatUsd(r.usdPerPercent * r.leftPercent))} · 1% ≈ ${tokens}`;
  return r.rough ? `${text} · ${s.tokensRough}` : text;
}

/** Per provider: what one percent of its weekly window is worth, and what is left. */
function PerPercentLines({
  s,
  rows,
  colors,
  dark,
  nameOf,
}: {
  s: Strings;
  rows: readonly PerPercent[];
  colors: Map<string, ProviderColor>;
  dark: boolean;
  nameOf: (id: string) => string;
}) {
  return (
    <div className="flex flex-col gap-1 border-border border-t pt-3" data-testid="per-percent">
      <span className="font-semibold">{s.tokensPerPercentHeading}</span>
      {rows.map((r) => (
        <span
          key={r.providerId}
          className="flex items-baseline gap-1.5 tabular-nums"
          data-provider={r.providerId}
          title={s.tokensPerPercentTitle(fmt(s, r.tokens), fmt(s, r.work), r.usedPercent, startText(s, r.start), r.usdPerPercent !== null, r.rough)}
        >
          <Dot color={colors.get(r.providerId)} dark={dark} />
          <span className="shrink-0">{nameOf(r.providerId)}</span>
          <span className="min-w-0 text-muted-foreground">{perPercentText(s, r)}</span>
        </span>
      ))}
    </div>
  );
}

const TOP_THREADS = 5;
/** Asked for: room for the open list after hidden providers drop out. */
const TOP_THREADS_ASKED = 20;
const TOP_THREADS_OPEN = 10;

/** Opens a link in the web app's router; a modified or middle click keeps the browser's own behaviour. */
function routerClick(open: () => void) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    open();
  };
}

/** A row's share of the period, as a whole percent. */
function shareText(all: number, total: number): string {
  return total > 0 ? `${Math.min(100, Math.round((all / total) * 100))}%` : "";
}

/**
 * The top list: the threads or projects with the most tokens, switched in its
 * heading, over the panel's period or each provider's current limit window.
 */
function TopList({
  s,
  from,
  period,
  total: periodTotal,
  hidden,
  snapshot,
  now,
  colors,
  dark,
}: {
  s: Strings;
  from: number | null;
  period: TokenPeriod;
  total: number;
  hidden: readonly string[];
  snapshot: LimitsSnapshot | undefined;
  now: number;
  colors: Map<string, ProviderColor>;
  dark: boolean;
}) {
  const view = useSyncExternalStore(topViewStore.subscribe, topViewStore.get, topViewStore.get);
  const scope = useSyncExternalStore(topScopeStore.subscribe, topScopeStore.get, topScopeStore.get);
  // The RPC query is keyed by its input's value, so a new object with the same starts asks nothing new.
  const starts = scope === "period" ? [] : currentWindows(snapshot, hidden, now, SCOPE_MS[scope]);
  const windows = scope === "period" ? undefined : Object.fromEntries(starts.map((w) => [w.providerId, w.start]));
  // A new period or scope asks again; the last answer stays shown meanwhile, so the switch does not vanish.
  const asked: TokensAsked = { from, ...(windows === undefined ? {} : { windows }), ...(hidden.length === 0 ? {} : { hidden: [...hidden] }) };
  const threads = useLast(useTokenThreads(asked, TOP_THREADS_ASKED).data);
  const projects = useTokenProjects(asked, view === "projects");
  const lastProjects = useLast(projects.data);
  const [open, setOpen] = useState(false);
  const [openedProject, setOpenedProject] = useState<string | null | undefined>(undefined);
  // Each view stands on its own answer: a project may hold only threads below the top ones.
  const answer = view === "threads" ? threads : (projects.data ?? lastProjects ?? threads);
  if (answer === undefined) return null;
  // A window scope with no provider reporting that window lists nothing.
  const noWindow = scope !== "period" && starts.length === 0;
  const threadRows = noWindow ? [] : (threads?.threads ?? []).filter((t) => !hidden.includes(t.providerId)).slice(0, TOP_THREADS_OPEN);
  const projectRows = noWindow ? [] : visibleProjects(projects.data, hidden);
  const rowCount = view === "threads" ? threadRows.length : projectRows.length;
  // Until the projects are read, or when they could not be, their view is not known to be empty.
  const empty = rowCount === 0 && (view === "threads" || projects.data !== undefined || noWindow);
  // No counted thread in the period: nothing to list in either view. A window
  // scope keeps its switch, so the user can go back.
  if (empty && scope === "period") return null;
  // Shares are of the period's total; a window has no such total here.
  const total = scope === "period" ? periodTotal : 0;
  const earliest = starts.length === 0 ? null : Math.min(...starts.map((w) => w.start));
  const partial =
    scope === "period"
      ? from !== null && answer.daysSince !== null && answer.daysSince > from
      : earliest !== null && answer.hoursSince != null && answer.hoursSince > earliest;
  const body =
    empty ? (
      <span className="text-muted-foreground">{noWindow ? s.tokensNoWindow : s.tokensWindowEmpty}</span>
    ) : view === "threads" ? (
      <ThreadRows s={s} rows={open ? threadRows : threadRows.slice(0, TOP_THREADS)} total={total} colors={colors} dark={dark} />
    ) : projects.error !== null ? (
      <Toned tone="red">{s.tokensProjectsError}</Toned>
    ) : projects.data === undefined ? null : (
      <ProjectRows
        s={s}
        rows={open ? projectRows : projectRows.slice(0, TOP_THREADS)}
        total={total}
        asked={asked}
        askedKey={`${scope}:${period}`}
        opened={openedProject}
        setOpened={setOpenedProject}
        colors={colors}
        dark={dark}
      />
    );
  const more = rowCount - TOP_THREADS;
  return (
    <div className="flex flex-col gap-1 border-border border-t pt-2" data-testid="top-threads" data-view={view}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{s.tokensTop}</span>
        <Choices label={s.tokensTopViewLabel} testId="top-view" values={TOP_VIEWS} value={view} pick={topViewStore.set} text={(v) => s.tokensTopView[v]} />
      </div>
      <Choices
        label={s.tokensTopScopeLabel}
        testId="top-scope"
        values={TOP_SCOPES}
        value={scope}
        pick={topScopeStore.set}
        text={(v) => (v === "period" ? s.tokenPeriod[period] : s.tokensTopScope[v])}
        className="flex-wrap"
      />
      {body}
      {more > 0 ? (
        <div>
          <ToggleButton open={open} label={s.tokensThreadsToggle(open, more)} testId="top-threads-toggle" onClick={() => setOpen(!open)} className="-ml-1.5" />
        </div>
      ) : null}
      {partial ? (
        <span className="text-muted-foreground text-xs">
          {scope === "period" ? s.tokensThreadsFrom(dayText(s, answer.daysSince!, true)) : s.tokensWindowFrom(dayText(s, answer.hoursSince!, true))}
        </span>
      ) : null}
    </div>
  );
}

/** The last value that was there: a new period or scope asks again, and the switch does not vanish meanwhile. */
function useLast<T>(value: T | undefined): T | undefined {
  const last = useRef(value);
  if (value !== undefined) last.current = value;
  return value ?? last.current;
}

type ThreadRow = Omit<TokenThreads["threads"][number], "updatedAt"> & Partial<Pick<TokenProjectThreads["threads"][number], "automated" | "listed">>;

/** The threads, each a link to the thread (unless bb no longer lists it) with its share of the period. */
function ThreadRows({
  s,
  rows,
  total,
  colors,
  dark,
}: {
  s: Strings;
  rows: readonly ThreadRow[];
  total: number;
  colors: Map<string, ProviderColor>;
  dark: boolean;
}) {
  const navigate = useBbNavigate();
  return rows.map((t) => (
    <div key={t.threadId} className="flex items-center gap-1.5 tabular-nums" data-thread={t.threadId}>
      <Dot color={colors.get(t.providerId)} dark={dark} />
      {t.listed === false ? (
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{t.title ?? s.tokensUnlistedThread}</span>
      ) : (
        <a href={threadPath(t.threadId)} className="min-w-0 flex-1 truncate hover:underline" onClick={routerClick(() => navigate.toThread(t.threadId))}>
          {t.title ?? s.tokensUntitled}
        </a>
      )}
      {t.automated ? <span className="shrink-0 text-muted-foreground text-xs">{s.tokensAutomated}</span> : null}
      {t.runs !== undefined ? (
        <span className="shrink-0 text-muted-foreground" title={s.tokensRunsTitle(t.runs)}>
          ×{t.runs}
        </span>
      ) : null}
      <span className="shrink-0" title={t.estimated ? s.tokensEstimated : undefined}>
        {t.estimated ? "≈" : ""}
        {fmt(s, t.all)}
      </span>
      {t.cost !== undefined ? (
        <span className="shrink-0 text-muted-foreground" title={s.tokensCostTitle} data-testid="thread-cost">
          {formatUsd(t.cost)}
        </span>
      ) : null}
      <span className="w-12 shrink-0 text-right text-muted-foreground">{shareText(t.all, total)}</span>
    </div>
  ));
}

interface ProjectRow {
  projectId: string | null;
  name: string | null;
  personal: boolean;
  all: number;
  estimated: boolean;
  threads: number;
}

/** The projects without the hidden providers' tokens, most first, at most the open list's length. */
function visibleProjects(data: TokenProjects | undefined, hidden: readonly string[]): ProjectRow[] {
  if (data === undefined) return [];
  return data.projects
    .map((p) => {
      const shown = p.providers.filter((x) => !hidden.includes(x.providerId));
      return {
        projectId: p.projectId,
        name: p.name,
        personal: p.personal,
        all: shown.reduce((sum, x) => sum + x.all, 0),
        estimated: shown.some((x) => x.estimated),
        threads: shown.reduce((sum, x) => sum + x.threads, 0),
      };
    })
    .filter((p) => p.all > 0)
    .sort((a, b) => b.all - a.all)
    .slice(0, TOP_THREADS_OPEN);
}

/** Shown of an open project before its button. */
const PROJECT_THREADS = 5;

/**
 * The projects, each with a bar against the first, its tokens, share of the
 * period and thread count. The name leads to the project; the button at the
 * end opens its threads under the row, one project at a time.
 */
function ProjectRows({
  s,
  rows,
  total,
  asked,
  askedKey,
  opened,
  setOpened,
  colors,
  dark,
}: {
  s: Strings;
  rows: readonly ProjectRow[];
  total: number;
  asked: TokensAsked;
  /** The period or window in `asked`: another one starts the open list anew. */
  askedKey: string;
  /** The open project; null is one too, the threads bb no longer lists. */
  opened: string | null | undefined;
  setOpened: (projectId: string | null | undefined) => void;
  colors: Map<string, ProviderColor>;
  dark: boolean;
}) {
  const navigate = useBbNavigate();
  const id = useId();
  const max = rows[0]?.all ?? 0;
  return rows.map((p) => {
    const named = p.projectId !== null && !p.personal && p.name !== null;
    const label = p.projectId === null ? s.tokensUnlistedThreads : p.personal ? s.tokensNoProject : (p.name ?? s.tokensUnlistedProject);
    const open = opened === p.projectId;
    const listId = `${id}-${p.projectId ?? ""}`;
    return (
      <Fragment key={p.projectId ?? ""}>
        <div className="flex items-center gap-1.5 tabular-nums" data-project={p.projectId ?? ""}>
          {named ? (
            <a href={projectPath(p.projectId!)} className="w-60 min-w-0 max-w-[45%] shrink truncate hover:underline" onClick={routerClick(() => navigate.toProject(p.projectId!))}>
              {label}
            </a>
          ) : (
            <span className="w-60 min-w-0 max-w-[45%] shrink truncate text-muted-foreground">{label}</span>
          )}
          <span aria-hidden className="flex h-[7px] min-w-6 flex-1 overflow-hidden rounded-full bg-foreground/10">
            <span className="h-full rounded-full bg-muted-foreground/60" style={{ width: `${max > 0 ? (p.all / max) * 100 : 0}%` }} />
          </span>
          <span className="shrink-0" title={p.estimated ? s.tokensEstimated : undefined}>
            {p.estimated ? "≈" : ""}
            {fmt(s, p.all)}
          </span>
          <span className="w-12 shrink-0 text-right text-muted-foreground">{shareText(p.all, total)}</span>
          <span className="min-w-14 shrink-0 whitespace-nowrap text-right text-muted-foreground max-sm:hidden" title={s.tokensProjectThreadsTitle(p.threads)}>
            {s.tokensProjectThreads(p.threads)}
          </span>
          <button
            type="button"
            className={cn("inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring", ICON_BUTTON, CONTROL_HOVER)}
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-label={s.tokensProjectOpen(open, label)}
            title={s.tokensProjectOpen(open, label)}
            data-testid="project-toggle"
            onClick={() => setOpened(open ? undefined : p.projectId)}
          >
            <span aria-hidden>{open ? "▾" : "▸"}</span>
          </button>
        </div>
        {open ? (
          <div id={listId} className="mb-1 ml-1 flex flex-col gap-1 border-border border-l pl-3" data-testid="project-threads">
            <ProjectThreads key={askedKey} s={s} projectId={p.projectId} asked={asked} total={total} colors={colors} dark={dark} />
          </div>
        ) : null}
      </Fragment>
    );
  });
}

/** One project's threads, five at first; the button opens the rest in place. */
function ProjectThreads({
  s,
  projectId,
  asked,
  total,
  colors,
  dark,
}: {
  s: Strings;
  projectId: string | null;
  asked: TokensAsked;
  total: number;
  colors: Map<string, ProviderColor>;
  dark: boolean;
}) {
  const [open, setOpen] = useState(false);
  const query = useProjectThreads(asked, projectId, open ? PROJECT_THREADS_MAX : PROJECT_THREADS);
  const data = useLast(query.data);
  if (data === undefined) {
    return query.error === null ? <span className="text-muted-foreground">{s.tokensProjectLoading}</span> : <Toned tone="red">{s.tokensProjectThreadsError}</Toned>;
  }
  const rows = open ? data.threads : data.threads.slice(0, PROJECT_THREADS);
  const rest = data.all - data.threads.slice(0, PROJECT_THREADS).reduce((sum, t) => sum + t.all, 0);
  // While the longer list loads, the five stay.
  const whole = query.data !== undefined && open;
  return (
    <>
      <ThreadRows s={s} rows={rows} total={total} colors={colors} dark={dark} />
      {whole && rows.length < data.count ? <span className="text-muted-foreground text-xs">{s.tokensProjectCut(rows.length, data.count)}</span> : null}
      {data.count > PROJECT_THREADS ? (
        <div>
          <ToggleButton
            open={open}
            label={s.tokensProjectMore(open, data.count - PROJECT_THREADS, fmt(s, rest))}
            testId="project-threads-toggle"
            onClick={() => setOpen(!open)}
            className="-ml-1.5"
          />
        </div>
      ) : null}
    </>
  );
}

export function TokensPanel() {
  const s = useStrings();
  const dark = useDark();
  const loaded = useSettingsLoaded();
  const hiddenNow = useHiddenProviders();
  const pricesNow = useSubscriptionPrices();
  const costOff = useApiCostOff();
  // What the widget showed last stands in for each part until it arrives.
  const [last] = useState(readLast);
  const hidden = loaded || last === null ? hiddenNow : last.hidden;
  const prices = loaded || last === null ? pricesNow : last.prices;
  const period = useSyncExternalStore(periodStore.subscribe, periodStore.get, periodStore.get);
  const view = useSyncExternalStore(viewStore.subscribe, viewStore.get, viewStore.get);
  const { query, bounds } = useTokenDays();
  const snapshot = useSnapshot().data;
  const directory = useProviderDirectory();
  const lastData = useMemo(() => (last === null ? undefined : rebaseDays(last.data, last.bounds, bounds)), [last, bounds]);
  const data = query.data ?? (query.error ? undefined : lastData);
  const planSource = snapshot ?? last?.snapshot;
  useEffect(() => {
    if (query.data !== undefined && snapshot !== undefined && loaded) writeLast({ bounds, data: query.data, snapshot, hidden, prices });
  }, [query.data, snapshot, loaded, bounds, hidden, prices]);
  const model = useMemo(
    () => (data === undefined ? null : tokensModel(data, bounds, period, plansByProvider(planSource), hidden)),
    [data, bounds, period, planSource, hidden],
  );
  const ids = useMemo(() => data?.providers.map((p) => p.providerId) ?? [], [data]);
  const colors = useMemo(() => providerColors(ids, (id) => directory.get(id)?.strings?.iconTint), [ids, directory]);
  const nameOf = (id: string) => directory.get(id)?.displayName ?? providerName(s, id);
  const now = useNow();
  const windows = useMemo(() => currentWindows(snapshot, hidden, now, SCOPE_MS.week), [snapshot, hidden, now]);
  // Only the full view shows the weekly lines: ask nothing for them in the others.
  const starts = useMemo(() => (view === "full" ? windows.map((w) => w.start) : []), [windows, view]);
  const perPercentRows = perPercent(windows, useTokenMarks(starts));

  if (data === undefined || model === null) {
    return query.error ? <Toned tone="amber">{errorText(query.error)}</Toned> : <span className="text-muted-foreground">{s.loading}</span>;
  }
  // Nothing priced and nothing missing: no line. An answer kept from before the setting went off shows none either.
  const priced = costOff ? null : periodCost(data, bounds, period, hidden);
  const cost = priced === null || (priced.usd <= 0 && priced.gaps.length === 0) ? null : priced;
  const subs = subscriptionPrices(prices, planSource);
  const paybacks = costOff ? [] : payback(data, bounds, period, subs.prices, now, hidden);
  const priceText = (r: PaybackRow) => {
    const plan = subs.plans[r.providerId.toLowerCase()];
    return plan === undefined ? formatUsd(r.price) : `${plan} ${formatUsd(r.price)}`;
  };
  const outNote = !model.inOutKnown && data.outSince !== null && data.outSince > 0 ? s.tokensOutFrom(dayText(s, data.outSince, true)) : null;
  const cached = percent(cachedPercent(model.total));
  const inOut = model.inOutKnown && model.total.all > 0
    ? `${s.tokensIn(fmt(s, model.total.all - model.total.out))} · ${s.tokensOut(fmt(s, model.total.out))}`
    : null;
  // The full view's table names the colours of its rows; without it the legend names them all.
  const legend = view === "full" ? model.legend.filter((id) => !model.rows.some((r) => r.providerId === id)) : model.legend;
  return (
    <div className="@container flex w-full min-w-0 flex-col gap-3 text-sm" aria-busy={query.data === undefined} data-testid="tokens-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Choices label={s.tokenPeriodLabel} testId="token-periods" values={TOKEN_PERIODS} value={period} pick={periodStore.set} text={(p) => s.tokenPeriod[p]} className="flex-wrap" />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {view !== "folded" && data.since !== null ? <span className="text-muted-foreground">{s.tokensSince(dayText(s, data.since, true))}</span> : null}
          <Choices
            label={s.tokensViewLabel}
            testId="tokens-view"
            values={TOKENS_VIEWS}
            value={view}
            pick={viewStore.set}
            text={(v) => s.tokensView[v]}
            icon={(v) => <ViewIcon view={v} />}
            className="shrink-0"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-bold text-2xl tabular-nums" data-testid="token-total">
            {fmt(s, model.total.all)} <span className="font-normal text-muted-foreground text-xs">{s.tokensWord}</span>
          </span>
          {cached === null ? null : (
            <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-xs tabular-nums" title={outNote ?? undefined} data-testid="token-cache">
              {s.tokensCached(cached)}
            </span>
          )}
          <span className="text-muted-foreground text-xs tabular-nums empty:hidden" title={outNote ?? undefined} data-testid="token-breakdown">
            {inOut}
          </span>
        </div>
        {view === "folded" && cost !== null ? (
          <div className="min-w-0 text-muted-foreground text-xs tabular-nums">
            <CostSum s={s} cost={cost} className="text-sm" />
            {cost.gaps.length > 0 ? <CostGaps s={s} gaps={cost.gaps} nameOf={nameOf} /> : null}
          </div>
        ) : null}
      </div>
      {cost === null || view === "folded" ? null : (
        <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 tabular-nums">
          <CostSum s={s} cost={cost} className="text-lg" />
          {cost.gaps.length > 0 ? <CostGaps s={s} gaps={cost.gaps} nameOf={nameOf} /> : null}
          {paybacks.length > 0 ? (
            <ul className="mt-2 divide-y divide-border border-border border-t text-xs">
              {paybacks.map((r) => (
                <li
                  key={r.providerId}
                  className="flex items-baseline justify-between gap-x-4 py-1.5 last:pb-0"
                  title={s.tokensPaybackTitle(formatUsd(r.planUsd), ((r.planUsd / r.price) * MONTH_MS) / DAY_MS, priceText(r), r.providerId.toLowerCase() in subs.plans)}
                  data-testid="token-payback"
                >
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-medium">{nameOf(r.providerId)}</span>{" "}
                    <span>
                      {formatUsd(r.usd)} <span className="text-muted-foreground">{s.tokensPaybackAgainst(shareUsd(r.planUsd))}</span>
                    </span>
                  </span>{" "}
                  <strong className="shrink-0 rounded bg-muted px-1 py-0.5 font-semibold">{s.tokensPaybackRatio(r.ratio)}</strong>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {view === "folded" ? null : (
        <>
          {!data.backfillDone ? <span className="text-muted-foreground">{s.tokensCollecting}</span> : null}
          {data.providers.length === 0 ? (
            <span className="text-muted-foreground">{s.tokensNoData}</span>
          ) : (
            <>
              <div className="border-border border-t pt-3">
                <Heatmap s={s} cells={model.cells} colors={colors} dark={dark} nameOf={nameOf} />
                {legend.length > 0 ? (
                  <div data-testid="heat-legend" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                    {legend.map((id) => (
                      <span key={id} className="inline-flex items-center gap-1">
                        <Dot color={colors.get(id)} dark={dark} />
                        {nameOf(id)}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              {view === "full" ? (
                <>
                  <div className="border-border border-t pt-2">
                    <AgentTable s={s} rows={model.rows} period={period} colors={colors} dark={dark} nameOf={nameOf} />
                  </div>
                  {perPercentRows.length > 0 ? <PerPercentLines s={s} rows={perPercentRows} colors={colors} dark={dark} nameOf={nameOf} /> : null}
                  <TopList
                    s={s}
                    from={periodFrom(bounds, period)}
                    period={period}
                    total={model.total.all}
                    hidden={hidden}
                    snapshot={snapshot}
                    now={now}
                    colors={colors}
                    dark={dark}
                  />
                </>
              ) : null}
            </>
          )}
          {view === "full" ? <span className="text-muted-foreground text-xs">{outNote === null ? s.tokensSource : `${s.tokensSource} ${outNote}`}</span> : null}
        </>
      )}
    </div>
  );
}
