// The open thread's cost at API prices, with the last turn's part of it
// (UF-52): in the expanded band's token line and in the page header.

import type { ThreadCost } from "../shared/contract";
import { formatUsd } from "../shared/costs";
import { threadCostTitle } from "./format";
import { useStrings } from "./hooks";
import { CONTROL_HEIGHT } from "./ui";

/** «≈ $4.27», then «· part of the spending» when tokens are known to be missing from it. */
export function ThreadCostFigure({ cost }: { cost: ThreadCost }) {
  const s = useStrings();
  return (
    <>
      ≈ {formatUsd(cost.usd)}
      {cost.partial ? ` · ${s.costPart}` : null}
    </>
  );
}

/** «≈ $4.27 (+$0.30)»: a button that opens what the part in brackets is. */
export function LastTurnButton({ cost, open, onClick, buttonRef }: { cost: ThreadCost & { lastTurnUsd: number }; open: boolean; onClick: () => void; buttonRef?: React.Ref<HTMLButtonElement> }) {
  const s = useStrings();
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-sm text-muted-foreground tabular-nums underline decoration-dotted underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${CONTROL_HEIGHT}`}
      aria-expanded={open}
      title={threadCostTitle(s, cost)}
      data-testid="last-turn-cost"
      onClick={onClick}
    >
      ≈ {formatUsd(cost.usd)} <span className="text-foreground">(+{formatUsd(cost.lastTurnUsd)})</span>
    </button>
  );
}

export function LastTurnNote({ cost }: { cost: ThreadCost & { lastTurnUsd: number } }) {
  const s = useStrings();
  return (
    <p className="text-muted-foreground text-xs" data-testid="last-turn-note">
      {s.lastTurnNote(formatUsd(cost.lastTurnUsd), formatUsd(cost.usd))}
    </p>
  );
}

export const hasLastTurn = (cost: ThreadCost | null | undefined): cost is ThreadCost & { lastTurnUsd: number } => cost?.lastTurnUsd !== undefined;
