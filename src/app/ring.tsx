// One percent as a ring that fills clockwise from the top: a limit window's
// share, in its forecast's tone, or the context's fill. The sidebar ring has
// its own drawing (`ring-icon.tsx`): it renders outside the plugin's CSS.

import type { Tone } from "../shared/thresholds";
import { cn } from "../../lib/utils";
import { clampPercent, INK_CLASS, RING_CLASS } from "./ui";

export function Ring({
  percent,
  tone,
  size,
  width,
  inside,
  tick,
  className,
}: {
  /** Null: no figure yet, a dashed ring. */
  percent: number | null;
  tone: Tone | "context";
  /** The drawing's side in its own units, and in px unless `className` sizes it. */
  size: number;
  width: number;
  /** The font size of the percent written inside; without it the ring is bare. */
  inside?: number;
  /** A mark across the ring at this percent. */
  tick?: number;
  className?: string;
}) {
  const c = size / 2;
  const r = c - width / 2 - 0.25;
  const share = percent === null ? 0 : clampPercent(percent);
  // Nothing left: the whole track says so.
  const out = percent !== null && share === 0 && tone === "red";
  const text = percent === null ? "—" : String(Math.round(percent));
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      className={cn("shrink-0", className)}
      aria-hidden
      data-ring={percent === null ? "none" : Math.round(share)}
      data-tone={tone}
    >
      <circle
        cx={c}
        cy={c}
        r={r}
        className={out ? RING_CLASS.red : undefined}
        strokeOpacity={percent === null || out ? 0.55 : 0.18}
        strokeDasharray={percent === null ? "2.5 2.5" : undefined}
      />
      {share === 0 ? null : (
        <circle cx={c} cy={c} r={r} className={RING_CLASS[tone]} pathLength={100} strokeDasharray={`${share} 100`} transform={`rotate(-90 ${c} ${c})`} />
      )}
      {tick === undefined ? null : <path d={`M${c} 0v${width + 1.2}`} strokeWidth={1.6} transform={`rotate(${clampPercent(tick) * 3.6} ${c} ${c})`} />}
      {inside === undefined ? null : (
        <text
          x={c}
          y={c}
          fill="currentColor"
          stroke="none"
          textAnchor="middle"
          dominantBaseline="central"
          // "100" is a digit longer than any other figure.
          fontSize={text.length > 2 ? inside * 0.83 : inside}
          className={cn("font-semibold tabular-nums", percent === null || tone === "context" ? "text-muted-foreground" : INK_CLASS[tone])}
        >
          {text}
        </text>
      )}
    </svg>
  );
}
