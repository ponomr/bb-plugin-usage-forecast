// Small pieces of the band: toned text, the limit bar with its pace marker,
// the segmented context bar and the auto-compact switch. Colours follow the
// band of claude-code-usage-quota-mod, in light and dark themes.

import type { Tone } from "../shared/thresholds";
import type { ContextView, SegmentKey } from "./model";
import { cn } from "../../lib/utils";

/**
 * Warnings and errors: plain text in normal tone. The light-theme text is
 * darker than the bars' TONE_HEX, to keep 4.5:1 on the page and on SURFACE.
 */
const TONE_CLASS: Record<Tone, string> = {
  muted: "text-muted-foreground",
  normal: "",
  amber: "text-[#9a4a00] dark:text-[#fbbf24]",
  red: "text-[#c01f1f] dark:text-[#f87171]",
};

/** Percent figures and the headline: green in normal tone. */
export const INK_CLASS: Record<Tone, string> = { ...TONE_CLASS, normal: "text-[#137333] dark:text-[#4ade80]" };

/**
 * The tone colours, light and dark: the header limits' bars, and the base of
 * every widget's fills. FILL_CLASS spells the same values as Tailwind classes;
 * the footer ring, drawn outside the plugin's CSS, uses them inline.
 */
export const TONE_HEX: Record<Exclude<Tone, "muted">, [light: string, dark: string]> = {
  normal: ["#22b856", "#4ade80"],
  amber: ["#ea8a0c", "#fbbf24"],
  red: ["#ef4444", "#f87171"],
};

/**
 * The surface of the header limits pill, its card and the floating widget: the
 * theme's border and its muted fill at 60 %, the full muted fill on hover. It
 * is close to the panel bb draws behind the sidebar card. The fill is mixed
 * with the page background, not translucent: content scrolls under these
 * (under the header on bb's home page) and would show through the figures.
 */
export const SURFACE = "border border-border bg-[color-mix(in_oklab,var(--muted)_60%,var(--background))] text-foreground";
export const SURFACE_HOVER = "hover:bg-muted";
/**
 * Hover for a control inside a widget (cards, band, context row). The cards
 * sit on a translucent panel whose dark colour is close to the muted fill, so
 * a muted hover would not show there; a foreground tint shows in both themes.
 */
export const CONTROL_HOVER = "hover:bg-foreground/10";
/**
 * The chosen one of a row of choices. A foreground tint for the same reason: the
 * muted fill is barely seen on SURFACE, and not at all on a dark popover.
 */
export const SELECTED = "bg-foreground/12 text-foreground";
/**
 * Control sizes: 24 px high with a mouse and 36 px on a phone, bb's own size
 * and test for one (components/ui/coarse-pointer-sizing.ts). On a phone an
 * invisible edge above and below makes the pressed area 44 px: 4 px for a
 * 36 px control, 6 px for a 32 px one. Rows of controls stand at least 4 px
 * apart, so an edge never covers a neighbour.
 */
export const PHONE_EDGE_36 =
  "relative max-md:pointer-coarse:after:absolute max-md:pointer-coarse:after:inset-x-0 max-md:pointer-coarse:after:-inset-y-1 max-md:pointer-coarse:after:content-['']";
export const PHONE_EDGE_32 =
  "relative max-md:pointer-coarse:after:absolute max-md:pointer-coarse:after:inset-x-0 max-md:pointer-coarse:after:-inset-y-1.5 max-md:pointer-coarse:after:content-['']";
/** A text control's height; the text may wrap and make it taller. */
export const CONTROL_HEIGHT = `min-h-6 max-md:pointer-coarse:min-h-9 ${PHONE_EDGE_36}`;
/** A square icon button. */
export const ICON_BUTTON = `size-6 max-md:pointer-coarse:size-9 ${PHONE_EDGE_36}`;
/** The widgets' small button: pass with a vendored Button of size "sm". */
export const SMALL_BUTTON = `h-6 px-2 text-xs max-md:pointer-coarse:h-9 ${PHONE_EDGE_36} ${CONTROL_HOVER}`;
/**
 * One choice in a row of tabs: the limits card's host tabs and the token
 * views' switches look the same. Plain text; the chosen one is SELECTED.
 */
export function tabClass(selected: boolean): string {
  return cn(
    "inline-flex cursor-pointer items-center justify-center rounded-md px-2 py-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
    CONTROL_HEIGHT,
    selected ? cn("font-semibold", SELECTED) : cn("text-muted-foreground hover:text-foreground", CONTROL_HOVER),
  );
}
/** A chip inside a card (the reset credits): the header's border and a light muted fill. */
export const CHIP = `border border-border bg-muted/40 text-foreground ${CONTROL_HOVER}`;

/** A ring's arc: FILL_CLASS's colours as the text colour its stroke takes; `context` is the band's colour for messages. */
export const RING_CLASS: Record<Tone | "context", string> = {
  muted: "text-muted-foreground",
  normal: "text-[#22b856] dark:text-[#4ade80]",
  amber: "text-[#ea8a0c] dark:text-[#fbbf24]",
  red: "text-[#ef4444] dark:text-[#f87171]",
  context: "text-[#0ea5e9] dark:text-[#22d3ee]",
};

