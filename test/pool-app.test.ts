import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { en } from "../src/app/i18n";
import { indicatorTitle, indicatorView } from "../src/app/indicator";
import { bannerView } from "../src/app/model";
import { POOL_GROUP_ID, poolReps, poolStaleAt, sourceHosts } from "../src/app/pool";
import { createCli } from "../src/server/cli";
import type { Service } from "../src/server/rpc";
import type { LimitsSnapshot, PoolAccount, PoolLimits, PoolPosition } from "../src/shared/contract";
import { headroomReport, providerHeadroom } from "../src/shared/headroom";
import { MIN_MS } from "../src/shared/windows";
import { host, NOW, paced, provider, snap } from "./cli-headroom.fixture";
import { noTokens } from "./helpers";

function account(providerId: string, number: number, count: number, session: number, over: Partial<PoolAccount> = {}): PoolAccount {
  return {
    ...provider(providerId, [paced("Current session", session, session + 5), paced("Weekly limit", 20, 30)], { planLabel: "Plus" }),
    accountId: `${providerId}-${number}`.padEnd(12, "0"),
    number,
    count,
    ...over,
  };
}

function pooled(position: PoolPosition, accounts: PoolAccount[], over: Partial<PoolLimits> = {}): PoolLimits {
  return { position, polledAt: NOW - MIN_MS, pollError: null, accounts, ...over };
}

/** Two hosts, each with its own Codex at 70 % of the session. */
function withPool(pool: PoolLimits | null): LimitsSnapshot {
  return {
    ...snap([
      host("host_server", "Server", [provider("codex", [paced("Current session", 70, 90)])]),
      host("host_laptop", "Laptop", [provider("codex", [paced("Current session", 72, 95)])]),
    ]),
    pool,
  };
}

describe("poolReps", () => {
  it("picks per provider the fresh account with the most headroom", () => {
    const reps = poolReps(
      pooled("first", [
        account("codex", 1, 3, 80),
        account("codex", 2, 3, 30),
        account("codex", 3, 3, 5, { measuredAt: NOW - 40 * MIN_MS }),
        account("claude-code", 1, 1, 50),
        account("claude-code", 2, 2, 1, { status: "error", message: "no", windows: [] }),
      ]),
      NOW,
    );
    expect(reps.map((r) => [r.providerId, r.number])).toEqual([
      ["codex", 2],
      ["claude-code", 1],
    ]);
  });

  it("shows the account the pool gives new chats before a freer or fresher one (UF-34)", () => {
    const reps = poolReps(
      pooled("first", [
        account("codex", 1, 3, 5),
        account("codex", 2, 3, 80, { picked: true, measuredAt: NOW - 40 * MIN_MS }),
        account("codex", 3, 3, 10, { picked: false }),
        account("claude-code", 1, 2, 60, { picked: true }),
        account("claude-code", 2, 2, 30, { picked: true }),
      ]),
      NOW,
    );
    // Several picked (the pool spreads new chats): the freest of them.
    expect(reps.map((r) => [r.providerId, r.number])).toEqual([
      ["codex", 2],
      ["claude-code", 2],
    ]);
  });

  it("marks old numbers as stale", () => {
    expect(poolStaleAt(account("codex", 1, 1, 10), NOW)).toBeNull();
    expect(poolStaleAt(account("codex", 1, 1, 10, { measuredAt: NOW - 40 * MIN_MS }), NOW)).toBe(NOW - 40 * MIN_MS);
  });
});

describe("sourceHosts", () => {
  it("leaves the hosts alone unless the pool is first", () => {
    const after = withPool(pooled("after", [account("codex", 1, 1, 10)]));
    expect(sourceHosts(after, NOW)).toBe(after.hosts);
    const off = withPool(null);
    expect(sourceHosts(off, NOW)).toBe(off.hosts);
  });

  it("draws each provider from the pool on every readable host, shared once", () => {
    const s = withPool(pooled("first", [account("codex", 1, 1, 10), account("claude-code", 1, 1, 40)]));
    s.hosts[1] = { ...s.hosts[1]!, connected: false };
    const [server, laptop] = sourceHosts(s, NOW);
    expect(server!.providers.map((p) => [p.providerId, p.windows[0]!.usedPercent])).toEqual([
      ["codex", 10],
      ["claude-code", 40],
    ]);
    // The disconnected laptop keeps its own numbers.
    expect(laptop!.providers.map((p) => p.windows[0]!.usedPercent)).toEqual([72]);
  });
});

