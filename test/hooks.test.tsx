// @vitest-environment jsdom
// The thread state behind the two countdowns: which answers may show them.

import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useContextState } from "../src/app/hooks";
import type { ThreadState } from "../src/shared/contract";
import { backend, render, T, threadState } from "./app-fixtures";

afterEach(cleanup);

/** Shows the expiry the hook lets through; a press toggles the local «busy». */
function Probe() {
  const [busy, setBusy] = useState(false);
  const { data } = useContextState(T, busy);
  return (
    <button type="button" onClick={() => setBusy(!busy)}>
      {data === undefined ? "loading" : (data.cacheExpiresAt ?? "none")}
    </button>
  );
}

const shown = () => screen.getByRole("button").textContent;

describe("useContextState", () => {
  it("after a turn shows nothing until a fresh answer, not the one from before the turn", async () => {
    const b = backend({ thread: threadState({ cacheExpiresAt: 1 }) });
    render(Probe, {}, b);
    await waitFor(() => expect(shown()).toBe("1"));
    let answer: (state: ThreadState) => void = () => {};
    const pending = new Promise<ThreadState>((resolve) => {
      answer = resolve;
    });
    Object.defineProperty(b, "thread", { get: () => pending });
    fireEvent.click(screen.getByRole("button"));
    expect(shown()).toBe("none");
    fireEvent.click(screen.getByRole("button"));
    await act(async () => {});
    expect(shown()).toBe("none");
    await act(async () => answer(threadState({ cacheExpiresAt: 2 })));
    await waitFor(() => expect(shown()).toBe("2"));
  });

  it("hides the countdown when the read after a turn fails and only the old answer is left", async () => {
    const b = backend({ thread: threadState({ cacheExpiresAt: 1 }) });
    render(Probe, {}, b);
    await waitFor(() => expect(shown()).toBe("1"));
    let reads = 0;
    Object.defineProperty(b, "thread", {
      get: () => {
        reads += 1;
        throw new Error("offline");
      },
    });
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    await act(async () => {});
    expect(shown()).toBe("none");
  });
});
