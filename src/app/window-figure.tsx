// A limit window in the big-numbers style of the limits card and the floating
// widget: its label and the time to its reset over its percent in large type.
// The card shows the 5-hour and weekly windows so, in two columns, and any
// other window (a model's own, like Fable) as a quiet line under them. The
// forecast is the percent's colour; its words are the tooltip.

import type { LimitWindow } from "../shared/contract";
import { formatSpan, limitPercent } from "./format";
import { useStrings } from "./hooks";
import { paceDetails, windowNote, windowView } from "./model";
import { CompactReset, Ink } from "./ui";

function useFigure(w: LimitWindow, now: number) {
  const s = useStrings();
  const view = windowView(w, now);
  return {
    tone: view.tone,
    // A window nobody has used since its last reset has no reset yet: a dash, not 100% left or 0% used.
    percent: w.resetsAt === null && w.usedPercent === 0 ? null : Math.round(limitPercent(s, w.usedPercent)),
    reset: w.resetsAt === null ? null : formatSpan(s, Math.max(0, w.resetsAt - now)),
    title: [windowNote(s, view, now), paceDetails(s, w)].filter((line) => line !== undefined).join("\n"),
  };
}

interface Props {
  window: LimitWindow;
  label: string;
  now: number;
}

/** Label and reset over the percent in large type; a label too long for its column is cut. */
export function WindowFigure({ window: w, label, now }: Props) {
  const { tone, percent, reset, title } = useFigure(w, now);
  return (
    <span className="flex min-w-0 flex-col items-start gap-px" data-window={w.label} title={title}>
      <span className="flex h-4 max-w-full items-baseline gap-[7px] whitespace-nowrap">
        <span className="min-w-0 truncate">{label}</span>
        <CompactReset reset={reset} className="gap-[3px] text-[12px]" />
      </span>
      {percent === null ? (
        <span className="text-[30px] font-bold leading-[34px] text-muted-foreground" data-testid="window-not-started">
          —
        </span>
      ) : (
        <Ink tone={tone} className="text-[30px] font-bold leading-[34px] tabular-nums">
          {percent}
          <span className="ml-px text-base font-semibold opacity-80">%</span>
        </Ink>
      )}
    </span>
  );
}

/** The same window as one line of text: label, percent, reset. */
export function WindowFigureLine({ window: w, label, now }: Props) {
  const { tone, percent, reset, title } = useFigure(w, now);
  return (
    <span className="flex items-baseline gap-[7px] whitespace-nowrap" data-window={w.label} title={title}>
      <span className="min-w-0 truncate">{label}</span>
      {percent === null ? (
        <span className="text-muted-foreground" data-testid="window-not-started">
          —
        </span>
      ) : (
        <Ink tone={tone} className="font-semibold tabular-nums">
          {percent}%
        </Ink>
      )}
      <CompactReset reset={reset} className="gap-[3px] text-[12px]" />
    </span>
  );
}