describe("indicatorView with the pool", () => {
  it("puts the pool tab last after the machines and opens on a machine", () => {
    const view = indicatorView(withPool(pooled("after", [account("codex", 1, 2, 10), account("codex", 2, 2, 20)])), NOW);
    expect(view.groups.map((g) => g.hostId)).toEqual(["host_server", "host_laptop", POOL_GROUP_ID]);
    expect(view.showHosts).toBe(true);
    expect(view.defaultGroup?.pool).toBe(false);
    expect(view.groups[2]!.providers.map((p) => p.account)).toEqual([
      { number: 1, count: 2 },
      { number: 2, count: 2 },
    ]);
    // The compact widgets still read the machines.
    expect(view.worst).toMatchObject({ pool: false, usedPercent: 72 });
  });

  it("puts the pool tab first, opens on it and draws the widgets from it", () => {
    const view = indicatorView(withPool(pooled("first", [account("codex", 1, 2, 10), account("codex", 2, 2, 20)])), NOW);
    expect(view.groups.map((g) => g.hostId)).toEqual([POOL_GROUP_ID, "host_server", "host_laptop"]);
    expect(view.defaultGroup?.hostId).toBe(POOL_GROUP_ID);
    expect(view.worst).toMatchObject({ pool: true, hostName: null, providerId: "codex" });
    expect(indicatorTitle(en, view.worst!, NOW)).toContain("Pool");
  });

  it("shows the pool tab even with one machine", () => {
    const s: LimitsSnapshot = { ...snap([host("host_server", "Server", [provider("codex", [paced("Current session", 10, 20)])])]), pool: pooled("after", []) };
    const view = indicatorView(s, NOW);
    expect(view.groups.map((g) => g.hostId)).toEqual(["host_server", POOL_GROUP_ID]);
    expect(view.showHosts).toBe(true);
  });

  it("leaves hidden providers out of the pool tab", () => {
    const view = indicatorView(withPool(pooled("after", [account("codex", 1, 1, 10), account("claude-code", 1, 1, 10)])), NOW, ["codex"]);
    expect(view.groups.at(-1)!.providers.map((p) => p.provider.providerId)).toEqual(["claude-code"]);
  });
});

describe("bannerView with the pool first", () => {
  it("shows the thread's provider from its freest pool account", () => {
    const s = withPool(pooled("first", [account("codex", 1, 2, 60), account("codex", 2, 2, 15)]));
    const view = bannerView(en, s, null, { providerId: "codex", hostId: "host_laptop" }, NOW);
    expect(view).toMatchObject({ kind: "limits", staleSince: null });
    if (view.kind !== "limits") throw new Error("no limits");
    expect(view.primary.windows[0]!.usedPercent).toBe(15);
  });

  it("keeps the host's own numbers with the pool after the machines", () => {
    const s = withPool(pooled("after", [account("codex", 1, 1, 15)]));
    const view = bannerView(en, s, null, { providerId: "codex", hostId: "host_laptop" }, NOW);
    if (view.kind !== "limits") throw new Error("no limits");
    expect(view.primary.windows[0]!.usedPercent).toBe(72);
  });
});

describe("headroom and the CLI with the pool", () => {
  const s = withPool(pooled("after", [account("codex", 1, 2, 10), account("codex", 2, 2, 50, { message: null })]));

  it("ranks every pool account with its number", () => {
    const entries = providerHeadroom(s, NOW);
    const pool = entries.filter((e) => e.pool !== null);
    expect(pool.map((e) => [e.pool, e.hosts])).toEqual([
      [{ number: 1, count: 2 }, []],
      [{ number: 2, count: 2 }, []],
    ]);
    expect(providerHeadroom(s, NOW, { hostId: "host_server" }).every((e) => e.pool === null)).toBe(true);
    expect(headroomReport(s, NOW, { hidden: ["codex"] }).entries).toEqual([]);
  });

  function cli(snapshot: LimitsSnapshot) {
    const service = { snapshot: async () => snapshot, refresh: async () => snapshot } as unknown as Service;
    const { bb, harness } = createFakePluginHost({ pluginId: "usage-forecast" });
    bb.cli.register(createCli(service, () => NOW, async () => [], noTokens));
    return (...argv: string[]) => harness.runCli(argv);
  }

  it("prints the pool after the machines or first", async () => {
    const after = (await cli(s)("status")).stdout;
    expect(after.indexOf("Account pool, polled")).toBeGreaterThan(after.indexOf("Limits, polled"));
    expect(after).toContain("  codex 2 (Plus): ok");
    const first = (await cli({ ...s, pool: { ...s.pool!, position: "first" } })("status")).stdout;
    expect(first.indexOf("Account pool, polled")).toBeLessThan(first.indexOf("Limits, polled"));
    const off = (await cli(withPool(null))("status")).stdout;
    expect(off).not.toContain("Account pool");
  });

  it("says which account the pool gives new chats, and dates readings of a failed one", async () => {
    const pool = s.pool!;
    const marked = {
      ...s,
      pool: {
        ...pool,
        accounts: [
          { ...pool.accounts[0]!, picked: true },
          { ...pool.accounts[1]!, picked: false, status: "error" as const, message: "rate limited", measuredAt: NOW - 20 * MIN_MS },
        ],
      },
    };
    const run = cli(marked);
    const out = (await run("status")).stdout;
    expect(out.match(/given to new chats by the pool/g)).toHaveLength(1);
    expect(out).toContain("    data from ");
    const json = JSON.parse((await run("status", "--json")).stdout);
    expect(json.pool.accounts.map((a: { picked?: boolean }) => a.picked)).toEqual([true, false]);
  });

  it("names pool accounts in the headroom list and the JSON", async () => {
    const run = cli(s);
    expect((await run("headroom")).stdout).toContain("codex 1 in the account pool (Plus): headroom");
    const json = JSON.parse((await run("status", "--json")).stdout);
    expect(json.pool.accounts[0]).toMatchObject({ number: 1, count: 2, hidden: false });
    expect(json.pool.accounts[0].windows[0].verdict).toBeTruthy();
  });
});
