// The hint for a used-up limit (`quota-hint-model.ts`): a line in the band that
// opens on a press, and the same words in the limits card, which has them with
// the band off too. Text only: it has no action on a provider, an account or a
// thread. Percents are always the share left, whatever `percentMode` says: the
// hint is about what is left. While the limits around it show the share used,
// its rows say so in words.

import { useState } from "react";
import { useBbContext } from "@get-bb/plugin-sdk/app";
import type { LimitsSnapshot } from "../shared/contract";
import { formatPercent } from "../shared/thresholds";
import { formatResetIn, formatSpan, showsLeft, windowLabel } from "./format";
import { useHiddenProviders, useNow, useProviderName, useStrings, useThreadState } from "./hooks";
import type { Strings } from "./i18n";
import { quotaHint, type QuotaCandidate, type QuotaHint } from "./quota-hint-model";
import { PHONE_EDGE_36 } from "./ui";

const left = (c: QuotaCandidate) => formatPercent(100 - c.usedPercent);

function titleOf(s: Strings, { candidates, leftOut }: QuotaHint): string {
  const t = s.quotaHint;
  if (candidates.length > 0) return t.title;
  return leftOut === null ? t.none : leftOut === "stale" ? t.stale : t.unpicked;
}

function Details({ hint, now }: { hint: QuotaHint; now: number }) {
  const s = useStrings();
  const t = s.quotaHint;
  const nameOf = useProviderName();
  const { candidates, availableAt } = hint;
  const pooled = candidates.some((c) => c.pool);
  const source = [hint.host, pooled || hint.pool ? t.pool : null].filter((x) => x !== null).join(" + ");
  const reset = t.ownReset(nameOf(hint.providerId), availableAt === null ? null : formatSpan(s, availableAt - now));
  const notes = [
    candidates.length > 0 ? t.modelsUnchecked : hint.leftOut === null ? t.generalOnly : null,
    candidates.length > 0 && hint.leftOut !== null ? t.someLeftOut : null,
    pooled ? t.poolNewChats : null,
    hint.pool ? t.poolOwn : null,
  ].filter((x) => x !== null);
  return (
    <>
      <p className="text-muted-foreground">{source === "" ? reset : `${source} · ${reset}`}</p>
      {candidates.length === 0 ? null : (
        <ul className="flex flex-col gap-0.5">
          {candidates.map((c) => (
            <li key={c.providerId} className="flex flex-wrap justify-between gap-x-3" data-quota={c.providerId}>
              <span className="font-semibold">
                {nameOf(c.providerId)}
                {c.pool ? ` · ${t.pool}` : ""}
              </span>
              <span className="tabular-nums">
                {windowLabel(s, c.label)} · {showsLeft(s) ? left(c) : s.percentLeft(left(c))} · {formatResetIn(s, c.resetsAt, now) ?? t.resetUnknown}
              </span>
            </li>
          ))}
        </ul>
      )}
      {notes.length === 0 ? null : <p className="text-muted-foreground">{notes.join(" ")}</p>}
    </>
  );
}

/** The band's line: the title with up to two providers and their quota; the rest opens on a press. */
export function BandQuotaHint({ hint, now }: { hint: QuotaHint | null; now: number }) {
  const s = useStrings();
  const nameOf = useProviderName();
  const [open, setOpen] = useState(false);
  if (hint === null) return null;
  return (
    <section className="flex flex-col gap-1" data-testid="quota-hint">
      <button
        type="button"
        className={`flex min-w-0 cursor-pointer items-baseline gap-1.5 py-[3px] text-left max-md:pointer-coarse:py-2 ${PHONE_EDGE_36}`}
        aria-expanded={open}
        title={open ? s.hideDetails : s.showDetails}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden className="w-3 shrink-0 text-muted-foreground">
          {open ? "▾" : "▸"}
        </span>
        <span className="min-w-0 flex-1 tabular-nums">
          <span className="font-semibold">{titleOf(s, hint)}</span>
          {hint.candidates.map((c) => ` · ${nameOf(c.providerId)}\u00a0${left(c)}`).join("")}
        </span>
      </button>
      {open ? (
        <div className="flex flex-col gap-1 pl-4">
          <Details hint={hint} now={now} />
        </div>
      ) : null}
    </section>
  );
}

/** The limits card's block about the open thread, whichever tab the card shows; nothing outside a thread. */
export function CardQuotaHint({ snapshot }: { snapshot: LimitsSnapshot }) {
  const s = useStrings();
  const now = useNow();
  const hidden = useHiddenProviders();
  const { threadId } = useBbContext();
  const thread = useThreadState(threadId).data;
  const hint = quotaHint(snapshot, thread?.threadId === threadId ? thread : undefined, now, hidden);
  if (hint === null) return null;
  const title = titleOf(s, hint);
  return (
    <section className="flex flex-col gap-1 rounded-md border border-border px-2 py-1.5" aria-label={title} data-testid="quota-hint-card">
      <span className="font-semibold">{title}</span>
      <Details hint={hint} now={now} />
    </section>
  );
}
