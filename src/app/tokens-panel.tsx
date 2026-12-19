// The token view: a period switch, the period's total with its in/out and
// cache share, a heatmap of local days coloured by the day's leading agent,
// and a table per agent, for the home page widget. Data: RPC
// `tokenDays` (src/server/token-counter.ts); model: tokens-model.ts.

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { experimental_useProviders } from "@get-bb/plugin-sdk/app";
import { cn } from "../../lib/utils";
import { providerColors, type ProviderColor } from "../shared/provider-colors";
import type { TokenProjects, TokenThreads } from "../shared/contract";
import { formatTokenCount } from "../shared/tokens";
import { providerName } from "./format";
import {
  errorText,
  openProject,
  openThread,
  projectPath,
  readStored,
  threadPath,
  useHiddenProviders,
  useNow,
  useSnapshot,
  useStrings,
  useSubscriptionPrices,
  useTokenDays,
  useTokenMarks,
  useTokenProjects,
  useTokenThreads,
  writeStored,
} from "./hooks";
import type { Strings } from "./i18n";
import { createStore } from "./store";
import { useDark } from "./theme";
import {
  cachedPercent,
  DEFAULT_TOKEN_PERIOD,
  HEAT_WEEKS,
  perPercent,
  payback,
  type PaybackRow,
  periodCost,
  subscriptionPrices,
  periodFrom,
  plansByProvider,
  TOKEN_PERIODS,
  tokensModel,
  type HeatCell,
  type TokenPeriod,
  lastDays,
  type PerPercent,
  type TokenRow,
  weeklyWindows,
  currentWindows,
} from "./tokens-model";
import type { LimitsSnapshot } from "../shared/contract";
import { DAY_MS, HOUR_MS } from "../shared/windows";
import { formatUsd } from "../shared/costs";
import { MONTH_MS } from "../shared/subscription-prices";
import { Button } from "../../components/ui/button";
import { CONTROL_HOVER, SMALL_BUTTON, tabClass, Toned } from "./ui";

/** The period the user picked last, for every token view on the page. */
const periodStore = createStore<TokenPeriod>(DEFAULT_TOKEN_PERIOD);

/** Per device: the widget folded down to the period switch and the total. */
export const COLLAPSED_KEY = "usage-forecast:tokensCollapsed";
const collapsedStore = createStore<boolean>(readStored(COLLAPSED_KEY) === "1");

function setCollapsed(collapsed: boolean) {
  writeStored(COLLAPSED_KEY, collapsed ? "1" : "0");
  collapsedStore.set(collapsed);
}

type TopView = "threads" | "projects";
const TOP_VIEWS: readonly TopView[] = ["threads", "projects"];
/** Per device: the top list shows threads or projects. */
export const TOP_VIEW_KEY = "usage-forecast:tokensTopView";
const topViewStore = createStore<TopView>(readStored(TOP_VIEW_KEY) === "projects" ? "projects" : "threads");

function setTopView(view: TopView) {
  writeStored(TOP_VIEW_KEY, view);
  topViewStore.set(view);
}

/** What the top list counts: the panel's period, or each provider's current 5-hour or weekly limit window. */
type TopScope = "period" | "five" | "week";
const TOP_SCOPES: readonly TopScope[] = ["period", "five", "week"];
const SCOPE_MS: Record<Exclude<TopScope, "period">, number> = { five: 5 * HOUR_MS, week: 7 * DAY_MS };
/** Per device: the top list's scope. */
export const TOP_SCOPE_KEY = "usage-forecast:tokensTopScope";
const storedScope = readStored(TOP_SCOPE_KEY);
const topScopeStore = createStore<TopScope>(storedScope === "five" || storedScope === "week" ? storedScope : "period");

function setTopScope(scope: TopScope) {
  writeStored(TOP_SCOPE_KEY, scope);
  topScopeStore.set(scope);
}

