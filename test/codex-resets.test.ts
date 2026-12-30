// Codex reset credits: the app-server answers' parsers, the stdio JSON-RPC
// client, the server's per-host cache and redeem, the snapshot field and the
// `codex-reset` CLI.

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { appServerRequest, METHOD_NOT_FOUND, type SpawnFn } from "../src/host/codex-app-server";
import { createCli, formatCredits, formatResetResult, formatStatus } from "../src/server/cli";
import { CodexResets, codexHosts, CREDITS_RETRY_MS, CREDITS_TTL_MS, type CodexHostCalls } from "../src/server/codex-resets";
import { withResetCredits, type Service } from "../src/server/rpc";
import { parseResetConsume, parseResetCredits, type ResetCreditsAnswer } from "../src/shared/codex-resets";
import type { CodexResetResult, HostLimits, LimitsSnapshot, ProviderLimits } from "../src/shared/contract";
import { Clock, MIN, noTokens, NOW } from "./helpers";

const RATE_LIMITS = {
  accountId: "acct-secret",
  rateLimits: { primary: { usedPercent: 10 }, secondary: { usedPercent: 91 } },
  rateLimitResetCredits: {
    availableCount: 2,
    credits: [
      { id: "cred-2", resetType: "codexRateLimits", status: "available", grantedAt: 1, expiresAt: 1798262514, title: "Full reset (Weekly + 5 hr)", description: "x" },
      { id: "cred-0", resetType: "codexRateLimits", status: "redeemed", grantedAt: 1, expiresAt: 1790000000, title: "Old", description: null },
      { id: "cred-1", resetType: "codexRateLimits", status: "available", grantedAt: 1, expiresAt: 1797116061, title: "Full reset (Weekly + 5 hr)", description: null },
    ],
  },
};

describe("parsers", () => {
  it("keeps the available credits, soonest expiry first, in ms, without ids or descriptions", () => {
    const answer = parseResetCredits(RATE_LIMITS);
    expect(answer).toEqual({
      status: "ok",
      available: 2,
      credits: [
        { title: "Full reset (Weekly + 5 hr)", expiresAt: 1797116061000 },
        { title: "Full reset (Weekly + 5 hr)", expiresAt: 1798262514000 },
      ],
    });
    expect(JSON.stringify(answer)).not.toMatch(/acct-secret|cred-|description/);
  });

  it("no rateLimitResetCredits is unsupported; a malformed answer is an error", () => {
    expect(parseResetCredits({ rateLimits: {} })).toEqual({ status: "unsupported" });
    expect(parseResetCredits({ rateLimitResetCredits: null })).toEqual({ status: "unsupported" });
    expect(parseResetCredits({ rateLimitResetCredits: { availableCount: "2" } })).toMatchObject({ status: "error" });
    expect(parseResetCredits({ rateLimitResetCredits: { availableCount: 0, credits: null } })).toEqual({ status: "ok", available: 0, credits: [] });
  });

  it("reads the consume outcome", () => {
    expect(parseResetConsume({ outcome: "reset" })).toEqual({ status: "ok", outcome: "reset" });
    expect(parseResetConsume({})).toMatchObject({ status: "error" });
  });
});

// --- The app-server client ------------------------------------------------------

class FakeChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  kill() {
    this.killed = true;
    return true;
  }
}

/** A fake `codex app-server`: `answer` gets each request and returns the reply, or undefined for none. */
function fakeServer(answer: (message: { id?: number; method: string; params?: unknown }) => object | undefined) {
  const seen: { method: string; params?: unknown }[] = [];
  let child: FakeChild | null = null;
  const spawn: SpawnFn = (command, args) => {
    expect([command, ...args]).toEqual(["codex", "app-server"]);
    child = new FakeChild();
    const c = child;
    let buffer = "";
    c.stdin.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      let at: number;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const message = JSON.parse(buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
        seen.push({ method: message.method, params: message.params });
        const reply = answer(message);
        if (reply !== undefined) c.stdout.write(`${JSON.stringify({ id: message.id, ...reply })}\n`);
      }
    });
    return c as never;
  };
  return { spawn, seen, child: () => child };
}

