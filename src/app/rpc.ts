// Query and mutation hooks over `useRpc` for Cloudroom's plugin SDK 0.6.x,
// which has no `experimental_useRpcQuery` / `experimental_useRpcMutation`.
// One cache per app, keyed by method and input, so every component that reads
// the snapshot shares one request. The server's invalidations arrive as a
// realtime signal on INVALIDATE_CHANNEL and refetch the matching queries.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { z } from "zod";
import { INVALIDATE_CHANNEL, usageForecastContract, type UsageForecastContract } from "../shared/contract";

type C = UsageForecastContract;
type Method = Extract<keyof C, string>;
type Input<M extends Method> = z.input<C[M]["input"]>;
type Output<M extends Method> = z.output<C[M]["output"]>;
type Client = { call(method: string, input: unknown): Promise<unknown> };

interface Snap {
  data: unknown;
  error: Error | null;
}

interface Entry {
  method: Method;
  input: unknown;
  tags: string[];
  snap: Snap;
  inflight: Promise<void> | null;
  /** Set by an invalidation that found no mounted reader. */
  stale: boolean;
  listeners: Set<() => void>;
}

const entries = new Map<string, Entry>();
let client: Client | null = null;

const keyOf = (method: string, input: unknown) => `${method}:${JSON.stringify(input ?? null)}`;
const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

function entryFor(method: Method, input: unknown): Entry {
  const key = keyOf(method, input);
  let entry = entries.get(key);
  if (entry === undefined) {
    const tagsOf = (usageForecastContract[method] as { tags?: (input: never) => string[] }).tags;
    entry = {
      method,
      input,
      tags: tagsOf === undefined ? [] : tagsOf(input as never),
      snap: { data: undefined, error: null },
      inflight: null,
      stale: true,
      listeners: new Set(),
    };
    entries.set(key, entry);
  }
  return entry;
}

function setSnap(entry: Entry, snap: Snap) {
  entry.snap = snap;
  for (const listener of entry.listeners) listener();
}

// Answers that land within one timer tick render together, so a component
// reading several queries does not show a half-loaded state in between.
const landed = new Map<Entry, Snap>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function land(entry: Entry, snap: Snap) {
  landed.set(entry, snap);
  flushTimer ??= setTimeout(() => {
    flushTimer = null;
    const batch = [...landed];
    landed.clear();
    for (const [e, s] of batch) setSnap(e, s);
  }, 0);
}

function fetchEntry(entry: Entry): Promise<void> {
  if (entry.inflight !== null) return entry.inflight;
  if (client === null) return Promise.resolve();
  entry.stale = false;
  entry.inflight = client
    .call(entry.method, entry.input)
    .then(
      (data) => land(entry, { data, error: null }),
      (e: unknown) => land(entry, { data: entry.snap.data, error: toError(e) }),
    )
    .finally(() => {
      entry.inflight = null;
    });
  return entry.inflight;
}

/** Refetches the queries with any of `tags` (all for null); unread ones refetch on their next mount. */
export function invalidateQueries(tags: readonly string[] | null) {
  for (const entry of entries.values()) {
    if (tags !== null && !entry.tags.some((t) => tags.includes(t))) continue;
    if (entry.listeners.size > 0) void fetchEntry(entry);
    else entry.stale = true;
  }
}

/** Drops the cache; for tests, whose renders share this module. */
export function clearQueryCache() {
  entries.clear();
  landed.clear();
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = null;
}

function useClient() {
  const rpc = useRpc<C>() as unknown as Client;
  client = rpc;
  useRealtime(INVALIDATE_CHANNEL, (payload) => {
    const tags = (payload as { tags?: unknown } | null)?.tags;
    invalidateQueries(Array.isArray(tags) ? tags.filter((t): t is string => typeof t === "string") : null);
  });
  return rpc;
}

export interface Query<T> {
  data: T | undefined;
  error: Error | null;
  refetch(): Promise<void>;
}

const EMPTY: Snap = { data: undefined, error: null };
const noop = () => () => undefined;

export function useRpcQuery<M extends Method>(args: { method: M; input: Input<M>; enabled?: boolean }): Query<Output<M>> {
  useClient();
  const enabled = args.enabled !== false;
  const entry = entryFor(args.method, args.input);
  const subscribe = useCallback(
    (listener: () => void) => {
      entry.listeners.add(listener);
      return () => entry.listeners.delete(listener);
    },
    [entry],
  );
  const snap = useSyncExternalStore(
    enabled ? subscribe : noop,
    () => (enabled ? entry.snap : EMPTY),
    () => (enabled ? entry.snap : EMPTY),
  );
  useEffect(() => {
    if (enabled && entry.stale) void fetchEntry(entry);
  }, [enabled, entry]);
  const refetch = useCallback(() => (enabled ? fetchEntry(entry) : Promise.resolve()), [enabled, entry]);
  return useMemo(() => ({ data: snap.data as Output<M> | undefined, error: snap.error, refetch }), [snap, refetch]);
}

export interface QueryCache {
  /** Rewrites a cached query's data in place, before the server answers. */
  update<M extends Method>(method: M, input: Input<M>, fn: (current: Output<M>) => Output<M>): void;
}

export interface Mutation<M extends Method> {
  mutate(input: Input<M>): Promise<Output<M>>;
  isPending: boolean;
}

export function useRpcMutation<M extends Method>(args: {
  method: M;
  optimistic?: (input: Input<M>, cache: QueryCache) => void;
}): Mutation<M> {
  const rpc = useClient();
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const optimistic = useRef(args.optimistic);
  optimistic.current = args.optimistic;
  const [pending, setPending] = useState(0);
  const { method } = args;
  const mutate = useCallback(
    async (input: Input<M>) => {
      const touched: Entry[] = [];
      optimistic.current?.(input, {
        update(m, i, fn) {
          const entry = entries.get(keyOf(m, i));
          if (entry === undefined || entry.snap.data === undefined) return;
          touched.push(entry);
          setSnap(entry, { ...entry.snap, data: fn(entry.snap.data as never) });
        },
      });
      setPending((n) => n + 1);
      try {
        return (await rpcRef.current.call(method, input)) as Output<M>;
      } catch (e) {
        // Undo the optimistic write with the server's state.
        for (const entry of touched) void fetchEntry(entry);
        throw e;
      } finally {
        setPending((n) => n - 1);
      }
    },
    [method],
  );
  return useMemo(() => ({ mutate, isPending: pending > 0 }), [mutate, pending]);
}