export const FILL_CLASS: Record<Tone | "context", string> = {
  muted: "bg-muted-foreground/60",
  normal: "bg-[#22b856] dark:bg-[#4ade80]",
  amber: "bg-[#ea8a0c] dark:bg-[#fbbf24]",
  red: "bg-[#ef4444] dark:bg-[#f87171]",
  context: "bg-[#0ea5e9] dark:bg-[#22d3ee]",
};

const SEGMENT_CLASS: Record<Exclude<SegmentKey, "used">, string> = {
  messages: FILL_CLASS.context,
  tools: "bg-[#8b5cf6] dark:bg-[#a78bfa]",
  other: "bg-muted-foreground/60",
};

const BUFFER_CLASS = "bg-foreground/25";

const TRACK_CLASS = "relative flex h-[7px] overflow-hidden rounded-full bg-foreground/10";

type Children = { tone: Tone; className?: string; children: React.ReactNode };

export function Toned({ tone, className, children }: Children) {
  return (
    <span data-tone={tone} className={cn(TONE_CLASS[tone], className)}>
      {children}
    </span>
  );
}

export function Ink({ tone, className, children }: Children) {
  return (
    <span data-tone={tone} className={cn(INK_CLASS[tone], className)}>
      {children}
    </span>
  );
}

/** A time to a reset, its parts ("3h", "12m") closer than a space would put them, so it reads as one figure. */
export function CompactReset({ reset, className }: { reset: string | null; className?: string }) {
  return (
    <span className={cn("flex justify-end gap-0.5 font-normal whitespace-nowrap text-muted-foreground tabular-nums", className)}>
      {reset?.split(" ").map((part) => (
        <span key={part}>{part}</span>
      ))}
    </span>
  );
}

export const clampPercent = (p: number) => Math.max(0, Math.min(100, p));

/**
 * A limit bar. The grey block marks where the window is on pace to be at the
 * reset (the forecast); the thin dark line, where an even pace would be now.
 */
export function Bar({
  percent,
  tone,
  marker = null,
  even = null,
  className,
}: {
  percent: number;
  tone: Tone | "context";
  marker?: number | null;
  even?: number | null;
  className?: string;
}) {
  return (
    <span className={cn(TRACK_CLASS, className)} aria-hidden>
      <span className={cn("h-full rounded-full", FILL_CLASS[tone])} style={{ width: `${clampPercent(percent)}%` }} />
      {marker === null ? null : (
        <span
          data-marker={Math.round(marker)}
          className="absolute inset-y-0 w-[3px] bg-muted-foreground"
          style={{ left: `clamp(0px, calc(${clampPercent(marker)}% - 1.5px), calc(100% - 3px))` }}
        />
      )}
      {even === null ? null : (
        <span
          data-even={Math.round(even)}
          className="absolute inset-y-0 w-px bg-foreground/80"
          style={{ left: `clamp(0px, calc(${clampPercent(even)}% - 0.5px), calc(100% - 1px))` }}
        />
      )}
    </span>
  );
}

/** The context bar, full at the working limit: used parts from the left, Claude Code's reserved buffer at the right end. */
export function SegmentBar({ view, className }: { view: ContextView; className?: string }) {
  const width = (tokens: number) => `${clampPercent((tokens / Math.max(1, view.limitTokens)) * 100)}%`;
  return (
    <span className={cn(TRACK_CLASS, "gap-px", className)} aria-hidden>
      {view.segments.map((seg) => (
        <span
          key={seg.key}
          data-segment={seg.key}
          className={cn("h-full", seg.key === "used" ? FILL_CLASS[view.tone] : SEGMENT_CLASS[seg.key])}
          style={{ width: width(seg.tokens) }}
        />
      ))}
      <span className="flex-1" />
      {view.bufferTokens > 0 ? (
        <span data-segment="buffer" className={cn("h-full", BUFFER_CLASS)} style={{ width: width(view.bufferTokens) }} />
      ) : null}
    </span>
  );
}

/** The colour swatch of a context category in the breakdown list. */
export function Swatch({ segment }: { segment: Exclude<SegmentKey, "used"> }) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-sm", SEGMENT_CLASS[segment])} aria-hidden />;
}

export function Switch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        // 20 px with a 24 px pressed area; on a phone 32 and 44.
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        "after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-[''] max-md:pointer-coarse:h-8 max-md:pointer-coarse:w-13 max-md:pointer-coarse:after:-inset-y-1.5",
        checked ? FILL_CLASS.normal : "bg-input",
      )}
    >
      <span
        className={cn(
          "inline-block size-4 rounded-full bg-white shadow transition-transform max-md:pointer-coarse:size-7",
          checked ? "translate-x-4.5 max-md:pointer-coarse:translate-x-5.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}