/** A muted text button with a chevron that turns when open. */
function ToggleButton({ open, label, testId, onClick, className }: { open: boolean; label: string; testId: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground hover:text-foreground", CONTROL_HOVER, className)}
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

/** The widget's fold button: outlined like the band's buttons, with a drawn chevron, so it reads as a control. */
function WidgetToggle({ open, label, onClick }: { open: boolean; label: string; onClick: () => void }) {
  return (
    <Button
      size="sm"
      variant="outline"
      aria-expanded={open}
      className={cn(SMALL_BUTTON, "shrink-0 gap-1 font-medium text-foreground")}
      data-testid="tokens-toggle"
      onClick={onClick}
    >
      {label}
      <svg aria-hidden viewBox="0 0 12 12" width={12} height={12} className={cn("transition-transform", open && "rotate-180")}>
        <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Button>
  );
}

/** Cell and gap of the heatmap, px; the number of weeks follows the width. */
const CELL = 11;
const GAP = 3;
const MIN_WEEKS = 4;
/** Before the first measure (and in tests): about the card's width. */
const FALLBACK_WEEKS = 16;
/** How much of the provider's colour each level mixes into the empty cell's colour. */
const LEVEL_MIX = [0, 30, 50, 75, 100] as const;

/** The number of week columns that fit the element's width. */
function useWeeksThatFit(cell: number, gap: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [weeks, setWeeks] = useState(FALLBACK_WEEKS);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const measure = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) setWeeks(Math.max(MIN_WEEKS, Math.min(HEAT_WEEKS, Math.floor((width + gap) / (cell + gap)))));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [cell, gap]);
  return { ref, weeks };
}

/** bb's provider names and icon tints; empty while the directory loads. */
function useDirectory() {
  const { providers } = experimental_useProviders();
  return useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers]);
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

function PeriodSwitch({ s, period }: { s: Strings; period: TokenPeriod }) {
  return (
    <div role="radiogroup" aria-label={s.tokenPeriodLabel} className="flex flex-wrap gap-1" data-testid="token-periods">
      {TOKEN_PERIODS.map((p) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={p === period}
          data-period={p}
          className={tabClass(p === period)}
          onClick={() => periodStore.set(p)}
        >
          {s.tokenPeriod[p]}
        </button>
      ))}
    </div>
  );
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
  const { ref, weeks } = useWeeksThatFit(CELL, GAP);
  // The cells start on a Monday, so the last `weeks` columns start on one too.
  const shown = cells.slice(Math.max(0, 7 * (HEAT_WEEKS - weeks)));
  const [pointed, setPointed] = useState<number | null>(null);
  const focus = shown[pointed ?? shown.length - 1];
  const label =
    focus === undefined
      ? ""
      : focus.noData
        ? `${dayText(s, focus.start)} · ${s.tokensNoDayData}`
        : s.tokensDay(
            dayText(s, focus.start),
            focus.all > 0 ? fmt(s, focus.all) : null,
            focus.top === null ? null : `${nameOf(focus.top)} ${Math.round(focus.topShare * 100)}%`,
          );
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="shrink-0 font-semibold">{s.tokensDaily}</span>
        <span className="min-w-0 truncate text-muted-foreground tabular-nums" data-testid="heat-label">
          {label}
        </span>
      </div>
      <div ref={ref} className="w-full overflow-hidden">
        {/* A picture of the table below: the pointer picks a day for the label above; the label is its text. */}
        <div
          role="img"
          aria-label={`${s.tokensDaily}: ${label}`}
          className="grid w-max"
          style={{ gridTemplateRows: `repeat(7, ${CELL}px)`, gridAutoColumns: `${CELL}px`, gridAutoFlow: "column", gap: GAP }}
          onPointerMove={(e) => {
            const index = (e.target as HTMLElement).dataset.index;
            if (index !== undefined) setPointed(Number(index));
          }}
          onPointerLeave={() => setPointed(null)}
          data-testid="heatmap"
          data-weeks={weeks}
        >
          {shown.map((cell, i) => {
            const color = cell.top === null ? undefined : colors.get(cell.top);
            const hex = color === undefined ? null : dark ? color.dark : color.light;
            return (
              <span
                key={cell.start}
                className={cn("rounded-[2px]", hex === null && (cell.noData ? "bg-muted/40" : "bg-muted"), pointed === i && "ring-1 ring-foreground")}
                // Mixed into the empty cell's colour rather than made transparent: a faint day stays its hue in the dark theme.
                style={hex === null ? undefined : { backgroundColor: `color-mix(in oklab, ${hex} ${LEVEL_MIX[cell.level]}%, var(--muted))` }}
                data-index={i}
                data-level={cell.level}
                data-top={cell.top ?? ""}
              />
            );
          })}
        </div>
      </div>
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

