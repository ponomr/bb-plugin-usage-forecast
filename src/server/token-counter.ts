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
  projectSums,
  sumByBounds,
  sumSince,
  byTokens,
  threadSums,
  threadWindowSums,
  TOKEN_RETENTION_MS,
  tokenEventFromRow,
  withOutSince,
  type ProjectSum,
  type ProviderDays,
  type TokenEvent,
  type TokenPair,
  type ThreadSum,
  type TokenState,
} from "../shared/tokens";
import { addCost, costByBounds, costOf, emptyCostState, missedGrowth, threadCost, threadPeriodCost, withUnpriced, type CostState, type ModelGrowth, type Price, type ProviderCosts } from "../shared/costs";
import type { ThreadCost } from "../shared/contract";
import { MAX_VALUE_BYTES, type Storage } from "./storage";
import { readThreadInfo, type ThreadsSdk } from "./threads";

const TOKEN_TYPES: ["thread/tokenUsage/updated"] = ["thread/tokenUsage/updated"];
const TURN_TYPES: ["client/turn/requested"] = ["client/turn/requested"];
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
  /** Prices a thread's growth (`apiPrices`); without it nothing is priced. */
  costs?: { enabled(): Promise<boolean>; priceOf(model: string): Promise<Price | null> };
  /** Called after a write that grew a bucket (throttled during the first collection). */
  invalidate: () => void;
  log: { info(message: string): void; warn(message: string): void };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface TokenView {
  thread: (TokenPair & { cost?: ThreadCost }) | null;
  providers: Array<{ providerId: string; today: TokenPair; month: TokenPair }>;
  backfillDone: boolean;
}

/** RPC `tokenDays`: the buckets summed into the caller's local days. */
export interface TokenDaysView {
  providers: ProviderDays[];
  outSince: number | null;
  /** The start of the earliest bucket; null with none. */
  since: number | null;
  backfillDone: boolean;
  costs?: ProviderCosts[];
  costSince?: number | null;
}

/** RPC `tokenThreads`. */
export interface TokenThreadsView {
  threads: Array<{ threadId: string; providerId: string; title: string | null; all: number; updatedAt: number; estimated: boolean; runs?: number; cost?: number }>;
  daysSince: number | null;
  hoursSince?: number | null;
}

/** RPC `tokenProjects`. */
export interface TokenProjectsView {
  projects: Array<ProjectSum & { name: string | null; personal: boolean }>;
  daysSince: number | null;
}

/** RPC `tokenMarks`. */
export interface TokenMarksView {
  providers: Array<{ providerId: string; sums: number[] }>;
  since: number | null;
  backfillDone: boolean;
}

/** Thread titles kept in memory for the most-tokens list. */
const TITLE_CACHE = 200;
/** The thread-to-project index is read again after this long… */
const PROJECT_INDEX_MS = 10 * 60_000;
/** …or sooner, but not more often than this, when a counted thread is missing from it. */
const PROJECT_INDEX_MISS_MS = 60_000;
/** The most projects one answer carries. */
const TOKEN_PROJECTS_MAX = 100;

/** Each listed thread's project and each project's name; `at` is when it was read. */
interface ProjectIndex {
  at: number;
  threadProject: Map<string, string>;
  projects: Map<string, { name: string | null; personal: boolean }>;
}

interface ThreadInfo {
  title: string | null;
  /** `originPluginId` of the thread: `automations` for a scheduled run. */
  origin: string | null;
}

/** The plugin id bb's automations start their runs with. */
const AUTOMATIONS_PLUGIN_ID = "automations";
/** How many rows per asked row are read to find the runs of one automation. */
const AUTOMATION_LOOKAHEAD = 3;

type TopRow = TokenThreadsView["threads"][number];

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

