// The token view: a period switch, the period's total with its in/out and
// cache share, a heatmap of local days coloured by the day's leading agent,
// and a table per agent. `wide` is the home page widget and the settings
// section; the narrow one is the limits card's Tokens tab. Data: RPC
// `tokenDays` (src/server/token-counter.ts); model: tokens-model.ts.

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { experimental_useProviders } from "@get-bb/plugin-sdk/app";
import { cn } from "../../lib/utils";
import { providerColors, type ProviderColor } from "../shared/provider-colors";
import { formatTokenCount, type TokenSums } from "../shared/tokens";
import { providerName } from "./format";
import { errorText, useHiddenProviders, useSnapshot, useStrings, useTokenDays } from "./hooks";
import type { Strings } from "./i18n";
import { createStore } from "./store";
import { useDark } from "./theme";
import {
  cachedPercent,
  DEFAULT_TOKEN_PERIOD,
  HEAT_WEEKS,
  plansByProvider,
  TOKEN_PERIODS,
  tokensModel,
  type HeatCell,
  type TokenPeriod,
  type TokenRow,
} from "./tokens-model";
import { CONTROL_HOVER, Toned } from "./ui";

/** The period the user picked last, for every token view on the page. */
const periodStore = createStore<TokenPeriod>(DEFAULT_TOKEN_PERIOD);

/** Cell and gap of the heatmap, px, wide and narrow; the number of weeks follows the width. */
const CELL = { wide: 11, narrow: 9 } as const;
const GAP = { wide: 3, narrow: 2 } as const;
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

function breakdown(s: Strings, total: TokenSums, inOutKnown: boolean): string {
  const inOut = inOutKnown && total.all > 0 ? { in: fmt(s, total.all - total.out), out: fmt(s, total.out) } : null;
  return s.tokensBreakdown(inOut, percent(cachedPercent(total)));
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
    <div role="radiogroup" aria-label={s.tokenPeriodLabel} className="inline-flex rounded-md bg-muted p-0.5" data-testid="token-periods">
      {TOKEN_PERIODS.map((p) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={p === period}
          data-period={p}
          className={cn(
            "cursor-pointer rounded px-2 py-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            p === period ? "bg-background font-semibold text-foreground shadow-sm" : cn("text-muted-foreground hover:text-foreground", CONTROL_HOVER),
          )}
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
  wide,
}: {
  wide: boolean;
  s: Strings;
  cells: readonly HeatCell[];
  colors: Map<string, ProviderColor>;
  dark: boolean;
  nameOf: (id: string) => string;
}) {
  const cellPx = wide ? CELL.wide : CELL.narrow;
  const gapPx = wide ? GAP.wide : GAP.narrow;
  const { ref, weeks } = useWeeksThatFit(cellPx, gapPx);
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
      <div ref={ref} className="w-full">
        {/* A picture of the table below: the pointer picks a day for the label above; the label is its text. */}
        <div
          role="img"
          aria-label={`${s.tokensDaily}: ${label}`}
          className="grid w-max"
          style={{ gridTemplateRows: `repeat(7, ${cellPx}px)`, gridAutoColumns: `${cellPx}px`, gridAutoFlow: "column", gap: gapPx }}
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
  wide,
  colors,
  dark,
  nameOf,
}: {
  s: Strings;
  rows: readonly TokenRow[];
  period: TokenPeriod;
  wide: boolean;
  colors: Map<string, ProviderColor>;
  dark: boolean;
  nameOf: (id: string) => string;
}) {
  // Wide: every period as a column, the chosen one in bold; narrow: the chosen one only.
  const columns: TokenPeriod[] = wide ? ["today", "d7", "d30", "all"] : [period];
  const cell = "whitespace-nowrap py-0.5 pl-3 text-right tabular-nums";
  return (
    <table className="w-full border-collapse" data-testid="token-table">
      <thead>
        <tr className="text-muted-foreground">
          <th className="py-0.5 text-left font-normal">{s.tokensColumns.agent}</th>
          {columns.map((c) => (
            <th key={c} className={cn(cell, "font-normal", wide && c === period && "text-foreground")}>
              {wide ? s.tokenPeriod[c] : s.tokensColumns.tokens}
            </th>
          ))}
          <th className={cn(cell, "font-normal")}>{s.tokensColumns.cache}</th>
          <th className={cn(cell, "font-normal")}>{s.tokensColumns.plan}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.providerId} data-provider={row.providerId}>
            <td className="py-0.5">
              <span className="inline-flex items-center gap-1.5">
                <Dot color={colors.get(row.providerId)} dark={dark} />
                <span className="truncate">{nameOf(row.providerId)}</span>
              </span>
            </td>
            {columns.map((c) => (
              <td key={c} className={cn(cell, c === period && "font-semibold")}>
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

export function TokensPanel({ wide }: { wide: boolean }) {
  const s = useStrings();
  const dark = useDark();
  const hidden = useHiddenProviders();
  const period = useSyncExternalStore(periodStore.subscribe, periodStore.get, periodStore.get);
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

  if (data === undefined || model === null) {
    return query.error ? <Toned tone="amber">{errorText(query.error)}</Toned> : <span className="text-muted-foreground">{s.loading}</span>;
  }
  const plans = [...new Set(model.rows.flatMap((r) => r.plans))];
  const outNote = !model.inOutKnown && data.outSince !== null && data.outSince > 0 ? s.tokensOutFrom(dayText(s, data.outSince, true)) : null;
  const extraLegend = model.legend.filter((id) => !model.rows.some((r) => r.providerId === id));
  return (
    <div className={cn("flex flex-col gap-3", wide ? "text-sm" : "text-xs")} data-testid="tokens-panel" data-wide={wide ? "" : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodSwitch s={s} period={period} />
        {wide && data.since !== null ? <span className="text-muted-foreground">{s.tokensSince(dayText(s, data.since, true))}</span> : null}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="flex flex-col">
          <span className={cn("font-bold tabular-nums", wide ? "text-2xl" : "text-xl")} data-testid="token-total">
            {fmt(s, model.total.all)} <span className="font-normal text-muted-foreground text-xs">{s.tokensWord}</span>
          </span>
          <span className="text-muted-foreground tabular-nums" title={outNote ?? undefined} data-testid="token-breakdown">
            {breakdown(s, model.total, model.inOutKnown)}
          </span>
        </div>
        {wide && plans.length > 0 ? <span className="text-muted-foreground">{s.tokensPlans(plans.join(", "))}</span> : null}
      </div>
      {!data.backfillDone ? <span className="text-muted-foreground">{s.tokensCollecting}</span> : null}
      {data.providers.length === 0 ? (
        <span className="text-muted-foreground">{s.tokensNoData}</span>
      ) : (
        <>
          <div className="border-border border-t pt-3">
            <Heatmap wide={wide} s={s} cells={model.cells} colors={colors} dark={dark} nameOf={nameOf} />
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
            <AgentTable s={s} rows={model.rows} period={period} wide={wide} colors={colors} dark={dark} nameOf={nameOf} />
          </div>
        </>
      )}
      {wide ? <span className="text-muted-foreground text-xs">{outNote === null ? s.tokensSource : `${s.tokensSource} ${outNote}`}</span> : null}
    </div>
  );
}