/** Per provider: what one percent of its weekly window is worth in tokens, and what is left. */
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
          className="flex items-center gap-1.5 tabular-nums"
          data-provider={r.providerId}
          title={s.tokensPerPercentTitle(fmt(s, r.tokens), r.usedPercent, startText(s, r.start))}
        >
          <Dot color={colors.get(r.providerId)} dark={dark} />
          <span className="shrink-0">{nameOf(r.providerId)}</span>
          <span className="min-w-0 truncate text-muted-foreground">{s.tokensPerPercent(fmt(s, r.perPercent), r.leftPercent, fmt(s, r.leftTokens))}</span>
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
  const asked = useTokenThreads(from, TOP_THREADS_ASKED, windows).data;
  const lastThreads = useRef(asked);
  if (asked !== undefined) lastThreads.current = asked;
  const threads = asked ?? lastThreads.current;
  const projects = useTokenProjects(from, view === "projects", windows);
  const [open, setOpen] = useState(false);
  if (threads === undefined) return null;
  // A window scope with no provider reporting that window lists nothing.
  const noWindow = scope !== "period" && starts.length === 0;
  const threadRows = noWindow ? [] : threads.threads.filter((t) => !hidden.includes(t.providerId)).slice(0, TOP_THREADS_OPEN);
  // No counted thread in the period: nothing to list in either view. A window
  // scope keeps its switch, so the user can go back.
  if (threadRows.length === 0 && scope === "period") return null;
  // Shares are of the period's total; a window has no such total here.
  const total = scope === "period" ? periodTotal : 0;
  const earliest = starts.length === 0 ? null : Math.min(...starts.map((w) => w.start));
  const partial =
    scope === "period"
      ? from !== null && threads.daysSince !== null && threads.daysSince > from
      : earliest !== null && threads.hoursSince != null && threads.hoursSince > earliest;
  const body =
    threadRows.length === 0 ? (
      <span className="text-muted-foreground">{noWindow ? s.tokensNoWindow : s.tokensWindowEmpty}</span>
    ) : view === "threads" ? (
      <ThreadRows s={s} rows={threadRows} open={open} total={total} colors={colors} dark={dark} />
    ) : projects.error !== null ? (
      <Toned tone="red">{s.tokensProjectsError}</Toned>
    ) : projects.data === undefined ? null : (
      <ProjectRows s={s} data={projects.data} hidden={hidden} open={open} total={total} />
    );
  const count = view === "threads" ? threadRows.length : visibleProjects(projects.data, hidden).length;
  const more = Math.min(count, TOP_THREADS_OPEN) - TOP_THREADS;
  return (
    <div className="flex flex-col gap-1 border-border border-t pt-2" data-testid="top-threads" data-view={view}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{s.tokensTop}</span>
        <div role="radiogroup" aria-label={s.tokensTopViewLabel} className="flex gap-1" data-testid="top-view">
          {TOP_VIEWS.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={v === view} data-view={v} className={tabClass(v === view)} onClick={() => setTopView(v)}>
              {s.tokensTopView[v]}
            </button>
          ))}
        </div>
      </div>
      <div role="radiogroup" aria-label={s.tokensTopScopeLabel} className="flex flex-wrap gap-1" data-testid="top-scope">
        {TOP_SCOPES.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === scope} data-scope={v} className={tabClass(v === scope)} onClick={() => setTopScope(v)}>
            {v === "period" ? s.tokenPeriod[period] : s.tokensTopScope[v]}
          </button>
        ))}
      </div>
      {body}
      {more > 0 ? (
        <div>
          <ToggleButton open={open} label={s.tokensThreadsToggle(open, more)} testId="top-threads-toggle" onClick={() => setOpen(!open)} className="-ml-1.5" />
        </div>
      ) : null}
      {partial ? (
        <span className="text-muted-foreground text-xs">
          {scope === "period" ? s.tokensThreadsFrom(dayText(s, threads.daysSince!, true)) : s.tokensWindowFrom(dayText(s, threads.hoursSince!, true))}
        </span>
      ) : null}
    </div>
  );
}

type ThreadRow = TokenThreads["threads"][number];

/** The threads, each a link to the thread with its share of the period. */
function ThreadRows({
  s,
  rows,
  open,
  total,
  colors,
  dark,
}: {
  s: Strings;
  rows: readonly ThreadRow[];
  open: boolean;
  total: number;
  colors: Map<string, ProviderColor>;
  dark: boolean;
}) {
  return (open ? rows : rows.slice(0, TOP_THREADS)).map((t) => (
    <div key={t.threadId} className="flex items-center gap-1.5 tabular-nums" data-thread={t.threadId}>
      <Dot color={colors.get(t.providerId)} dark={dark} />
      <a href={threadPath(t.threadId)} className="min-w-0 flex-1 truncate hover:underline" onClick={routerClick(() => openThread(t.threadId))}>
        {t.title ?? s.tokensUntitled}
      </a>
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
  key: string;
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
        key: p.projectId ?? "",
        projectId: p.projectId,
        name: p.name,
        personal: p.personal,
        all: shown.reduce((sum, x) => sum + x.all, 0),
        estimated: shown.some((x) => x.estimated),
        threads: p.threads,
      };
    })
    .filter((p) => p.all > 0)
    .sort((a, b) => b.all - a.all)
    .slice(0, TOP_THREADS_OPEN);
}

