// @vitest-environment jsdom
// The query cache over `useRpc` (src/app/rpc.ts): a shared request per query
// and a refetch on the server's realtime invalidation.

import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Banner } from "../src/app/banner";
import { INVALIDATE_CHANNEL, LIMITS_TAG, threadTag, TOKENS_TAG } from "../src/shared/contract";
import { backend, callsTo, render, T } from "./app-fixtures";

afterEach(cleanup);

describe("rpc query cache", () => {
  it("refetches the queries with an invalidated tag, and all of them for null", async () => {
    const b = backend();
    const slot = render(Banner, {}, b);
    await screen.findByRole("button", { name: "Show details" });
    await waitFor(() => expect(callsTo(b, "thread")).toHaveLength(1));
    expect(callsTo(b, "snapshot")).toHaveLength(1);

    await slot.emitRealtime(INVALIDATE_CHANNEL, { tags: [TOKENS_TAG] });
    await slot.emitRealtime(INVALIDATE_CHANNEL, { tags: [threadTag("thr_other")] });
    expect(callsTo(b, "snapshot")).toHaveLength(1);
    expect(callsTo(b, "thread")).toHaveLength(1);

    await slot.emitRealtime(INVALIDATE_CHANNEL, { tags: [LIMITS_TAG] });
    await waitFor(() => expect(callsTo(b, "snapshot")).toHaveLength(2));
    expect(callsTo(b, "thread")).toHaveLength(1);

    await slot.emitRealtime(INVALIDATE_CHANNEL, { tags: [threadTag(T)] });
    await waitFor(() => expect(callsTo(b, "thread")).toHaveLength(2));

    await slot.emitRealtime(INVALIDATE_CHANNEL, { tags: null });
    await waitFor(() => expect(callsTo(b, "snapshot")).toHaveLength(3));
    await waitFor(() => expect(callsTo(b, "thread")).toHaveLength(3));
  });
});
