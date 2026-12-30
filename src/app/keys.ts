// Keyboard moves shared by the widgets: arrows inside a row of choices (host
// tabs, the token views' switches), Tab kept inside an open card, and what
// closes one.

import { useEffect, useRef, type KeyboardEvent } from "react";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * For a `tablist` or a `radiogroup`: an arrow moves to the next choice and
 * picks it, past the last one to the first; Home and End go to the ends. The
 * row is one Tab stop: give the chosen button `tabIndex` 0 and the others -1.
 */
export function choiceKeys(e: KeyboardEvent<HTMLElement>): void {
  // With a modifier an arrow is the browser's or bb's (Alt+Left goes back).
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const choices = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=tab], [role=radio]"));
  const at = choices.indexOf(e.target as HTMLElement);
  if (at < 0) return;
  const step = STEP[e.key];
  const to = step !== undefined ? (at + step + choices.length) % choices.length : e.key === "Home" ? 0 : e.key === "End" ? choices.length - 1 : null;
  if (to === null) return;
  e.preventDefault();
  if (to === at) return;
  choices[to]!.focus();
  choices[to]!.click();
}

/** Tab past a card's last control goes to its first, and back: the card is drawn at the page's end, far from what opened it. */
export function loopTab(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
  const stops = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled])")).filter((el) => el.tabIndex >= 0);
  const first = stops[0];
  const last = stops.at(-1);
  if (first === undefined || last === undefined) return;
  const from = e.target;
  // The card itself has the focus when it opened without host tabs.
  const to = e.shiftKey ? (from === first || from === e.currentTarget ? last : null) : from === last ? first : null;
  if (to === null) return;
  e.preventDefault();
  to.focus();
}

/**
 * Closes an open card: Escape with `close(true)`, to give the focus back to
 * what opened it; a press outside `parts` (the card and its button) with
 * `close(false)`, unless `outside` is false.
 */
export function useDismiss(parts: () => readonly (Element | null)[], close: (refocus: boolean) => void, { active = true, outside = true } = {}): void {
  const latest = useRef({ parts, close });
  latest.current = { parts, close };
  useEffect(() => {
    if (!active) return;
    const press = (e: PointerEvent) => {
      if (!latest.current.parts().some((part) => part?.contains(e.target as Node))) latest.current.close(false);
    };
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") latest.current.close(true);
    };
    if (outside) document.addEventListener("pointerdown", press);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("keydown", escape);
    };
  }, [active, outside]);
}