/** The projects, each with a bar against the first, its tokens, share of the period and thread count. */
function ProjectRows({ s, data, hidden, open, total }: { s: Strings; data: TokenProjects; hidden: readonly string[]; open: boolean; total: number }) {
  const all = visibleProjects(data, hidden);
  if (all.length === 0) return <span className="text-muted-foreground">{s.tokensNoData}</span>;
  const max = all[0]!.all;
  return (open ? all : all.slice(0, TOP_THREADS)).map((p) => {
    const named = p.projectId !== null && !p.personal && p.name !== null;
    const label = p.projectId === null ? s.tokensUnlistedThreads : p.personal ? s.tokensNoProject : (p.name ?? s.tokensUnlistedProject);
    return (
      <div key={p.key} className="flex items-center gap-1.5 tabular-nums" data-project={p.projectId ?? ""}>
        {named ? (
          <a href={projectPath(p.projectId!)} className="w-60 min-w-0 max-w-[45%] shrink truncate hover:underline" onClick={routerClick(() => openProject(p.projectId!))}>
            {label}
          </a>
        ) : (
          <span className="w-60 min-w-0 max-w-[45%] shrink truncate text-muted-foreground">{label}</span>
        )}
        <span aria-hidden className="flex h-[7px] min-w-8 flex-1 overflow-hidden rounded-full bg-foreground/10">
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
      </div>
    );
  });
}

const SPARK_DAYS = 30;
const SPARK_BAR = 2;
const SPARK_GAP = 1;
const SPARK_HEIGHT = 12;

/** The band's 30-day chart of one provider's tokens, in the provider's colour; today is the last bar. */
export function TokenSpark({ providerId }: { providerId: string }) {
  const s = useStrings();
  const dark = useDark();
  const directory = useDirectory();
  const data = useTokenDays().query.data;
  const days = lastDays(data, providerId, SPARK_DAYS);
  const max = Math.max(0, ...days);
  if (data === undefined || max === 0) return null;
  const color = providerColors([providerId], (id) => directory.get(id)?.strings?.iconTint).get(providerId)!;
  const total = days.reduce((a, b) => a + b, 0);
  const width = SPARK_DAYS * (SPARK_BAR + SPARK_GAP) - SPARK_GAP;
  return (
    <svg
      role="img"
      aria-label={s.tokensSparkTitle(fmt(s, total))}
      width={width}
      height={SPARK_HEIGHT}
      viewBox={`0 0 ${width} ${SPARK_HEIGHT}`}
      className="shrink-0"
      data-testid="token-spark"
    >
      <title>{s.tokensSparkTitle(fmt(s, total))}</title>
      {days.map((v, i) => {
        // An empty day keeps a 1px stub, so the 30 days read as a row.
        const h = v === 0 ? 1 : Math.max(1.5, (v / max) * SPARK_HEIGHT);
        return (
          <rect
            key={i}
            x={i * (SPARK_BAR + SPARK_GAP)}
            y={SPARK_HEIGHT - h}
            width={SPARK_BAR}
            height={h}
            rx={0.5}
            fill={v === 0 ? "currentColor" : dark ? color.dark : color.light}
            opacity={v === 0 ? 0.25 : 1}
          />
        );
      })}
    </svg>
  );
}

