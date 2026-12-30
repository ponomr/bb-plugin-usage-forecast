// Token totals on the server: one writer over `tokens:hours`, `tokens:days`
// and `tokens:threads`. Live reads come from `thread.idle`; the first
// collection walks every thread once, and so does the count of the threads
// that ended before the buckets begin (`collectOld`). Both go through one promise chain, so a
// read-modify-write never interleaves with another. Every failure is caught
// and logged with the thread id and the error class only (R12, R13).

import {
  addOldThread,
  applyEvents,
  countedFrom,
  dayStart,
  projectSums,
  sumByBounds,
  sumSince,
  byTokens,
  threadSums,
  threadWindowSums,
  TOKEN_RETENTION_MS,
  TOKEN_VALUE_BYTES,
  tokenEventFromRow,
  withOutSince,
  type TokenEvent,
  type TokenPair,
  type ThreadSum,
  type TokenState,
} from "../shared/tokens";
import {
  addCost,
  costByBounds,
  costOf,
  costSince,
  coverageByBounds,
  emptyCostState,
  fitCost,
  reconciled,
  threadCost,
  threadPeriodCost,
  withCounted,
  withGap,
  withHistory,
  withoutCovered,
  withPartialThread,
  withUnpriced,
  type CostState,
  type ModelGrowth,
  type Price,
} from "../shared/costs";
import type { TokenDays, TokenMarks, TokenProjects, TokenProjectThreads, TokenProjectThreadsInput, Tokens, TokenThreads } from "../shared/contract";
import { beganEmpty, modelOfReading, provenTurn, TURN_LOG_TYPES, TURN_REQUEST } from "../shared/turn-proof";
import { errorClass } from "../shared/messages";
import type { Storage } from "./storage";
import { readThreadInfo, type ThreadsSdk } from "./threads";
import { DAY_MS } from "../shared/windows";

const TOKEN_TYPES: ["thread/tokenUsage/updated"] = ["thread/tokenUsage/updated"];
/** The turn events read to find the model of an unproven growth's own turn. */
const MODEL_ROWS = 20;
/** Pages of turn events read for one proof; a longer log leaves the turn unproven. */
const PROOF_PAGES = 3;
/** The host's cap for `threads.events.list`. */
const EVENTS_PAGE = 100;
const LIST_PAGE = 200;
/** Pause between threads of the first collection. */
export const BACKFILL_PAUSE_MS = 50;
/** During the first collection the app is told at most this often. */
const BACKFILL_INVALIDATE_MS = 10_000;

/** `projects.list`: `includePersonal` adds the personal project, which holds the threads outside any project. */
export interface ProjectsSdk {
  list(args: { includePersonal: boolean }): Promise<unknown>;
}

