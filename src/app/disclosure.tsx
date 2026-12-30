import { useState, type ReactNode } from "react";
import { useStrings } from "./hooks";
import { PHONE_EDGE_36 } from "./ui";

/** A one-line row of the band that opens its content on tap; closed by default. */
export function Disclosure({ summary, children, ...rest }: { summary: ReactNode; children: ReactNode; "data-provider"?: string; "data-testid"?: string }) {
  const s = useStrings();
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-1" {...rest}>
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
        <span className="min-w-0 flex-1">{summary}</span>
      </button>
      {open ? <div className="pl-4">{children}</div> : null}
    </section>
  );
}
