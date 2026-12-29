// Whether a thread's counted growth is exactly one finished turn (UF-52),
// from the turn events of bb's thread log. What bb and the providers were seen
// to write is in docs/host-facts.md, «Turn events and token readings».

import { isCount, tokenTotals, type TokenSums } from "./tokens";

/** The event that carries a turn's model. */
export const TURN_REQUEST = "client/turn/requested";

/** The event types a proof reads. */
export const TURN_LOG_TYPES: ["client/thread/start", "client/turn/requested", "turn/input/accepted", "turn/started", "turn/completed", "provider/modelFallback", "thread/compacted"] = [
  "client/thread/start",
  "client/turn/requested",
  "turn/input/accepted",
  "turn/started",
  "turn/completed",
  "provider/modelFallback",
  "thread/compacted",
];

interface LogRow {
  seq: number;
  type: string;
  turnId: string | null;
  data: Record<string, unknown>;
}

function logRow(row: unknown): LogRow | null {
  if (typeof row !== "object" || row === null) return null;
  const { seq, type, scope, data } = row as { seq?: unknown; type?: unknown; scope?: { turnId?: unknown } | null; data?: unknown };
  if (!isCount(seq) || typeof type !== "string" || typeof data !== "object" || data === null) return null;
  return { seq, type, turnId: typeof scope?.turnId === "string" ? scope.turnId : null, data: data as Record<string, unknown> };
}

const logRows = (rows: readonly unknown[]) => rows.map(logRow).filter((r) => r !== null).sort((a, b) => a.seq - b.seq);

const nonEmpty = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** The one model every accepted request of a turn asked for; null when a request is not in the log or they differ. */
function modelOfTurn(log: readonly LogRow[], turnId: string): string | null {
  const accepted = log.filter((r) => r.type === "turn/input/accepted" && r.turnId === turnId);
  const models = accepted.map(({ data }) => {
    const id = nonEmpty(data.clientRequestId);
    const request = id === null ? undefined : log.find((r) => r.type === "client/turn/requested" && r.data.requestId === id);
    return nonEmpty((request?.data.execution as { model?: unknown } | undefined)?.model);
  });
  return models.length > 0 && models.every((m) => m === models[0]) ? models[0]! : null;
}

/** The model to price a reading by: its own turn's, else the newest request's; null with no request. */
export function modelOfReading(reading: unknown, rows: readonly unknown[]): string | null {
  const log = logRows(rows);
  const turnId = logRow(reading)?.turnId ?? null;
  const own = turnId === null ? null : modelOfTurn(log, turnId);
  if (own !== null) return own;
  const newest = log.filter((r) => r.type === "client/turn/requested").at(-1);
  return nonEmpty((newest?.data.execution as { model?: unknown } | undefined)?.model);
}

const same = (a: TokenSums, b: TokenSums | null) => b !== null && a.work === b.work && a.all === b.all && a.out === b.out;

/** What the turn itself used, by the provider's own reading; null for a provider whose readings were not checked. */
function usedByTurn(providerId: string, reading: LogRow, base: TokenSums | null): TokenSums | null {
  const usage = reading.data.tokenUsage as { total?: unknown; last?: unknown } | undefined;
  // Claude Code reports once per turn: `last` is the turn.
  if (providerId === "claude-code") return tokenTotals(usage?.last);
  // Codex reports every request of a turn, `last` is only the newest one: the turn is what the total grew by.
  const total = tokenTotals(usage?.total);
  if (providerId !== "codex" || total === null) return null;
  const from = base ?? { work: 0, all: 0, out: 0 };
  return { work: total.work - from.work, all: total.all - from.all, out: total.out - from.out };
}

export interface TurnToProve {
  providerId: string;
  /** The newest token-usage row, the one the growth ends with. */
  reading: unknown;
  /** The turn events from `from` on; from the thread's first event when `from` is 0. */
  log: readonly unknown[];
  /** Where the last proven turn completed; 0 for the thread's first turn. */
  from: number;
  /** The reading before this one; null for the first. */
  base: TokenSums | null;
  growth: TokenSums;
}

/**
 * Proof that `growth` is one finished turn of one model, and that nothing ran
 * between the last proven turn and it; null when anything is missing or
 * unclear. `completed` is where the turn ended: the next proof starts there.
 */
export function provenTurn({ providerId, reading, log, from, base, growth }: TurnToProve): { model: string; completed: number } | null {
  const usage = logRow(reading);
  if (usage === null || usage.turnId === null || (from === 0) !== (base === null)) return null;
  const { turnId } = usage;
  const rows = logRows(log);
  const completed = rows.find((r) => r.type === "turn/completed" && r.turnId === turnId);
  if (completed === undefined || completed.data.status !== "completed" || completed.seq < usage.seq) return null;
  const since = rows.filter((r) => r.seq > from && r.seq <= completed.seq);
  const of = (type: string) => since.filter((r) => r.type === type);
  // One turn started and ended; a nested turn (a Codex subagent's) has events of its own.
  const [started, ...others] = of("turn/started");
  if (started === undefined || others.length > 0 || started.turnId !== turnId || started.seq > usage.seq) return null;
  if (typeof started.data.parentToolCallId === "string" || of("turn/completed").length !== 1 || of("provider/modelFallback").length > 0) return null;
  // The request that writes the summary is in no reading: from here on the thread's sum misses it.
  if (of("thread/compacted").length > 0) return null;
  if (from === 0) {
    // The log reaches back to the thread's start, so nothing came before this turn.
    if (of("client/thread/start").length !== 1) return null;
  } else {
    const last = rows.find((r) => r.seq === from);
    if (last?.type !== "turn/completed") return null;
    // Codex's total belongs to the provider's own thread; a new one starts from 0.
    if (providerId === "codex" && (nonEmpty(last.data.providerThreadId) === null || last.data.providerThreadId !== started.data.providerThreadId)) return null;
  }
  const model = modelOfTurn(rows, turnId);
  return model !== null && growth.all > 0 && same(growth, usedByTurn(providerId, usage, base)) ? { model, completed: completed.seq } : null;
}

/** True for a thread that began empty: a fork carries another thread's history. */
export function beganEmpty(thread: unknown): boolean {
  if (typeof thread !== "object" || thread === null) return false;
  const { originKind, sourceThreadId } = thread as { originKind?: unknown; sourceThreadId?: unknown };
  return originKind === null && (sourceThreadId === null || sourceThreadId === undefined);
}
