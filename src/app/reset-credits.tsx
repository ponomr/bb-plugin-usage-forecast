// Codex's reset credits on one host, shared by the limits card and the
// composer band: the pill with the count and the soonest expiry, the list of
// credits it opens, and the Reset button with its inline question.

import { useState } from "react";
import type { ResetCreditsSummary } from "../shared/codex-resets";
import { formatClock, formatDay } from "./format";
import { useCodexReset, useStrings } from "./hooks";
import { CHIP, CONTROL_HEIGHT, SMALL_BUTTON, Toned } from "./ui";
import { cn } from "../../lib/utils";
import { Button } from "../../components/ui/button";

/** The credits pill: a chip like the selected host tab, with a lighter fill. */
const PILL_CLASS = `inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-xs ${CHIP} ${CONTROL_HEIGHT} focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring`;

/**
 * Codex's reset credits on this host: a pill with the count and the soonest
 * expiry that opens the list of credits (what each resets, when it expires),
 * and a Reset button that redeems one after an inline question: a credit
 * spent cannot be returned. Shown while credits are left, and after a redeem
 * until the card closes, for its answer.
 */
export function ResetCreditsRow({ credits, hostId, now }: { credits: ResetCreditsSummary | undefined; hostId: string | null; now: number }) {
  const s = useStrings();
  const { reset, pending, message, ok } = useCodexReset();
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  const available = credits?.available ?? 0;
  if (hostId === null || (available === 0 && message === null && !pending)) return null;
  const closest = credits?.nextExpiresAt == null ? null : formatDay(s, credits.nextExpiresAt, now);
  const list = credits?.credits ?? [];
  return (
    <div className="flex flex-col gap-1" data-testid="codex-resets">
      {available > 0 ? (
        <span className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={PILL_CLASS}
            data-testid="codex-resets-pill"
            aria-expanded={open}
            aria-label={s.resetList(open)}
            disabled={list.length === 0}
            onClick={() => setOpen(!open)}
          >
            <span className="shrink-0">{s.resetCount(available)}</span>
            {closest === null ? null : <span className="min-w-0 truncate">· {s.resetClosest(closest)}</span>}
            {list.length === 0 ? null : (
              <span aria-hidden className={cn("shrink-0 text-[10px] transition-transform", open && "rotate-180")}>
                ▾
              </span>
            )}
          </button>
          {asking ? null : (
            <Button
              size="sm"
              variant="outline"
              className={cn("ml-auto shrink-0", SMALL_BUTTON)}
              disabled={pending}
              onClick={() => setAsking(true)}
            >
              {pending ? s.resetting : s.resetUse}
            </Button>
          )}
        </span>
      ) : null}
      {open && available > 0 ? (
        <ul className="flex flex-col gap-0.5 pl-2" data-testid="codex-resets-list">
          {list.map((c, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2">
              <span className="min-w-0">{s.resetItemTitle(c.title)}</span>
              <span className="ml-auto shrink-0 text-muted-foreground">
                {s.resetItemExpires(c.expiresAt === null ? null : formatClock(s, c.expiresAt, now))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {asking ? (
        <span className="flex flex-col gap-1" role="alert">
          <Toned tone="amber">{s.resetConfirm(available)}</Toned>
          <span className="flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="outline"
              className={SMALL_BUTTON}
              onClick={() => {
                setAsking(false);
                reset(hostId);
              }}
            >
              {s.resetConfirmYes}
            </Button>
            <Button size="sm" variant="ghost" className={SMALL_BUTTON} onClick={() => setAsking(false)}>
              {s.resetConfirmNo}
            </Button>
          </span>
        </span>
      ) : null}
      {available === 0 && pending ? <span className="text-muted-foreground">{s.resetting}</span> : null}
      {message === null ? null : (
        <Toned tone={ok ? "normal" : "amber"}>
          <span data-testid="codex-reset-result">{message}</span>
        </Toned>
      )}
    </div>
  );
}
