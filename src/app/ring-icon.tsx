// The sidebar-footer icon: two concentric rings, the 5-hour window outside,
// the weekly one inside, in seven parts, one per day. Each arc is filled to
// the window's percent in its tone. It renders outside the plugin slot, so it
// reads the store that `IndicatorFeeder` fills, never SDK hooks.

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import type { Tone } from "../shared/thresholds";
import { useIndicatorState } from "./indicator-store";
import type { RingWindow } from "./model";
import { useDark } from "./theme";
import { clampPercent, TONE_HEX } from "./ui";

export const RING_ICON = "usage-forecast/ring";

/** The drawn size in the footer's 28 px button; the host's 16 px wrapper is left by negative margins. */
const FOOTER_RING_PX = 26;

const VIEW = 26;
const C = VIEW / 2;

/** The weekly ring's parts, and the gap between two of them as a share of a part (about 1.5 units). */
const WEEK_PARTS = 7;
const PART_GAP = 0.23;
/** The least drawn of a part, so 1 % left still shows its colour (about 1 px). */
const MIN_FILL = 0.2;

/** Dashes of a parted ring filled to `percent`, on a path `WEEK_PARTS` long. */
function partDashes(percent: number): string {
  const filled = (percent / 100) * WEEK_PARTS;
  const full = Math.floor(filled);
  const rest = percent > 0 && full === 0 ? Math.max(MIN_FILL, filled) : filled - full;
  const day = 1 - PART_GAP;
  return [...Array.from({ length: full }, () => `${day} ${PART_GAP}`), `${+(rest * day).toFixed(3)} ${WEEK_PARTS}`].join(" ");
}

/** Starts a parted ring half a gap after the top, so a gap is centred there. */
const PARTS_ROTATE = -90 + (PART_GAP / 2) * (360 / WEEK_PARTS);

/**
 * The tones as colours, light and dark: TONE_HEX, as the header's bars,
 * except the light normal green. A thin arc needs more contrast than a
 * filled bar, so it has a darker green (#16a34a, 3.3:1 on white).
 * The icon renders outside the plugin's slot, where the plugin's scoped CSS
 * (and so its tone classes) does not reach, so the arcs carry the colour
 * inline.
 */
const TONE_COLOR: Record<Tone, [light: string, dark: string] | null> = {
  muted: null,
  ...TONE_HEX,
  normal: ["#16a34a", TONE_HEX.normal[1]],
};

/** The faint track; dashed without data (P4), so it does not read as a calm, empty window. */
function Track({ r, width, empty, parts }: { r: number; width: number; empty: boolean; parts?: boolean }) {
  return (
    <circle
      cx={C}
      cy={C}
      r={r}
      stroke="currentColor"
      strokeWidth={width}
      opacity={empty ? 0.5 : 0.2}
      {...(parts
        ? { pathLength: WEEK_PARTS, strokeDasharray: partDashes(100), transform: `rotate(${PARTS_ROTATE} ${C} ${C})` }
        : { strokeDasharray: empty ? "2.5 2.5" : undefined })}
    />
  );
}

function Arc({ r, width, w, ring, parts }: { r: number; width: number; w: RingWindow; ring?: string; parts?: boolean }) {
  const percent = clampPercent(w.percent);
  const dark = useDark();
  const color = TONE_COLOR[w.tone];
  return (
    <circle
      data-arc={Math.round(percent)}
      data-ring={ring}
      data-tone={w.tone}
      style={color === null ? { opacity: 0.6 } : { color: color[dark ? 1 : 0] }}
      cx={C}
      cy={C}
      r={r}
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap={!parts && percent > 0 && percent < 100 ? "round" : "butt"}
      pathLength={parts ? WEEK_PARTS : 100}
      strokeDasharray={parts ? partDashes(percent) : `${percent} 100`}
      transform={`rotate(${parts ? PARTS_ROTATE : -90} ${C} ${C})`}
    />
  );
}

/** C1: the 5-hour window outside, the weekly one inside in seven parts. */
export function Rings({
  outer,
  inner,
  title,
  className,
  style,
  svgRef,
}: {
  outer: RingWindow | null;
  inner: RingWindow | null;
  title: string;
  className?: string;
  style?: React.CSSProperties;
  svgRef?: React.Ref<SVGSVGElement>;
}) {
  const empty = outer === null && inner === null;
  const width = 2.2;
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      fill="none"
      className={cn("size-4", className)}
      style={style}
      data-style="rings"
      data-empty={empty || undefined}
    >
      <title>{title}</title>
      <Track r={11.5} width={width} empty={empty} />
      {outer === null ? null : <Arc r={11.5} width={width} w={outer} ring="outer" />}
      {empty ? null : <Track r={7.3} width={width} empty={false} parts />}
      {inner === null ? null : <Arc r={7.3} width={width} w={inner} ring="inner" parts />}
    </svg>
  );
}

/**
 * The registered icon component. In the footer's 28 px button it draws at
 * FOOTER_RING_PX; anywhere smaller (the More menu, once the user took the
 * button out of the footer) it keeps the size the host gives.
 */
export function RingIcon({ className }: { className?: string }) {
  const state = useIndicatorState();
  const probe = useRef<SVGSVGElement | null>(null);
  const [large, setLarge] = useState(false);
  useLayoutEffect(() => {
    const button = probe.current?.closest("button");
    const box = button?.getBoundingClientRect();
    setLarge(box !== undefined && box.width >= FOOTER_RING_PX + 2 && box.height >= FOOTER_RING_PX + 2);
  });
  const offset = -(FOOTER_RING_PX - 16) / 2;
  const style: React.CSSProperties | undefined = large
    ? { width: FOOTER_RING_PX, height: FOOTER_RING_PX, margin: offset, flex: "none", maxWidth: "none" }
    : undefined;
  return <Rings svgRef={probe} outer={state.outer ?? null} inner={state.inner ?? null} title={state.title} className={className} style={style} />;
}