interface TokenCounterDeps {
  threads: Pick<ThreadsSdk, "get" | "list" | "events">;
  projects: ProjectsSdk;
  storage: Pick<Storage, "tokenState" | "setTokenHours" | "setTokenThreads" | "setTokenDays" | "costState" | "setCostState">;
  /** Prices a thread's growth (`apiCost`); without it nothing is priced. */
  costs?: { enabled(): Promise<boolean>; priceOf(model: string): Promise<Price | null> };
  /** Called after a write that grew a bucket (throttled during the first collection). */
  invalidate: () => void;
  log: { info(message: string): void; warn(message: string): void };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Thread titles kept in memory for the most-tokens list. */
const TITLE_CACHE = 200;
/** The thread-to-project index is read again after this long… */
const PROJECT_INDEX_MS = 10 * 60_000;
/** …or sooner, but not more often than this, when a counted thread is missing from it. */
const PROJECT_INDEX_MISS_MS = 60_000;
/** The most projects one answer carries. */
const TOKEN_PROJECTS_MAX = 100;

/** Each listed thread with its project (null without one) and each project's name; `at` is when it was read. */
interface ProjectIndex {
  at: number;
  threads: Map<string, ThreadInfo & { projectId: string | null }>;
  projects: Map<string, { name: string | null; personal: boolean }>;
}

/** A thread's growth on its way to the cost ledger. */
interface Counted {
  threadId: string;
  providerId: string;
  growth: NonNullable<ReturnType<typeof applyEvents>["growth"]>;
  /** The newest token-usage row, which the growth ends with. */
  reading: unknown;
  /** The thread's entry before the growth; undefined for its first. */
  before: TokenState["threads"][string] | undefined;
  /** The thread as `threads.get` or `threads.list` gave it. */
  info: unknown;
}

interface ThreadInfo {
  title: string | null;
  /** `originPluginId` of the thread: `automations` for a scheduled run. */
  origin: string | null;
}

/** A thread's title, or bb's fallback for one, and its origin, as `threads.get` and `threads.list` give them. */
function infoOf(thread: unknown): ThreadInfo {
  const t = thread as { title?: unknown; titleFallback?: unknown; originPluginId?: unknown } | null;
  const text = [t?.title, t?.titleFallback].find((x): x is string => typeof x === "string" && x.trim() !== "");
  return { title: text === undefined ? null : text.trim(), origin: typeof t?.originPluginId === "string" ? t.originPluginId : null };
}

/** What the most-tokens RPCs sum: a period from `from`, or each provider's window; without the hidden providers. */
interface SumsAsked {
  from: number | null;
  windows?: Readonly<Record<string, number>>;
  hidden?: readonly string[];
}

function askedSums(state: TokenState, { from, windows, hidden = [] }: SumsAsked): ThreadSum[] {
  const sums = windows === undefined ? threadSums(state, from) : threadWindowSums(state, windows);
  return sums.filter((r) => !hidden.includes(r.providerId));
}

/** The plugin id bb's automations start their runs with. */
const AUTOMATIONS_PLUGIN_ID = "automations";
/** How many rows per asked row are read to find the runs of one automation. */
const AUTOMATION_LOOKAHEAD = 3;

type TopRow = TokenThreads["threads"][number];

/**
 * Rows in token order with titles; the runs of one automation (same
 * provider and title, started by bb's automations) merge into the first,
 * which takes the newest run's id and time, the sum and the run count.
 */
export function groupAutomationRuns(rows: ReadonlyArray<{ row: ThreadSum & { cost?: number }; info: ThreadInfo }>): TopRow[] {
  const out: TopRow[] = [];
  const groups = new Map<string, TopRow>();
  for (const { row, info } of rows) {
    const key = info.origin === AUTOMATIONS_PLUGIN_ID && info.title !== null ? `${row.providerId}\n${info.title}` : null;
    const group = key === null ? undefined : groups.get(key);
    if (group === undefined) {
      const next: TopRow = { ...row, title: info.title };
      out.push(next);
      if (key !== null) groups.set(key, next);
      continue;
    }
    group.all += row.all;
    if (row.cost !== undefined) group.cost = (group.cost ?? 0) + row.cost;
    group.estimated ||= row.estimated;
    group.runs = (group.runs ?? 1) + 1;
    if (row.updatedAt > group.updatedAt) {
      group.updatedAt = row.updatedAt;
      group.threadId = row.threadId;
    }
  }
  return out.sort((a, b) => b.all - a.all || b.updatedAt - a.updatedAt);
}

export interface TokenThreadRow extends TokenPair {
  threadId: string;
  providerId: string;
  updatedAt: number;
}

/** How far a walk over the threads is: threads read, skipped after a failure, and those that added tokens. */
interface WalkProgress {
  read: number;
  failed: number;
  counted: number;
}

const sleepFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function createdAtOf(thread: unknown): number | null {
  const value = (thread as { createdAt?: unknown } | null)?.createdAt;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export class TokenCounter {
  private state: TokenState | null = null;
  private costs: CostState | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private backfilling = false;
  private collectingOld = false;
  private readonly titles = new Map<string, ThreadInfo>();
  private projectIndex: ProjectIndex | null = null;
  private projectIndexing: Promise<ProjectIndex> | null = null;
  private lastInvalidateAt = -Infinity;
  private pendingInvalidate = false;
  private disposed = false;
  /** What each thread's last finished turn cost, while it is proven and no newer turn began. In memory only. */
  private readonly lastTurns = new Map<string, number>();
  /** Turns begun per thread since the start, to tell a turn that began while the one before was being counted. */
  private readonly begun = new Map<string, number>();

  constructor(private readonly deps: TokenCounterDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** Runs `task` after every earlier one; its failure does not break the chain. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async loaded(): Promise<TokenState> {
    // Deciding `outSince` here keeps it from the first load on; it is stored with the next write.
    if (this.state === null) this.state = withOutSince(await this.deps.storage.tokenState(), this.now());
    return this.state;
  }

  dispose(): void {
    this.disposed = true;
  }

  /** `thread.active` handler: the last turn's cost shows until the next one begins, however that one ends. */
  onActive(threadId: string): void {
    this.begun.set(threadId, (this.begun.get(threadId) ?? 0) + 1);
    if (this.lastTurns.delete(threadId)) this.notify();
  }

  /** `thread.idle` handler. Never throws. */
  async onIdle(threadId: string): Promise<void> {
    const begun = this.begun.get(threadId);
    try {
      const counted = await this.serial(async () => {
        const grew = await this.ingestThread(threadId, null);
        if (this.begun.get(threadId) !== begun) this.lastTurns.delete(threadId);
        return grew;
      });
      if (counted) this.notify();
    } catch (cause) {
      this.deps.log.warn(`token count failed for ${threadId}: ${errorClass(cause)}`);
    }
  }

  /**
   * Reads a thread's token-usage events and applies them. A thread in the
   * table needs only its newest event; a new one is paged through in full.
   * `listed` is the thread as `threads.list` gave it, which saves a `get`.
   * Returns true when a bucket grew.
   */
  private async ingestThread(threadId: string, listed: unknown): Promise<boolean> {
    const state = await this.loaded();
    // Before the tokens grow: the ledger is held against them as it is read.
    await this.loadedCosts().catch(() => undefined);
    const info = listed ?? (await this.deps.threads.get({ threadId }));
    const { providerId } = readThreadInfo(info);
    if (providerId === null) return false;
    const known = Object.hasOwn(state.threads, threadId);
    const rows = known ? await this.newestRow(threadId) : await this.allRows(threadId);
    const events = rows.map(tokenEventFromRow).filter((e): e is TokenEvent => e !== null);
    if (events.length === 0) return false;
    const { state: next, counted, growth } = applyEvents(state, { threadId, providerId, createdAt: createdAtOf(info) }, events, this.now(), TOKEN_VALUE_BYTES);
    await this.write(state, next);
    if (growth !== null) {
      const newest = rows.reduce((a, b) => ((b as { seq: number }).seq > (a as { seq: number }).seq ? b : a));
      await this.bookCost({ threadId, providerId, growth, reading: newest, before: state.threads[threadId], info }, next);
    }
    return counted;
  }

  private async loadedCosts(): Promise<CostState> {
    const state = await this.loaded();
    this.costs ??= reconciled(withHistory(await this.deps.storage.costState()), state, this.now());
    return this.costs;
  }

  /**
   * Prices the growth by the model of its own turn, and any earlier growth
   * whose model has a price by now; the rest waits in the ledger. Growth left
   * out (costs off, no model, a failure) is marked, so a window, a period or
   * a thread that holds it says so.
   */
  private async bookCost(counted: Counted, tokens: TokenState): Promise<void> {
    const costs = this.deps.costs;
    if (costs === undefined) return;
    const { threadId, providerId, growth } = counted;
    this.lastTurns.delete(threadId);
    try {
      if (!(await costs.enabled())) return await this.markGap(providerId, growth, threadId);
      const loaded = await this.loadedCosts();
      const turn = await this.proofOf(loaded, counted);
      let next = withCounted(turn === null ? withoutCovered(loaded, threadId) : { ...loaded, covered: { ...loaded.covered, [threadId]: [tokens.threads[threadId]?.sumAll ?? 0, turn.completed] } }, providerId, growth.all);
      const growths = [...(next.unpriced ?? [])];
      const own: ModelGrowth | null = turn?.model == null ? null : { ...growth, model: turn.model, providerId, threadId };
      const model = own?.model ?? (await this.modelOf(counted));
      if (own !== null) growths.push(own);
      else if (model !== null) growths.push({ ...growth, model, providerId, threadId });
      else next = withPartialThread(withGap(next, providerId, growth.at), threadId);
      const waiting: ModelGrowth[] = [];
      let lastTurn: number | null = null;
      let repriced = false;
      for (const g of growths) {
        const price = await costs.priceOf(g.model);
        const usd = price === null ? 0 : costOf(g, price);
        if (price === null) waiting.push(g);
        else if (usd > 0) next = addCost(next, { providerId: g.providerId, threadId: g.threadId, at: g.at, usd }, tokens.threads, this.now(), TOKEN_VALUE_BYTES);
        // A model with no price of its own for cache reads counts them at the input price: too rough for one turn.
        if (g === own) lastTurn = price !== null && usd > 0 && !(g.all > g.work && price.cacheRead === price.input) ? usd : null;
        else if (g.threadId === threadId && price !== null) repriced = true;
      }
      next = fitCost(withUnpriced(next, waiting, this.now()), tokens.threads, this.now(), TOKEN_VALUE_BYTES);
      await this.deps.storage.setCostState(next);
      this.costs = next;
      if (lastTurn !== null && !repriced) this.lastTurns.set(threadId, lastTurn);
    } catch (cause) {
      this.deps.log.warn(`token cost skipped for ${threadId}: ${errorClass(cause)}`);
      await this.markGap(providerId, growth, threadId).catch(() => undefined);
    }
  }

  /** The growth's own turn when it is proven, and so was every turn of the thread before it. */
  private async proofOf(costs: CostState, { threadId, providerId, growth, reading, before, info }: Counted): Promise<ReturnType<typeof provenTurn>> {
    const covered = costs.covered?.[threadId];
    if (before === undefined ? !beganEmpty(info) : covered === undefined || covered[0] !== before.sumAll || before.out === null) return null;
    const from = covered?.[1] ?? 0;
    const log = await this.turnLog(threadId, from);
    const base = before === undefined ? null : { work: before.work, all: before.all, out: before.out ?? 0 };
    return log === null ? null : provenTurn({ providerId, reading, log, from, base, growth });
  }

  /** The thread's turn events from `from` on, that one included; null when there are too many. */
  private async turnLog(threadId: string, from: number): Promise<unknown[] | null> {
    const rows: unknown[] = [];
    let after = from - 1;
    for (let i = 0; i < PROOF_PAGES; i++) {
      const page = await this.deps.threads.events({ threadId, types: TURN_LOG_TYPES, order: "asc", limit: String(EVENTS_PAGE), ...(after < 0 ? {} : { afterSeq: String(after) }) });
      if (!Array.isArray(page)) return null;
      rows.push(...page);
      const last = (page.at(-1) as { seq?: unknown } | undefined)?.seq;
      if (page.length < EVENTS_PAGE) return rows;
      if (typeof last !== "number") return null;
      after = last;
    }
    return null;
  }

  /** Marks growth that is never priced; `threadId` is the thread whose cost misses it. */
  private async markGap(providerId: string, { at, all }: { at: number; all: number }, threadId: string | null = null): Promise<void> {
    const gap = withGap(withCounted(await this.loadedCosts(), providerId, all), providerId, at);
    const next = threadId === null ? gap : withPartialThread(gap, threadId);
    // In memory first: a failed write is made up for by the next one.
    this.costs = next;
    await this.deps.storage.setCostState(next);
  }

  /** The model of the reading's own turn, else of the thread's newest turn request (`execution.model`), or null. */
  private async modelOf({ threadId, reading }: Counted): Promise<string | null> {
    const page = await this.deps.threads.events({ threadId, types: TURN_LOG_TYPES, order: "desc", limit: String(MODEL_ROWS) });
    if (!Array.isArray(page)) return null;
    if (page.some((row) => (row as { type?: unknown } | null)?.type === TURN_REQUEST)) return modelOfReading(reading, page);
    // Turns bb began by itself, or a turn's nested ones, filled the page.
    const request = await this.deps.threads.events({ threadId, types: [TURN_REQUEST], order: "desc", limit: "1" });
    return Array.isArray(request) ? modelOfReading(reading, [...page, ...request]) : null;
  }

  private async newestRow(threadId: string): Promise<unknown[]> {
    const page = await this.deps.threads.events({ threadId, types: TOKEN_TYPES, order: "desc", limit: "1" });
    return Array.isArray(page) ? page : [];
  }

  private async allRows(threadId: string): Promise<unknown[]> {
    const rows: unknown[] = [];
    let afterSeq: string | undefined;
    for (;;) {
      const page = await this.deps.threads.events({
        threadId,
        types: TOKEN_TYPES,
        order: "asc",
        limit: String(EVENTS_PAGE),
        ...(afterSeq === undefined ? {} : { afterSeq }),
      });
      if (!Array.isArray(page) || page.length === 0) break;
      rows.push(...page);
      const last = (page.at(-1) as { seq?: unknown }).seq;
      if (page.length < EVENTS_PAGE || typeof last !== "number") break;
      afterSeq = String(last);
    }
    return rows;
  }

  /**
   * Writes the parts that changed; the in-memory state moves only after both
   * writes succeed, so a failure is retried from the old state. The threads
   * go first: a reload between the two writes then undercounts, never counts
   * twice.
   */
  private async write(before: TokenState, next: TokenState): Promise<void> {
    if (next === before) return;
    await this.deps.storage.setTokenThreads(next);
    if (next.hours !== before.hours) await this.deps.storage.setTokenHours(next.hours);
    if (next.days !== before.days) await this.deps.storage.setTokenDays(next.days);
    this.state = next;
  }

  private notify(): void {
    if (!this.backfilling) {
      this.deps.invalidate();
      return;
    }
    const now = this.now();
    if (now - this.lastInvalidateAt >= BACKFILL_INVALIDATE_MS) {
      this.lastInvalidateAt = now;
      this.pendingInvalidate = false;
      this.deps.invalidate();
    } else {
      this.pendingInvalidate = true;
    }
  }

  /**
   * R5: the first collection, once. Walks every thread (archived and hidden
   * included), one at a time; a thread that fails is skipped and counted.
   * Never throws and never runs twice at once.
   */
  async backfill(): Promise<void> {
    if (this.backfilling) return;
    this.backfilling = true;
    try {
      const start = await this.serial(async () => {
        const state = await this.loaded();
        if (state.backfill.done) return false;
        // A reload before completion starts again; R2 keeps the result the same.
        await this.write(state, { ...state, backfill: { done: false, threadsRead: 0, threadsFailed: 0, startedAt: this.now() } });
        return true;
      });
      if (!start) return;
      const walked = await this.walk(
        "token collection",
        async (threadId, thread) => {
          const counted = await this.serial(() => this.ingestThread(threadId, thread));
          if (counted) this.notify();
          return counted;
        },
        ({ read, failed }) =>
          this.serial(async () => {
            const state = await this.loaded();
            await this.write(state, { ...state, backfill: { ...state.backfill, threadsRead: read, threadsFailed: failed } });
          }),
      );
      if (walked === null) return;
      const { read, failed, counted } = walked;
      await this.serial(async () => {
        const state = await this.loaded();
        await this.write(state, { ...state, backfill: { ...state.backfill, done: true, threadsRead: read, threadsFailed: failed } });
      });
      this.deps.log.info(`token collection done: ${read} threads read, ${failed} failed`);
      if (counted > 0 || this.pendingInvalidate) this.deps.invalidate();
      this.pendingInvalidate = false;
    } catch (cause) {
      this.deps.log.warn(`token collection stopped: ${errorClass(cause)}`);
    } finally {
      this.backfilling = false;
    }
  }

  /**
   * Once, after the first collection: every thread that is not in the table
   * and whose newest event came before the earliest bucket was never counted
   * (it ended before the plugin's history begins), so its total goes to the
   * day of that event (`addOldThread`). Never throws and never runs twice at once.
   */
  async collectOld(): Promise<void> {
    if (this.collectingOld) return;
    this.collectingOld = true;
    try {
      const before = await this.serial(async () => {
        const state = await this.loaded();
        if (state.oldThreadsDone || !state.backfill.done) return null;
        return countedFrom(state) ?? this.now() - TOKEN_RETENTION_MS;
      });
      if (before === null) return;
      const walked = await this.walk("old token count", (threadId, thread) =>
        this.serial(async () => {
          const state = await this.loaded();
          if (Object.hasOwn(state.threads, threadId)) return false;
          const { providerId } = readThreadInfo(thread);
          if (providerId === null) return false;
          const event = (await this.newestRow(threadId)).map(tokenEventFromRow).find((e): e is TokenEvent => e !== null);
          if (event === undefined || event.at >= before) return false;
          await this.loadedCosts().catch(() => undefined);
          await this.write(state, addOldThread(state, providerId, event, TOKEN_VALUE_BYTES));
          // These totals are never priced. A day counts by its noon, as in `sumByBounds`.
          if (this.deps.costs !== undefined && event.all > 0) await this.markGap(providerId, { at: dayStart(event.at) + DAY_MS / 2, all: event.all });
          return true;
        }),
      );
      if (walked === null) return;
      const { counted, failed } = walked;
      await this.serial(async () => {
        const state = await this.loaded();
        await this.write(state, { ...state, oldThreadsDone: true });
      });
      this.deps.log.info(`old token count done: ${counted} threads counted, ${failed} failed`);
      if (counted > 0) this.deps.invalidate();
    } catch (cause) {
      this.deps.log.warn(`old token count stopped: ${errorClass(cause)}`);
    } finally {
      this.collectingOld = false;
    }
  }

  /**
   * Every thread of bb (archived and hidden included), one at a time with a
   * pause after each: `count` tells whether it added tokens, `after` sees the
   * progress. A thread that fails is logged as `what` and counted. Null when
   * the plugin was stopped on the way.
   */
  private async walk(
    what: string,
    count: (threadId: string, thread: unknown) => Promise<boolean>,
    after?: (progress: WalkProgress) => Promise<void>,
  ): Promise<WalkProgress | null> {
    const progress: WalkProgress = { read: 0, failed: 0, counted: 0 };
    for (const thread of await this.listAll()) {
      if (this.disposed) return null;
      const threadId = (thread as { id: string }).id;
      try {
        if (await count(threadId, thread)) progress.counted++;
        progress.read++;
      } catch (cause) {
        progress.failed++;
        this.deps.log.warn(`${what} skipped ${threadId}: ${errorClass(cause)}`);
      }
      await after?.(progress);
      await (this.deps.sleep ?? sleepFor)(BACKFILL_PAUSE_MS);
    }
    return progress;
  }

  private async listAll(): Promise<unknown[]> {
    const all: unknown[] = [];
    const seen = new Set<string>();
    for (let offset = 0; ; offset += LIST_PAGE) {
      const page = await this.deps.threads.list({ includeHidden: true, limit: LIST_PAGE, offset });
      if (!Array.isArray(page)) break;
      for (const thread of page) {
        const id = (thread as { id?: unknown } | null)?.id;
        if (typeof id !== "string" || id === "" || seen.has(id)) continue;
        seen.add(id);
        all.push(thread);
      }
      if (page.length < LIST_PAGE) break;
    }
    return all;
  }

  /** R7: the thread's lifetime totals and each provider's sums from the given starts. */
  async view(threadId: string | null, today: number, monthStart: number): Promise<Tokens> {
    const state = await this.serial(() => this.loaded());
    const entry = threadId === null ? undefined : state.threads[threadId];
    const providers = Object.keys(state.hours)
      .sort()
      .map((providerId) => ({
        providerId,
        today: sumSince(state.hours, providerId, today),
        month: sumSince(state.hours, providerId, monthStart),
      }))
      .filter((p) => p.month.all > 0 || p.month.work > 0 || p.today.all > 0);
    const costs = entry === undefined ? null : await this.shownCosts();
    const cost = entry === undefined || costs === null ? undefined : threadCost(costs, threadId!, entry);
    const lastTurnUsd = cost === undefined || cost.partial || cost.since !== null ? undefined : this.lastTurns.get(threadId!);
    return {
      thread: entry === undefined ? null : { work: entry.sumWork, all: entry.sumAll, ...(cost === undefined ? {} : { cost: { ...cost, ...(lastTurnUsd === undefined ? {} : { lastTurnUsd }) } }) },
      providers,
      backfillDone: state.backfill.done,
    };
  }

  /** RPC `tokenDays`: every bucket summed into the intervals of `bounds`. */
  async days(bounds: readonly number[]): Promise<TokenDays> {
    const state = await this.serial(() => this.loaded());
    const view: TokenDays = { providers: sumByBounds(state, bounds), outSince: state.outSince, since: countedFrom(state), backfillDone: state.backfill.done };
    const costs = await this.shownCosts();
    if (costs === null) return view;
    return { ...view, costs: costByBounds(costs, bounds), costSince: costs.since, costCoverage: coverageByBounds(costs, bounds), costReliableFrom: costs.reliableFrom ?? null };
  }

  /** The cost ledger unless `apiCost` is off, else null. */
  private async shownCosts(): Promise<CostState | null> {
    if (this.deps.costs === undefined || !(await this.deps.costs.enabled())) return null;
    return this.serial(() => this.loadedCosts()).catch(() => emptyCostState());
  }

  /** RPC `tokenThreads`: the threads with the most tokens since `from` (null: ever), with their titles. */
  async topThreads({ from, limit, windows, hidden }: SumsAsked & { limit: number }): Promise<TokenThreads> {
    const state = await this.serial(() => this.loaded());
    const sums = askedSums(state, { from, windows, hidden });
    // Runs of one automation become one row; only the leading rows are read,
    // so a run outside them stays out of its row's sum.
    const costs = await this.shownCosts();
    const leading = byTokens(sums)
      .slice(0, limit * AUTOMATION_LOOKAHEAD)
      .map((row) => {
        const cost = costs === null ? undefined : threadPeriodCost(costs.threads[row.threadId], row.all, state.threads[row.threadId]?.sumAll ?? 0);
        return cost === undefined ? row : { ...row, cost };
      });
    const infos = await Promise.all(leading.map(async (row) => ({ row, info: await this.info(row.threadId) })));
    const threads = groupAutomationRuns(infos).slice(0, limit);
    return windows === undefined ? { threads, daysSince: state.threadDaysSince } : { threads, daysSince: state.threadDaysSince, hoursSince: state.threadHoursSince };
  }

  /**
   * RPC `tokenProjects`: the period's thread sums (as `topThreads`) summed by
   * project. Threads bb no longer lists go under a null project.
   */
  async topProjects(asked: SumsAsked): Promise<TokenProjects> {
    const state = await this.serial(() => this.loaded());
    const rows = askedSums(state, asked);
    const index = await this.projectsOf(rows.map((r) => r.threadId));
    const projects = projectSums(rows, (threadId) => index.threads.get(threadId)?.projectId ?? null)
      .slice(0, TOKEN_PROJECTS_MAX)
      .map((p) => {
        const info = p.projectId === null ? undefined : index.projects.get(p.projectId);
        return { ...p, name: info?.name ?? null, personal: info?.personal ?? false };
      });
    return { projects, daysSince: state.threadDaysSince, ...(asked.windows === undefined ? {} : { hoursSince: state.threadHoursSince }) };
  }

  /** RPC `tokenProjectThreads`: the threads behind one row of `topProjects`. Titles come with the project index, so a long list reads no thread. */
  async projectThreads({ projectId, limit, ...asked }: TokenProjectThreadsInput): Promise<TokenProjectThreads> {
    const state = await this.serial(() => this.loaded());
    const sums = askedSums(state, asked);
    const { threads } = await this.projectsOf(sums.map((r) => r.threadId));
    const own = byTokens(sums).filter((r) => (threads.get(r.threadId)?.projectId ?? null) === projectId);
    return {
      threads: own.slice(0, limit).map(({ threadId, providerId, all, estimated }) => {
        const info = threads.get(threadId);
        return { threadId, providerId, all, estimated, title: info?.title ?? null, automated: info?.origin === AUTOMATIONS_PLUGIN_ID, listed: info !== undefined };
      }),
      count: own.length,
      all: own.reduce((sum, r) => sum + r.all, 0),
    };
  }

  /** The project index, read again when stale or, at most once a minute, when a counted thread is missing from it. */
  private async projectsOf(threadIds: readonly string[]): Promise<ProjectIndex> {
    const index = this.projectIndex;
    const age = index === null ? Infinity : this.now() - index.at;
    const missing = index !== null && threadIds.some((id) => !index.threads.has(id));
    if (index !== null && age < PROJECT_INDEX_MS && !(missing && age >= PROJECT_INDEX_MISS_MS)) return index;
    this.projectIndexing ??= this.readProjectIndex().finally(() => {
      this.projectIndexing = null;
    });
    return this.projectIndexing;
  }

  private async readProjectIndex(): Promise<ProjectIndex> {
    const at = this.now();
    const [threads, list] = await Promise.all([this.listAll(), this.deps.projects.list({ includePersonal: true })]);
    const listed: ProjectIndex["threads"] = new Map();
    for (const thread of threads) {
      const { id, projectId } = thread as { id: string; projectId?: unknown };
      listed.set(id, { ...infoOf(thread), projectId: typeof projectId === "string" && projectId !== "" ? projectId : null });
    }
    const projects = new Map<string, { name: string | null; personal: boolean }>();
    for (const project of Array.isArray(list) ? list : []) {
      const p = project as { id?: unknown; name?: unknown; kind?: unknown } | null;
      if (typeof p?.id !== "string") continue;
      const name = typeof p.name === "string" && p.name.trim() !== "" ? p.name.trim() : null;
      projects.set(p.id, { name, personal: p.kind === "personal" });
    }
    this.projectIndex = { at, threads: listed, projects };
    return this.projectIndex;
  }

  /** RPC `tokenMarks`: each provider's tokens, and their cost while `apiCost` is on, from the hour of each mark on. */
  async marks(marks: readonly number[]): Promise<TokenMarks> {
    const state = await this.serial(() => this.loaded());
    const costs = await this.shownCosts();
    const providers = Object.keys(state.hours)
      .sort()
      .map((providerId) => {
        const sums = marks.map((m) => sumSince(state.hours, providerId, m));
        const usd = marks.map((m) => (costs === null ? null : costSince(costs, providerId, m)));
        return { providerId, sums: sums.map((x) => x.all), work: sums.map((x) => x.work), usd };
      })
      .filter((p) => p.sums.some((x) => x > 0));
    return { providers, since: countedFrom(state), backfillDone: state.backfill.done };
  }

  /** The thread's title and the plugin that started it, cached; null fields when it could not be read. */
  private async info(threadId: string): Promise<ThreadInfo> {
    const cached = this.titles.get(threadId);
    if (cached !== undefined) return cached;
    let info: ThreadInfo;
    try {
      info = infoOf(await this.deps.threads.get({ threadId }));
    } catch (cause) {
      this.deps.log.warn(`token thread title skipped ${threadId}: ${errorClass(cause)}`);
      return { title: null, origin: null };
    }
    if (this.titles.size >= TITLE_CACHE) this.titles.delete(this.titles.keys().next().value!);
    this.titles.set(threadId, info);
    return info;
  }

  /** The most recently updated threads, newest first. */
  async recentThreads(limit: number): Promise<TokenThreadRow[]> {
    const state = await this.serial(() => this.loaded());
    return Object.entries(state.threads)
      .map(([threadId, e]) => ({ threadId, providerId: e.providerId, work: e.sumWork, all: e.sumAll, updatedAt: e.updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit);
  }

  async backfillState(): Promise<TokenState["backfill"]> {
    return (await this.serial(() => this.loaded())).backfill;
  }
}
