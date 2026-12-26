// The Claude plan's multiplier: what the host entry reads from
// `claude auth status`, and how the server puts it into a host's limits.

import { describe, expect, it } from "vitest";
import { readClaudePlan, type RunClaude } from "../src/host/claude-plan";
import { ClaudePlans, PLAN_TTL_MS } from "../src/server/claude-plan";
import type { ClaudePlanAnswer } from "../src/shared/claude-plan";
import { Clock } from "./helpers";

const STATUS = { loggedIn: true, email: "someone@example.com", orgId: "org-1", orgName: "Someone", subscriptionType: "max", planTier: "max_5x" };

function cli(status: unknown, help = "Usage: claude auth [options] [command]\n") {
  const calls: string[] = [];
  const run: RunClaude = async (args) => {
    calls.push(args.join(" "));
    return args.includes("--help") ? help : typeof status === "string" ? status : JSON.stringify(status);
  };
  return { calls, run };
}

describe("readClaudePlan", () => {
  it("gives the plan and its multiplier, and nothing else of the answer", async () => {
    expect(await readClaudePlan(cli(STATUS).run)).toEqual({ status: "ok", plan: "max", multiplier: 5 });
    expect(await readClaudePlan(cli({ ...STATUS, planTier: "max_20x" }).run)).toEqual({ status: "ok", plan: "max", multiplier: 20 });
  });

  it("gives none for a plan without a multiplier or an answer in another shape", async () => {
    for (const status of [{ ...STATUS, planTier: "pro" }, { loggedIn: false }, { planTier: 5 }, "not json", "null"]) {
      expect(await readClaudePlan(cli(status).run)).toEqual({ status: "none" });
    }
  });

  it("never runs `auth status` on a Claude Code without the command: it would take the words for a prompt", async () => {
    const old = cli(STATUS, "Usage: claude [options] [command] [prompt]\n");
    expect(await readClaudePlan(old.run)).toEqual({ status: "none" });
    expect(old.calls).toEqual(["auth --help"]);
  });

  it("tells a missing Claude Code from a failed call, with e-mails masked", async () => {
    const missing: RunClaude = async () => Promise.reject(Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }));
    expect(await readClaudePlan(missing)).toEqual({ status: "none" });
    const failed: RunClaude = async () => Promise.reject(new Error("no access for someone@example.com"));
    expect(await readClaudePlan(failed)).toEqual({ status: "error", message: "no access for <email>" });
  });
});

const MAX5: ClaudePlanAnswer = { status: "ok", plan: "max", multiplier: 5 };
const usage = (over: Record<string, unknown> = {}) => ({
  "claude-code": { status: "ok", planLabel: "Max", plan: { id: "max", multiplier: null }, windows: [], ...over },
  codex: { status: "ok", planLabel: "Plus", plan: { id: "plus", multiplier: null } },
});

function setup(answer: () => Promise<ClaudePlanAnswer>) {
  const clock = new Clock();
  const calls: string[] = [];
  const warnings: string[] = [];
  const plans = new ClaudePlans({
    read: (hostId) => {
      calls.push(hostId);
      return answer();
    },
    now: clock.now,
    log: { warn: (m) => warnings.push(m) },
    timeoutMs: 20,
  });
  const planOf = async (over?: Record<string, unknown>, hostId: string | undefined = "h1") =>
    ((await plans.complete(Promise.resolve(usage(over)), hostId)) as ReturnType<typeof usage>)["claude-code"].plan;
  return { clock, calls, warnings, plans, planOf };
}

describe("ClaudePlans", () => {
  it("adds the multiplier to Claude Code's plan alone, read once an hour per host", async () => {
    const t = setup(async () => MAX5);
    const out = (await t.plans.complete(Promise.resolve(usage()), "h1")) as ReturnType<typeof usage>;
    expect(out["claude-code"].plan).toEqual({ id: "max", multiplier: 5 });
    expect(out.codex).toEqual(usage().codex);
    t.clock.advance(PLAN_TTL_MS - 1);
    await t.planOf();
    expect(t.calls).toEqual(["h1"]);
    t.clock.advance(1);
    await t.planOf();
    await t.planOf({}, "h2");
    expect(t.calls).toEqual(["h1", "h1", "h2"]);
  });

  it("keeps bb's own multiplier, and leaves another plan or an answer without Claude Code alone", async () => {
    const t = setup(async () => MAX5);
    expect(await t.planOf({ plan: { id: "max", multiplier: 20 } })).toEqual({ id: "max", multiplier: 20 });
    expect(await t.planOf({ planLabel: "Pro", plan: { id: "pro", multiplier: null } })).toEqual({ id: "pro", multiplier: null });
    expect(await t.plans.complete(Promise.resolve({ codex: 1 }), "h1")).toEqual({ codex: 1 });
    expect(await t.plans.complete(Promise.resolve(null), "h1")).toBeNull();
  });

  it("a failed or slow read keeps the last plan, is logged once and never fails the poll", async () => {
    let answer: () => Promise<ClaudePlanAnswer> = async () => MAX5;
    const t = setup(() => answer());
    await t.planOf();
    for (const next of [async () => Promise.reject(new Error("host down")), async (): Promise<ClaudePlanAnswer> => ({ status: "error", message: "host down" }), () => new Promise<never>(() => {})]) {
      answer = next;
      t.clock.advance(PLAN_TTL_MS);
      expect(await t.planOf()).toEqual({ id: "max", multiplier: 5 });
    }
    expect(t.warnings).toEqual(["claude plan on host h1: host down", "claude plan on host h1: No answer within 0 s"]);
    answer = async () => ({ status: "none" });
    t.clock.advance(PLAN_TTL_MS);
    expect(await t.planOf()).toEqual({ id: "max", multiplier: null });
  });

  it("asks no host while the hosts are unknown, and passes a failed limits call on", async () => {
    const t = setup(async () => MAX5);
    expect(await t.plans.complete(Promise.resolve("x"), undefined)).toBe("x");
    expect(t.calls).toEqual([]);
    await expect(t.plans.complete(Promise.reject(new Error("limits down")), "h1")).rejects.toThrow("limits down");
  });
});
