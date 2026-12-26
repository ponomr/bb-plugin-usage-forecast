// Codex rate-limit reset credits per host: read through the plugin's host
// entry after the limits poll, kept in memory, and redeemed on request.
//
// A read spawns a short-lived `codex app-server` on the host, so a host is
// re-read at most once per CREDITS_TTL_MS, and only while its Codex answers
// `ok` in the limits poll. Redeeming spends a credit the user cannot get back:
// it runs only from an explicit RPC or CLI call, never on a schedule.

import { randomUUID } from "node:crypto";
import { summarize, type ResetConsumeAnswer, type ResetCreditsAnswer, type ResetCreditsSummary } from "../shared/codex-resets";
import { cleanMessage } from "../shared/messages";
import type { CodexResetResult } from "../shared/contract";

export const CODEX_PROVIDER_ID = "codex";
/** A host's credits are re-read after this long. */
export const CREDITS_TTL_MS = 15 * 60_000;
/** After `not_installed`, `unsupported` or a failed call the host is asked again only after this long. */
export const CREDITS_RETRY_MS = 60 * 60_000;
/** The host-entry call's budget: the app-server's own 25 s plus a cold worker start. */
export const HOST_CALL_TIMEOUT_MS = 45_000;

export interface CodexHostCalls {
  credits(hostId: string): Promise<ResetCreditsAnswer>;
  consume(hostId: string, idempotencyKey: string): Promise<ResetConsumeAnswer>;
}

interface Entry {
  summary: ResetCreditsSummary | null;
  /** When the host may be read again. */
  nextAt: number;
}

interface Deps {
  host: CodexHostCalls;
  /** Called when a host's summary changed, so open pages re-read the snapshot. */
  invalidate: () => void;
  now?: () => number;
  log?: { info(message: string): void; warn(message: string): void };
  newKey?: () => string;
}

export class CodexResets {
  private readonly entries = new Map<string, Entry>();
  private readonly reading = new Map<string, Promise<void>>();
  private readonly consuming = new Map<string, Promise<CodexResetResult>>();
  /** The last warning per host, so a lasting failure is logged once. */
  private readonly warned = new Map<string, string>();
  private readonly now: () => number;

  constructor(private readonly deps: Deps) {
    this.now = deps.now ?? Date.now;
  }

  /** The host's credits as last read, or null when unknown or none. */
  summary(hostId: string | null): ResetCreditsSummary | null {
    return hostId === null ? null : (this.entries.get(hostId)?.summary ?? null);
  }

  /**
   * Re-reads the given hosts whose entry is due (every one with `force`).
   * Hosts not listed are forgotten. Never throws; resolves when every read
   * ended.
   */
  async refresh(hostIds: readonly string[], { force = false } = {}): Promise<void> {
    const wanted = new Set(hostIds);
    let dropped = false;
    for (const id of this.entries.keys()) {
      if (!wanted.has(id) && !this.reading.has(id)) {
        dropped ||= this.entries.get(id)!.summary !== null;
        this.entries.delete(id);
      }
    }
    if (dropped) this.deps.invalidate();
    const now = this.now();
    await Promise.all(
      [...wanted].filter((id) => force || (this.entries.get(id)?.nextAt ?? 0) <= now).map((id) => this.read(id)),
    );
  }

  private read(hostId: string): Promise<void> {
    const running = this.reading.get(hostId);
    if (running) return running;
    const run = this.readOnce(hostId).finally(() => this.reading.delete(hostId));
    this.reading.set(hostId, run);
    return run;
  }

  private async readOnce(hostId: string): Promise<void> {
    const before = this.entries.get(hostId)?.summary ?? null;
    let answer: ResetCreditsAnswer;
    try {
      answer = await this.deps.host.credits(hostId);
    } catch (error) {
      answer = { status: "error", message: cleanMessage(error) };
    }
    const now = this.now();
    let summary: ResetCreditsSummary | null;
    if (answer.status === "ok") {
      summary = summarize(answer, now);
      this.warned.delete(hostId);
    } else {
      // A failed read keeps the last good count; a host without Codex or credits has none.
      summary = answer.status === "error" ? before : null;
      const text = answer.status === "error" ? answer.message : answer.status;
      if (this.warned.get(hostId) !== text) {
        this.warned.set(hostId, text);
        const say = answer.status === "error" ? this.deps.log?.warn : this.deps.log?.info;
        say?.call(this.deps.log, `codex reset credits on host ${hostId}: ${text}`);
      }
    }
    this.entries.set(hostId, { summary, nextAt: now + (answer.status === "ok" ? CREDITS_TTL_MS : CREDITS_RETRY_MS) });
    if (!sameSummary(before, summary)) this.deps.invalidate();
  }

  /**
   * Redeems one credit on the host (Codex picks which) and re-reads the
   * host's credits. A second call for the same host while one runs gets the
   * first call's answer instead of spending another credit.
   */
  consume(hostId: string): Promise<CodexResetResult> {
    const running = this.consuming.get(hostId);
    if (running) return running;
    const run = this.consumeOnce(hostId).finally(() => this.consuming.delete(hostId));
    this.consuming.set(hostId, run);
    return run;
  }

  private async consumeOnce(hostId: string): Promise<CodexResetResult> {
    const key = (this.deps.newKey ?? randomUUID)();
    let answer: ResetConsumeAnswer;
    try {
      answer = await this.deps.host.consume(hostId, key);
    } catch (error) {
      answer = { status: "error", message: cleanMessage(error) };
    }
    this.deps.log?.info(`codex reset on host ${hostId}: ${answer.status === "ok" ? answer.outcome : answer.status}`);
    // Whatever the answer, the count may have changed: a read that began before it does not count.
    await this.reading.get(hostId);
    await this.read(hostId);
    if (answer.status !== "ok") return answer;
    return { status: "ok", outcome: answer.outcome, available: this.summary(hostId)?.available ?? null };
  }
}

function sameSummary(a: ResetCreditsSummary | null, b: ResetCreditsSummary | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.available === b.available &&
    a.credits.length === b.credits.length &&
    a.credits.every((c, i) => c.title === b.credits[i]!.title && c.expiresAt === b.credits[i]!.expiresAt)
  );
}

/** The connected hosts whose Codex answered `ok` in the poll: the ones worth asking for credits. */
export function codexHosts(
  hosts: readonly { hostId: string | null; connected: boolean; latest: { providers: readonly { providerId: string; status: string }[] } }[],
): string[] {
  return hosts
    .filter((h) => h.hostId !== null && h.connected && h.latest.providers.some((p) => p.providerId === CODEX_PROVIDER_ID && p.status === "ok"))
    .map((h) => h.hostId!);
}
