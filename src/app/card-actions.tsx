// The last row of every expanded limits card: when the limits were polled,
// a button that polls them now and one that opens the plugin's settings. The
// limits card adds a three-way switch at the row's start that sets its style at
// once (`styleToggle`), kept apart from the data's age and the buttons.

import type { ReactNode } from "react";
import { formatAgo, formatSpan } from "./format";
import { useCardStyle, useOpenSettings, useRefreshLimits, useSetCardStyle, useStrings } from "./hooks";
import { CONTROL_HOVER, ICON_BUTTON, PHONE_EDGE_32, SELECTED, Toned } from "./ui";
import type { CardStyle } from "../shared/setting-enums";
import { cn } from "../../lib/utils";

const ICON = "size-3.5";

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn(ICON, spinning && "animate-spin")} aria-hidden>
      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
      <path d="M13.5 2.5v3h-3" />
    </svg>
  );
}

/** A list: the rows style. */
function RowsIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={ICON} aria-hidden data-icon="rows">
      <path d="M2.5 4h.5M6 4h7.5M2.5 8h.5M6 8h7.5M2.5 12h.5M6 12h7.5" />
    </svg>
  );
}

/** Four tiles: the big-numbers style. */
function BigIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" className={ICON} aria-hidden data-icon="big">
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
    </svg>
  );
}

/** A ring part full: the rings style. */
function RingsIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={ICON} aria-hidden data-icon="rings">
      <circle cx="8" cy="8" r="5.6" opacity="0.35" />
      <path d="M8 2.4a5.6 5.6 0 1 1-5.6 5.6" />
    </svg>
  );
}

const STYLES = [
  { style: "rows", Icon: RowsIcon },
  { style: "big", Icon: BigIcon },
  { style: "rings", Icon: RingsIcon },
] as const;

/** The limits card's style: a segment each, the shown one marked; a press on another switches at once. */
function StyleSwitch({ choose }: { choose: (style: CardStyle) => void }) {
  const s = useStrings();
  const style = useCardStyle();
  return (
    <div role="group" aria-label={s.cardStyleLabel} className="inline-flex shrink-0 gap-px rounded-md border border-border p-px" data-testid="card-style-toggle">
      {STYLES.map(({ style: option, Icon }) => {
        const on = option === style;
        return (
          <button
            key={option}
            type="button"
            data-testid={`card-style-${option}`}
            title={s.cardStyleOption[option]}
            aria-label={s.cardStyleOption[option]}
            aria-pressed={on}
            onClick={on ? undefined : () => choose(option)}
            className={cn(
              "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[5px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              "max-md:pointer-coarse:h-8 max-md:pointer-coarse:w-10",
              PHONE_EDGE_32,
              on ? SELECTED : cn("text-muted-foreground hover:text-foreground", CONTROL_HOVER),
            )}
          >
            <Icon />
          </button>
        );
      })}
    </div>
  );
}

/** An eight-toothed cog with a hole: the usual settings sign. */
function GearIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" className={ICON} aria-hidden data-icon="gear">
      <path d="M12.68 6.55L14.47 6.69L14.47 9.31L12.68 9.45L12.33 10.29L13.50 11.65L11.65 13.50L10.29 12.33L9.45 12.68L9.31 14.47L6.69 14.47L6.55 12.68L5.71 12.33L4.35 13.50L2.50 11.65L3.67 10.29L3.32 9.45L1.53 9.31L1.53 6.69L3.32 6.55L3.67 5.71L2.50 4.35L4.35 2.50L5.71 3.67L6.55 3.32L6.69 1.53L9.31 1.53L9.45 3.32L10.29 3.67L11.65 2.50L13.50 4.35L12.33 5.71Z" />
      <circle cx="8" cy="8" r="2" />
    </svg>
  );
}

function IconButton({
  label,
  onClick,
  busy = false,
  testId,
  children,
}: {
  label: string;
  onClick: () => void;
  /** Presses do nothing, but the button keeps the focus, which a disabled one would drop. */
  busy?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={label}
      aria-label={label}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
      className={`inline-flex ${ICON_BUTTON} shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:text-foreground ${CONTROL_HOVER} focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring aria-disabled:cursor-default aria-disabled:opacity-60`}
    >
      {children}
    </button>
  );
}

/**
 * `polledAt`: the shown host's last poll, null before the first. The row shows
 * only the data's age ("2m"), the full sentence in its tooltip.
 */
export function CardActions({
  polledAt,
  now,
  onNavigate,
  styleToggle = false,
}: {
  polledAt: number | null;
  now: number;
  onNavigate?: () => void;
  styleToggle?: boolean;
}) {
  const s = useStrings();
  const { refresh, pending, error } = useRefreshLimits();
  const openSettings = useOpenSettings();
  const { choose, failed } = useSetCardStyle();
  const full = pending ? s.refreshing : polledAt === null ? s.notPolledYet : s.updated(formatAgo(s, polledAt, now));
  const text = !pending && polledAt !== null ? formatSpan(s, Math.max(0, now - polledAt)) : full;
  return (
    <div className="flex flex-col gap-0.5" data-testid="card-actions">
      <div className="flex items-center gap-1">
        {styleToggle ? <StyleSwitch choose={choose} /> : null}
        <span
          // A phone's larger buttons leave less room: there the age wraps instead of being cut.
          className="min-w-0 flex-1 truncate text-right text-muted-foreground tabular-nums max-md:pointer-coarse:whitespace-normal"
          title={full}
          data-testid="card-age"
        >
          {text}
        </span>
        <IconButton label={s.refreshLimits} onClick={refresh} busy={pending}>
          <RefreshIcon spinning={pending} />
        </IconButton>
        <IconButton
          label={s.openSettings}
          onClick={() => {
            onNavigate?.();
            openSettings();
          }}
        >
          <GearIcon />
        </IconButton>
      </div>
      {error === null ? null : <Toned tone="red">{error}</Toned>}
      {failed ? <Toned tone="red">{s.cardStyleFailed}</Toned> : null}
    </div>
  );
}