describe("appServerRequest", () => {
  it("initializes, sends initialized, then the request, and stops the process", async () => {
    const server = fakeServer((m) => {
      if (m.method === "initialize") return { result: { userAgent: "codex" } };
      if (m.method === "account/rateLimits/read") return { result: RATE_LIMITS };
      return undefined;
    });
    const answer = await appServerRequest("account/rateLimits/read", {}, { spawn: server.spawn });
    expect(answer).toEqual({ kind: "result", result: RATE_LIMITS });
    expect(server.seen.map((m) => m.method)).toEqual(["initialize", "initialized", "account/rateLimits/read"]);
    expect(server.child()!.killed).toBe(true);
  });

  it("passes JSON-RPC errors on, with their code", async () => {
    const server = fakeServer((m) =>
      m.method === "initialize" ? { result: {} } : m.id === undefined ? undefined : { error: { code: METHOD_NOT_FOUND, message: "no such method" } },
    );
    expect(await appServerRequest("account/rateLimitResetCredit/consume", { idempotencyKey: "k" }, { spawn: server.spawn })).toEqual({
      kind: "rpc-error",
      code: METHOD_NOT_FOUND,
      message: "no such method",
    });
  });

  it("a missing codex is not-installed", async () => {
    const spawn: SpawnFn = () => {
      const c = new FakeChild();
      setTimeout(() => c.emit("error", Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" })), 0);
      return c as never;
    };
    expect(await appServerRequest("x", {}, { spawn })).toEqual({ kind: "not-installed" });
  });

  it("an early exit fails with stderr's last line; silence times out", async () => {
    const exits: SpawnFn = () => {
      const c = new FakeChild();
      setTimeout(() => {
        c.stderr.write("error: not logged in\n");
        setTimeout(() => c.emit("close", 1), 5);
      }, 0);
      return c as never;
    };
    expect(await appServerRequest("x", {}, { spawn: exits })).toEqual({ kind: "failed", message: "codex app-server exited (1): error: not logged in" });
    const silent = fakeServer(() => undefined);
    expect(await appServerRequest("x", {}, { spawn: silent.spawn, timeoutMs: 20 })).toMatchObject({ kind: "failed" });
    expect(silent.child()!.killed).toBe(true);
  });
});

// --- The server's cache and redeem ---------------------------------------------------

function fakeHost(answers: Record<string, ResetCreditsAnswer>) {
  const reads: string[] = [];
  const consumes: { hostId: string; key: string }[] = [];
  const host: CodexHostCalls = {
    credits: async (hostId) => {
      reads.push(hostId);
      const a = answers[hostId];
      if (a === undefined) throw new Error("host call failed");
      return a;
    },
    consume: async (hostId, key) => {
      consumes.push({ hostId, key });
      const a = answers[hostId];
      if (a?.status === "ok" && a.available > 0) answers[hostId] = { ...a, available: a.available - 1, credits: a.credits.slice(1) };
      return { status: "ok", outcome: "reset" };
    },
  };
  return { host, reads, consumes, answers };
}

const ok = (available: number): ResetCreditsAnswer => ({
  status: "ok",
  available,
  credits: Array.from({ length: available }, (_, i) => ({ title: "Full reset", expiresAt: NOW + (i + 1) * 24 * 3_600_000 })),
});

function setupResets(answers: Record<string, ResetCreditsAnswer>) {
  const clock = new Clock();
  const fake = fakeHost(answers);
  let invalidations = 0;
  const logs: string[] = [];
  let key = 0;
  const resets = new CodexResets({
    host: fake.host,
    invalidate: () => {
      invalidations += 1;
    },
    now: clock.now,
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(`warn ${m}`) },
    newKey: () => `key-${++key}`,
  });
  return { clock, resets, ...fake, logs, invalidations: () => invalidations };
}

describe("CodexResets", () => {
  it("reads a host once per TTL, keeps the summary and invalidates on change", async () => {
    const t = setupResets({ h1: ok(2) });
    await t.resets.refresh(["h1"]);
    expect(t.resets.summary("h1")).toEqual({
      available: 2,
      nextExpiresAt: NOW + 24 * 3_600_000,
      title: "Full reset",
      credits: [
        { title: "Full reset", expiresAt: NOW + 24 * 3_600_000 },
        { title: "Full reset", expiresAt: NOW + 48 * 3_600_000 },
      ],
      checkedAt: NOW,
    });
    expect(t.invalidations()).toBe(1);
    t.clock.advance(CREDITS_TTL_MS - MIN);
    await t.resets.refresh(["h1"]);
    expect(t.reads).toEqual(["h1"]);
    t.clock.advance(MIN);
    await t.resets.refresh(["h1"]);
    expect(t.reads).toEqual(["h1", "h1"]);
    // The same count again does not invalidate.
    expect(t.invalidations()).toBe(1);
    await t.resets.refresh(["h1"], { force: true });
    expect(t.reads).toHaveLength(3);
  });

  it("a failed read keeps the last count, logs once and retries after an hour; a host without Codex has none", async () => {
    const t = setupResets({ h1: ok(1), h2: { status: "not_installed" } });
    await t.resets.refresh(["h1", "h2"]);
    expect(t.resets.summary("h2")).toBeNull();
    delete t.answers.h1;
    t.clock.advance(CREDITS_TTL_MS);
    await t.resets.refresh(["h1", "h2"]);
    expect(t.resets.summary("h1")?.available).toBe(1);
    t.clock.advance(CREDITS_TTL_MS);
    await t.resets.refresh(["h1", "h2"]);
    expect(t.reads.filter((h) => h === "h1")).toHaveLength(2);
    expect(t.logs).toEqual(["codex reset credits on host h2: not_installed", "warn codex reset credits on host h1: host call failed"]);
    t.clock.advance(CREDITS_RETRY_MS);
    await t.resets.refresh(["h1", "h2"]);
    expect(t.reads.filter((h) => h === "h1")).toHaveLength(3);
  });

  it("forgets hosts no longer listed", async () => {
    const t = setupResets({ h1: ok(1) });
    await t.resets.refresh(["h1"]);
    await t.resets.refresh([]);
    expect(t.resets.summary("h1")).toBeNull();
    expect(t.invalidations()).toBe(2);
  });

  it("consume spends one credit with a fresh key, re-reads the count, and joins a second call in flight", async () => {
    const t = setupResets({ h1: ok(2) });
    await t.resets.refresh(["h1"]);
    const [a, b] = await Promise.all([t.resets.consume("h1"), t.resets.consume("h1")]);
    expect(a).toEqual({ status: "ok", outcome: "reset", available: 1 });
    expect(b).toBe(a);
    expect(t.consumes).toEqual([{ hostId: "h1", key: "key-1" }]);
    expect(t.resets.summary("h1")?.available).toBe(1);
    await t.resets.consume("h1");
    expect(t.consumes.map((c) => c.key)).toEqual(["key-1", "key-2"]);
  });

  it("consume re-reads the count when a read from before it is still running (UF-44)", async () => {
    const t = setupResets({ h1: ok(2) });
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const read = t.host.credits;
    t.host.credits = async (hostId) => {
      const answer = await read(hostId);
      if (t.reads.length === 1) await gate;
      return answer;
    };
    const before = t.resets.refresh(["h1"]);
    const consumed = t.resets.consume("h1");
    await new Promise((r) => setTimeout(r, 0));
    release();
    await before;
    expect(await consumed).toEqual({ status: "ok", outcome: "reset", available: 1 });
    expect(t.resets.summary("h1")?.available).toBe(1);
  });

  it("codexHosts: connected hosts whose Codex answered ok", () => {
    const h = (hostId: string | null, status: string, connected = true) => ({ hostId, connected, latest: { providers: [{ providerId: "codex", status }] } });
    expect(codexHosts([h("a", "ok"), h("b", "error"), h(null, "ok"), h("c", "ok", false)])).toEqual(["a"]);
  });
});

// --- Snapshot, CLI ------------------------------------------------------------

const prov = (providerId: string, over: Partial<ProviderLimits> = {}): ProviderLimits => ({
  providerId,
  status: "ok",
  message: null,
  planLabel: null,
  planMultiplier: null,
  checkedAt: NOW,
  measuredAt: NOW,
  windows: [],
  ...over,
});
const hostOf = (hostId: string, providers: ProviderLimits[]): HostLimits => ({
  hostId,
  name: hostId === "h1" ? "Clovis" : "Mac",
  connected: true,
  primary: hostId === "h1",
  polledAt: NOW,
  pollError: null,
  providers,
});
const snap = (hosts: HostLimits[]): LimitsSnapshot => ({ polledAt: NOW, pollError: null, hosts, recentCompactions: [] });

describe("snapshot and CLI", () => {
  it("withResetCredits puts each host's credits on its codex provider only", async () => {
    const t = setupResets({ h1: ok(2) });
    await t.resets.refresh(["h1"]);
    const out = withResetCredits(snap([hostOf("h1", [prov("claude-code"), prov("codex")]), hostOf("h2", [prov("codex")])]), t.resets);
    expect(out.hosts[0]!.providers[0]).not.toHaveProperty("resetCredits");
    expect(out.hosts[0]!.providers[1]!.resetCredits?.available).toBe(2);
    expect(out.hosts[1]!.providers[0]).not.toHaveProperty("resetCredits");
  });

  it("status shows the credits under Codex", () => {
    const credits = { available: 2, nextExpiresAt: NOW + 24 * 3_600_000, title: "Full reset (Weekly + 5 hr)", credits: [], checkedAt: NOW };
    expect(formatStatus(snap([hostOf("h1", [prov("codex", { resetCredits: credits })])]), NOW)).toContain(
      "    reset credits: 2, the next expires 2026-11-09 12:00 UTC (Full reset (Weekly + 5 hr))",
    );
    expect(formatCredits({ ...credits, available: 0 })).toBe("reset credits: none");
  });

  function cli(snapshot: LimitsSnapshot, result: CodexResetResult = { status: "ok", outcome: "reset", available: 1 }) {
    const resets: string[] = [];
    const service = {
      snapshot: async () => snapshot,
      codexReset: async (hostId: string) => {
        resets.push(hostId);
        return result;
      },
    } as unknown as Service;
    const { bb, harness } = createFakePluginHost({ pluginId: "usage-forecast" });
    bb.cli.register(createCli(service, () => NOW, async () => [], noTokens));
    return { resets, run: (...argv: string[]) => harness.runCli(argv) };
  }

  const credits = (available: number) => ({ available, nextExpiresAt: NOW + 3_600_000, title: "Full reset", credits: [], checkedAt: NOW });

  it("codex-reset without --yes only shows the credits", async () => {
    const t = cli(snap([hostOf("h1", [prov("codex", { resetCredits: credits(2) })])]));
    const out = await t.run("codex-reset");
    expect(out.exitCode).toBe(0);
    expect(out.stdout).toContain("Codex on Clovis: reset credits: 2");
    expect(out.stdout).toContain("--yes");
    expect(t.resets).toEqual([]);
  });

  it("codex-reset --yes redeems on the only Codex host; several hosts need --host", async () => {
    const one = cli(snap([hostOf("h1", [prov("codex", { resetCredits: credits(2) })]), hostOf("h2", [prov("claude-code")])]));
    expect((await one.run("codex-reset", "--yes")).stdout).toBe("Codex limits reset on Clovis. Credits left: 1.");
    expect(one.resets).toEqual(["h1"]);

    const two = cli(snap([hostOf("h1", [prov("codex")]), hostOf("h2", [prov("codex")])]));
    const failed = await two.run("codex-reset", "--yes");
    expect(failed.exitCode).not.toBe(0);
    expect(failed.stderr).toContain("give --host (Clovis, Mac)");
    expect((await two.run("codex-reset", "--yes", "--host", "mac")).exitCode).toBe(0);
    expect(two.resets).toEqual(["h2"]);
  });

  it("codex-reset --yes refuses with no credits left and reports a failed redeem", async () => {
    const none = cli(snap([hostOf("h1", [prov("codex", { resetCredits: credits(0) })])]));
    expect((await none.run("codex-reset", "--yes")).exitCode).not.toBe(0);
    expect(none.resets).toEqual([]);
    const broken = cli(snap([hostOf("h1", [prov("codex")])]), { status: "error", message: "boom" });
    const out = await broken.run("codex-reset", "--yes");
    expect(out.exitCode).not.toBe(0);
    expect(out.stderr).toContain("Reset failed on Clovis: boom");
  });

  it("formatResetResult words every outcome", () => {
    expect(formatResetResult({ status: "ok", outcome: "nothingToReset", available: 2 }, "X")).toBe("Codex reports nothing to reset on X. Credits left: 2.");
    expect(formatResetResult({ status: "ok", outcome: "noCredit", available: 0 }, "X")).toBe("No reset credit is available on X.");
    expect(formatResetResult({ status: "unsupported" }, "X")).toContain("update Codex");
  });
});