/** The error's class name, never its message: messages can quote thread text. */
function errorClass(cause: unknown): string {
  if (cause instanceof Error) return cause.name || "Error";
  return typeof cause;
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

  /** `thread.idle` handler. Never throws. */
  async onIdle(threadId: string): Promise<void> {
    try {
      const counted = await this.serial(() => this.ingestThread(threadId, null));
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
    const info = listed ?? (await this.deps.threads.get({ threadId }));
    const { providerId } = readThreadInfo(info);
    if (providerId === null) return false;
    const known = Object.hasOwn(state.threads, threadId);
    const rows = known ? await this.newestRow(threadId) : await this.allRows(threadId);
    const events = rows.map(tokenEventFromRow).filter((e): e is TokenEvent => e !== null);
    if (events.length === 0) return false;
    const { state: next, counted, growth } = applyEvents(state, { threadId, providerId, createdAt: createdAtOf(info) }, events, this.now(), MAX_VALUE_BYTES);
    await this.write(state, next);
    if (growth !== null) await this.bookCost(threadId, providerId, growth, next);
    return counted;
  }

  private async loadedCosts(): Promise<CostState> {
    this.costs ??= await this.deps.storage.costState();
    return this.costs;
  }

  /**
   * Prices the growth by the model of the thread's latest turn, and any
   * earlier growth whose model has a price by now; the rest waits in the
   * ledger. A failure only skips the price.
   */
  private async bookCost(threadId: string, providerId: string, growth: NonNullable<ReturnType<typeof applyEvents>["growth"]>, tokens: TokenState): Promise<void> {
    const costs = this.deps.costs;
    if (costs === undefined) return;
    try {
      if (!(await costs.enabled())) return;
      let next = await this.loadedCosts();
      const growths = [...(next.unpriced ?? (await this.missed(next, tokens)))];
      // The missed growth is read from the token table, which holds this turn already.
      if (next.unpriced !== undefined || !growths.some((g) => g.threadId === threadId)) {
        const model = await this.modelOf(threadId);
        if (model !== null) growths.push({ ...growth, model, providerId, threadId });
      }
      if (growths.length === 0 && next.unpriced !== undefined) return;
      const waiting: ModelGrowth[] = [];
      for (const g of growths) {
        const price = await costs.priceOf(g.model);
        const usd = price === null ? 0 : costOf(g, price);
        if (price === null) waiting.push(g);
        else if (usd > 0) next = addCost(next, { providerId: g.providerId, threadId: g.threadId, at: g.at, usd }, tokens.threads, this.now(), MAX_VALUE_BYTES);
      }
      next = withUnpriced(next, waiting, this.now());
      await this.deps.storage.setCostState(next);
      this.costs = next;
    } catch (cause) {
      this.deps.log.warn(`token cost skipped for ${threadId}: ${errorClass(cause)}`);
    }
  }

  /** What a ledger from before 0.4.67 lost (`missedGrowth`), by each thread's model; a thread that cannot be read is left out. */
  private async missed(costs: CostState, tokens: TokenState): Promise<ModelGrowth[]> {
    const models = new Map<string, string | null>();
    const result: ModelGrowth[] = [];
    for (const g of missedGrowth(costs, tokens.threads)) {
      if (!models.has(g.threadId)) models.set(g.threadId, await this.modelOf(g.threadId).catch(() => null));
      const model = models.get(g.threadId);
      if (typeof model === "string") result.push({ ...g, model });
    }
    return result;
  }

  /** The model of the thread's newest turn request (`execution.model`), or null. */
  private async modelOf(threadId: string): Promise<string | null> {
    const page = await this.deps.threads.events({ threadId, types: TURN_TYPES, order: "desc", limit: "1" });
    const row = Array.isArray(page) ? (page[0] as { data?: { execution?: { model?: unknown } } } | undefined) : undefined;
    const model = row?.data?.execution?.model;
    return typeof model === "string" && model !== "" ? model : null;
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
      const listed = await this.listAll();
      let read = 0;
      let failed = 0;
      let counted = false;
      for (const thread of listed) {
        if (this.disposed) return;
        const threadId = (thread as { id: string }).id;
        try {
          if (await this.serial(() => this.ingestThread(threadId, thread))) {
            counted = true;
            this.notify();
          }
          read++;
        } catch (cause) {
          failed++;
          this.deps.log.warn(`token collection skipped ${threadId}: ${errorClass(cause)}`);
        }
        await this.serial(async () => {
          const state = await this.loaded();
          await this.write(state, { ...state, backfill: { ...state.backfill, threadsRead: read, threadsFailed: failed } });
        });
        await (this.deps.sleep ?? sleepFor)(BACKFILL_PAUSE_MS);
      }
      await this.serial(async () => {
        const state = await this.loaded();
        await this.write(state, { ...state, backfill: { ...state.backfill, done: true, threadsRead: read, threadsFailed: failed } });
      });
      this.deps.log.info(`token collection done: ${read} threads read, ${failed} failed`);
      this.backfilling = false;
      if (counted || this.pendingInvalidate) this.deps.invalidate();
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
      let counted = 0;
      let failed = 0;
      for (const thread of await this.listAll()) {
        if (this.disposed) return;
        const threadId = (thread as { id: string }).id;
        try {
          const added = await this.serial(async () => {
            const state = await this.loaded();
            if (Object.hasOwn(state.threads, threadId)) return false;
            const { providerId } = readThreadInfo(thread);
            if (providerId === null) return false;
            const event = (await this.newestRow(threadId)).map(tokenEventFromRow).find((e): e is TokenEvent => e !== null);
            if (event === undefined || event.at >= before) return false;
            await this.write(state, addOldThread(state, providerId, event, MAX_VALUE_BYTES));
            return true;
          });
          if (added) counted++;
        } catch (cause) {
          failed++;
          this.deps.log.warn(`old token count skipped ${threadId}: ${errorClass(cause)}`);
        }
        await (this.deps.sleep ?? sleepFor)(BACKFILL_PAUSE_MS);
      }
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
  async view(threadId: string | null, dayStart: number, monthStart: number): Promise<TokenView> {
    const state = await this.serial(() => this.loaded());
    const entry = threadId === null ? undefined : state.threads[threadId];
    const providers = Object.keys(state.hours)
      .sort()
      .map((providerId) => ({
        providerId,
        today: sumSince(state.hours, providerId, dayStart),
        month: sumSince(state.hours, providerId, monthStart),
      }))
      .filter((p) => p.month.all > 0 || p.month.work > 0 || p.today.all > 0);
    const costs = entry === undefined ? null : await this.shownCosts();
    const cost = entry === undefined || costs === null ? undefined : threadCost(costs, threadId!, entry);
    return {
      thread: entry === undefined ? null : { work: entry.sumWork, all: entry.sumAll, ...(cost === undefined ? {} : { cost }) },
      providers,
      backfillDone: state.backfill.done,
    };
  }

  /** RPC `tokenDays`: every bucket summed into the intervals of `bounds`. */
  async days(bounds: readonly number[]): Promise<TokenDaysView> {
    const state = await this.serial(() => this.loaded());
    const view: TokenDaysView = { providers: sumByBounds(state, bounds), outSince: state.outSince, since: countedFrom(state), backfillDone: state.backfill.done };
    const costs = await this.shownCosts();
    return costs === null ? view : { ...view, costs: costByBounds(costs, bounds), costSince: costs.since };
  }

  /** The cost ledger while `apiPrices` is on, else null. */
  private async shownCosts(): Promise<CostState | null> {
    if (this.deps.costs === undefined || !(await this.deps.costs.enabled())) return null;
    return this.serial(() => this.loadedCosts()).catch(() => emptyCostState());
  }

  /** RPC `tokenThreads`: the threads with the most tokens since `from` (null: ever), with their titles. */
  async topThreads(from: number | null, limit: number, windows?: Readonly<Record<string, number>>): Promise<TokenThreadsView> {
    const state = await this.serial(() => this.loaded());
    const sums = windows === undefined ? threadSums(state, from) : threadWindowSums(state, windows);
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
  async topProjects(from: number | null, windows?: Readonly<Record<string, number>>): Promise<TokenProjectsView> {
    const state = await this.serial(() => this.loaded());
    const rows = windows === undefined ? threadSums(state, from) : threadWindowSums(state, windows);
    const index = await this.projectsOf(rows.map((r) => r.threadId));
    const projects = projectSums(rows, (threadId) => index.threadProject.get(threadId) ?? null)
      .slice(0, TOKEN_PROJECTS_MAX)
      .map((p) => {
        const info = p.projectId === null ? undefined : index.projects.get(p.projectId);
        return { ...p, name: info?.name ?? null, personal: info?.personal ?? false };
      });
    return { projects, daysSince: state.threadDaysSince };
  }

  /** The project index, read again when stale or, at most once a minute, when a counted thread is missing from it. */
  private async projectsOf(threadIds: readonly string[]): Promise<ProjectIndex> {
    const index = this.projectIndex;
    const age = index === null ? Infinity : this.now() - index.at;
    const missing = index !== null && threadIds.some((id) => !index.threadProject.has(id));
    if (index !== null && age < PROJECT_INDEX_MS && !(missing && age >= PROJECT_INDEX_MISS_MS)) return index;
    this.projectIndexing ??= this.readProjectIndex().finally(() => {
      this.projectIndexing = null;
    });
    return this.projectIndexing;
  }

  private async readProjectIndex(): Promise<ProjectIndex> {
    const at = this.now();
    const [threads, list] = await Promise.all([this.listAll(), this.deps.projects.list({ includePersonal: true })]);
    const threadProject = new Map<string, string>();
    for (const thread of threads) {
      const t = thread as { id?: unknown; projectId?: unknown };
      if (typeof t.id === "string" && typeof t.projectId === "string" && t.projectId !== "") threadProject.set(t.id, t.projectId);
    }
    const projects = new Map<string, { name: string | null; personal: boolean }>();
    for (const project of Array.isArray(list) ? list : []) {
      const p = project as { id?: unknown; name?: unknown; kind?: unknown } | null;
      if (typeof p?.id !== "string") continue;
      const name = typeof p.name === "string" && p.name.trim() !== "" ? p.name.trim() : null;
      projects.set(p.id, { name, personal: p.kind === "personal" });
    }
    this.projectIndex = { at, threadProject, projects };
    return this.projectIndex;
  }

  /** RPC `tokenMarks`: each provider's tokens from the hour of each mark on. */
  async marks(marks: readonly number[]): Promise<TokenMarksView> {
    const state = await this.serial(() => this.loaded());
    const providers = Object.keys(state.hours)
      .sort()
      .map((providerId) => ({ providerId, sums: marks.map((m) => sumSince(state.hours, providerId, m).all) }))
      .filter((p) => p.sums.some((x) => x > 0));
    return { providers, since: countedFrom(state), backfillDone: state.backfill.done };
  }

  /** The thread's title and the plugin that started it, cached; null fields when it could not be read. */
  private async info(threadId: string): Promise<ThreadInfo> {
    const cached = this.titles.get(threadId);
    if (cached !== undefined) return cached;
    let info: ThreadInfo;
    try {
      const t = (await this.deps.threads.get({ threadId })) as { title?: unknown; titleFallback?: unknown; originPluginId?: unknown } | null;
      const text = [t?.title, t?.titleFallback].find((x): x is string => typeof x === "string" && x.trim() !== "");
      info = { title: text === undefined ? null : text.trim(), origin: typeof t?.originPluginId === "string" ? t.originPluginId : null };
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
