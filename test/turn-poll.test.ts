// The poll of a thread's host after its turn: delayed, shared by turns on one host, host lookups cached.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AFTER_TURN_DELAY_MS, TurnPoll } from "../src/server/turn-poll";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(envOf: Record<string, string | undefined>, hostOf: Record<string, string>) {
  const polled: string[] = [];
  const envReads: string[] = [];
  const warnings: string[] = [];
  const turnPoll = new TurnPoll({
    threads: {
      get: async ({ threadId }) => {
        if (threadId === "thr_gone") throw new Error("gone: secret");
        return { environmentId: envOf[threadId] };
      },
      environment: async ({ environmentId }) => {
        envReads.push(environmentId);
        return { hostId: hostOf[environmentId] };
      },
    },
    pollHost: async (hostId) => {
      polled.push(hostId);
      return true;
    },
    log: { warn: (m) => warnings.push(m) },
  });
  return { turnPoll, polled, envReads, warnings };
}

describe("TurnPoll", () => {
  it("polls the thread's host once after the delay, however many turns end there meanwhile", async () => {
    const t = setup({ thr_a: "env_1", thr_b: "env_1", thr_c: "env_2" }, { env_1: "host_server", env_2: "host_mac" });
    await t.turnPoll.onIdle("thr_a");
    await t.turnPoll.onIdle("thr_b");
    await t.turnPoll.onIdle("thr_c");
    vi.advanceTimersByTime(AFTER_TURN_DELAY_MS - 1);
    expect(t.polled).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.polled).toEqual(["host_server", "host_mac"]);
    expect(t.envReads).toEqual(["env_1", "env_2"]);
    await t.turnPoll.onIdle("thr_a");
    vi.advanceTimersByTime(AFTER_TURN_DELAY_MS);
    expect(t.polled).toEqual(["host_server", "host_mac", "host_server"]);
  });

  it("does nothing for a thread without an environment or host, and logs a failed read without its message", async () => {
    const t = setup({ thr_a: undefined, thr_b: "env_x" }, {});
    await t.turnPoll.onIdle("thr_a");
    await t.turnPoll.onIdle("thr_b");
    await t.turnPoll.onIdle("thr_gone");
    vi.advanceTimersByTime(AFTER_TURN_DELAY_MS);
    expect(t.polled).toEqual([]);
    expect(t.warnings).toEqual(["limits poll after turn skipped: Error"]);
  });

  it("dispose cancels a planned poll", async () => {
    const t = setup({ thr_a: "env_1" }, { env_1: "host_server" });
    await t.turnPoll.onIdle("thr_a");
    t.turnPoll.dispose();
    vi.advanceTimersByTime(AFTER_TURN_DELAY_MS);
    expect(t.polled).toEqual([]);
  });
});