export function TokensPanel() {
  const s = useStrings();
  const dark = useDark();
  const hidden = useHiddenProviders();
  const prices = useSubscriptionPrices();
  const period = useSyncExternalStore(periodStore.subscribe, periodStore.get, periodStore.get);
  const collapsed = useSyncExternalStore(collapsedStore.subscribe, collapsedStore.get, collapsedStore.get);
  const { query, bounds } = useTokenDays();
  const snapshot = useSnapshot().data;
  const directory = useDirectory();
  const data = query.data;
  const model = useMemo(
    () => (data === undefined ? null : tokensModel(data, bounds, period, plansByProvider(snapshot), hidden)),
    [data, bounds, period, snapshot, hidden],
  );
  const ids = useMemo(() => data?.providers.map((p) => p.providerId) ?? [], [data]);
  const colors = useMemo(() => providerColors(ids, (id) => directory.get(id)?.strings?.iconTint), [ids, directory]);
  const nameOf = (id: string) => directory.get(id)?.displayName ?? providerName(s, id);
  const now = useNow();
  const windows = useMemo(() => weeklyWindows(snapshot, hidden, now), [snapshot, hidden, now]);
  // Folded, the weekly lines are not shown: ask nothing for them.
  const starts = useMemo(() => (collapsed ? [] : windows.map((w) => w.start)), [windows, collapsed]);
  const perPercentRows = perPercent(windows, useTokenMarks(starts));

  if (data === undefined || model === null) {
    return query.error ? <Toned tone="amber">{errorText(query.error)}</Toned> : <span className="text-muted-foreground">{s.loading}</span>;
  }
  const plans = [...new Set(model.rows.flatMap((r) => r.plans))];
  // No cost before the first priced turn: nothing to show yet.
  const priced = periodCost(data, bounds, period, hidden);
  const cost = priced === null || priced.since === null ? null : priced;
  const subs = subscriptionPrices(prices, snapshot);
  const paybacks = payback(data, bounds, period, subs.prices, now, hidden);
  const priceText = (r: PaybackRow) => {
    const plan = subs.plans[r.providerId.toLowerCase()];
    return plan === undefined ? formatUsd(r.price) : `${plan} ${formatUsd(r.price)}`;
  };
  const outNote = !model.inOutKnown && data.outSince !== null && data.outSince > 0 ? s.tokensOutFrom(dayText(s, data.outSince, true)) : null;
  const cached = percent(cachedPercent(model.total));
  const inOut = model.inOutKnown && model.total.all > 0
    ? s.tokensInOut(fmt(s, model.total.all - model.total.out), fmt(s, model.total.out))
    : null;
  const extraLegend = model.legend.filter((id) => !model.rows.some((r) => r.providerId === id));
  return (
    <div className="@container flex w-full min-w-0 flex-col gap-3 text-sm" data-testid="tokens-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodSwitch s={s} period={period} />
        <div className="flex flex-wrap items-center gap-2">
          {data.since !== null ? <span className="text-muted-foreground">{s.tokensSince(dayText(s, data.since, true))}</span> : null}
          <WidgetToggle open={!collapsed} label={s.tokensWidgetToggle(!collapsed)} onClick={() => setCollapsed(!collapsed)} />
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
        {plans.length > 0 ? <span className="text-muted-foreground text-xs">{s.tokensPlans(plans.join(", "))}</span> : null}
      </div>
      {cost === null ? null : (
        <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 tabular-nums">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" title={s.tokensCostTitle} data-testid="token-cost">
            <strong className="shrink-0 font-semibold text-lg">≈ {formatUsd(cost.usd)}</strong>{" "}
            <span className="text-muted-foreground text-xs">{s.tokensCost(cost.partial && cost.since !== null ? dayText(s, cost.since, true) : null)}</span>
          </div>
          {paybacks.length > 0 ? (
            <ul className="mt-2 divide-y divide-border border-border border-t text-xs">
              {paybacks.map((r) => (
                <li
                  key={r.providerId}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5 last:pb-0"
                  title={s.tokensPaybackTitle(formatUsd(r.planUsd), ((r.planUsd / r.price) * MONTH_MS) / DAY_MS, r.providerId.toLowerCase() in subs.plans)}
                  data-testid="token-payback"
                >
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{nameOf(r.providerId)}</span>{" "}
                    <span>{formatUsd(r.usd)}</span>
                  </span>{" "}
                  <span className="text-muted-foreground">
                    <strong className="rounded bg-muted px-1 py-0.5 font-semibold text-foreground">{s.tokensPaybackRatio(r.ratio)}</strong>{" "}
                    {s.tokensPaybackPlan(priceText(r))}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {collapsed ? null : (
        <>
          {!data.backfillDone ? <span className="text-muted-foreground">{s.tokensCollecting}</span> : null}
          {data.providers.length === 0 ? (
            <span className="text-muted-foreground">{s.tokensNoData}</span>
          ) : (
            <>
              <div className="border-border border-t pt-3">
                <Heatmap s={s} cells={model.cells} colors={colors} dark={dark} nameOf={nameOf} />
                {extraLegend.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                    {extraLegend.map((id) => (
                      <span key={id} className="inline-flex items-center gap-1">
                        <Dot color={colors.get(id)} dark={dark} />
                        {nameOf(id)}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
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
          )}
          <span className="text-muted-foreground text-xs">{outNote === null ? s.tokensSource : `${s.tokensSource} ${outNote}`}</span>
        </>
      )}
    </div>
  );
}
