import { describe, expect, it } from "vitest";
import type { NotifyAccount } from "../src/server/limit-notifier";
import { PoolPoller, poolAccountId, poolUsage, poolWindowLabel, readPool, type PoolRpc } from "../src/server/pool";
import { poolScope, type Storage } from "../src/server/storage";
import type { AccountPool } from "../src/shared/setting-enums";
import { HOUR_MS } from "../src/shared/windows";
import { Clock, iso, makeStorage, MIN, NOW } from "./helpers";

const EMAIL = "someone@example.com";
const KEY = "acct-key-123";

function usage(session: number, weekly: number, over: Record<string, unknown> = {}) {
  return {
    status: "ok",
    planLabel: "Plus",
    plan: { id: "plus", multiplier: null },
    accountEmail: EMAIL,
    accountKey: KEY,
    message: null,
    windows: [
      { kind: "five-hour", id: "w1", label: "5-hour limit", usedPercent: session, resetsAt: iso(NOW + 2 * HOUR_MS), model: null, cost: null },
      { kind: "weekly", id: "w2", label: "Weekly", usedPercent: weekly, resetsAt: iso(NOW + 72 * HOUR_MS), model: null, cost: null },
    ],
    ...over,
  };
}

interface Resource {
  id: string;
  providerId: string;
  usage: unknown;
  observedAt?: number | null;
  fail?: string;
}

/** A stand-in for the `account-pool` plugin's `provider-usage.v1` RPC. */
class FakePool {
  resources: Resource[] = [];
  listFails: string | null = null;
  /** The `status.get` answer; null answers like a pool without the method. */
  status: unknown = { accepting: true, routing: { claude: true, codex: true }, accounts: [] };
  calls: { method: string; input: Record<string, string | boolean> | null }[] = [];
  rpc: PoolRpc = async (method, input, output) => {
    this.calls.push({ method, input });
    if (method === "status.get") {
      if (this.status === null) throw new Error("unknown_method");
      return output.parse(this.status);
    }
    if (method === "provider-usage.v1.listResources") {
      if (this.listFails !== null) throw new Error(this.listFails);
      return output.parse({
        resources: this.resources.map((r) => ({ id: r.id, accountKey: KEY, providerId: r.providerId, label: EMAIL, scope: "global" })),
      });
    }
    expect(method).toBe("provider-usage.v1.getResource");
    const r = this.resources.find((x) => x.id === input?.resourceId);
    if (r === undefined) throw new Error("unknown resource");
    if (r.fail !== undefined) throw new Error(r.fail);
    return output.parse({ accountKey: KEY, observedAt: r.observedAt ?? null, usage: r.usage });
  };
}

/** One per poll. */
const listCalls = (fake: FakePool) => fake.calls.filter((c) => c.method === "provider-usage.v1.listResources");

function setup(setting: AccountPool = "first") {
  const fake = new FakePool();
  const storage = makeStorage();
  const clock = new Clock();
  const state = { setting, invalidations: 0, warnings: [] as string[], polled: [] as NotifyAccount[][], pushFails: false, poolerOff: false as boolean | null };
  const poller = new PoolPoller({
    rpc: fake.rpc,
    storage,
    setting: async () => state.setting,
    poolerOff: async () => {
      if (state.poolerOff === null) throw new Error("no plugin list");
      return state.poolerOff;
    },
    intervalMinutes: async () => 2,
    invalidate: () => {
      state.invalidations += 1;
    },
    afterPoll: async (accounts) => {
      state.polled.push(accounts);
      if (state.pushFails) throw new Error("push down");
    },
    now: clock.now,
    log: { warn: (m) => state.warnings.push(m) },
  });
  return { fake, storage, clock, state, poller };
}

/** Every string stored under the plugin's keys, for leak checks. */
async function dump(storage: Storage, accountIds: string[]): Promise<string> {
  const parts = [JSON.stringify(await storage.poolIndex())];
  for (const id of accountIds) parts.push(JSON.stringify(await storage.latest(poolScope(id))));
  return parts.join("\n");
}

describe("pool window labels", () => {
  it("names the pool's windows like the host's", () => {
    expect(poolWindowLabel({ label: "5-hour limit", kind: "five-hour" })).toBe("Current session");
    expect(poolWindowLabel({ label: "Weekly", kind: "weekly" })).toBe("Weekly limit");
    expect(poolWindowLabel({ label: "Weekly", kind: "weekly", model: "fable" })).toBe("Fable");
    expect(poolWindowLabel({ label: "Daily cap", kind: "daily" })).toBe("Daily cap");
  });

  it("drops the e-mail and the account key from the usage", () => {
    const out = JSON.stringify(poolUsage(usage(10, 20)));
    expect(out).not.toContain(EMAIL);
    expect(out).not.toContain(KEY);
    expect(out).toContain("Current session");
    expect(poolUsage({ status: "nonsense" })).toBeNull();
  });

  it("gives a resource a short stable id", () => {
    expect(poolAccountId("res_1")).toMatch(/^[0-9a-f]{12}$/);
    expect(poolAccountId("res_1")).toBe(poolAccountId("res_1"));
    expect(poolAccountId("res_1")).not.toBe(poolAccountId("res_2"));
  });
});

describe("PoolPoller", () => {
  it("does nothing while the setting is off", async () => {
    const { fake, poller, storage, state } = setup("off");
    fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(10, 20) }];
    await poller.tick();
    await poller.poll();
    expect(fake.calls).toEqual([]);
    expect(await storage.poolIndex()).toBeNull();
    expect(await readPool(storage, "off", NOW)).toBeNull();
    expect(state.invalidations).toBe(0);
  });

  it("stores each account under its own scope without identifiers and numbers them", async () => {
    const { fake, poller, storage, state } = setup("after");
    fake.resources = [
      { id: "res_1", providerId: "codex", usage: usage(10, 20), observedAt: NOW - MIN },
      { id: "res_2", providerId: "codex", usage: usage(50, 60) },
      { id: "res_3", providerId: "claude-code", usage: usage(5, 15) },
    ];
    await poller.tick();
    expect(fake.calls.filter((c) => c.method === "provider-usage.v1.getResource").map((c) => c.input?.refresh)).toEqual([false, false, false]);
    expect(state.invalidations).toBe(1);

    const pool = (await readPool(storage, "after", NOW))!;
    expect(pool).toMatchObject({ position: "after", polledAt: NOW, pollError: null });
    // bb's time of the reading; without one the read's own time does not pass for it (UF-47).
    expect(pool.accounts.map((p) => [p.observedAt, p.measuredAt])).toEqual([[NOW - MIN, NOW - MIN], [null, NOW], [null, NOW]]);
    expect(pool.accounts.map((a) => [a.providerId, a.number, a.count])).toEqual([
      ["codex", 1, 2],
      ["codex", 2, 2],
      ["claude-code", 1, 1],
    ]);
    const first = pool.accounts[0]!;
    expect(first).toMatchObject({ status: "ok", planLabel: "Plus", measuredAt: NOW - MIN, checkedAt: NOW });
    expect(first.windows.map((w) => [w.label, w.usedPercent])).toEqual([
      ["Current session", 10],
      ["Weekly limit", 20],
    ]);

    const stored = await dump(storage, pool.accounts.map((a) => a.accountId));
    for (const secret of [EMAIL, KEY, "res_1", "res_2", "res_3"]) expect(stored).not.toContain(secret);
    expect(JSON.stringify(pool)).not.toContain(EMAIL);
  });

  it("hands each account's fresh limits over after a poll, without identifiers", async () => {
    const { fake, poller, state, storage } = setup();
    fake.resources = [
      { id: "res_1", providerId: "codex", usage: usage(10, 20) },
      { id: "res_2", providerId: "codex", usage: usage(50, 60), fail: "timeout" },
    ];
    const statusAccount = (id: string, active: boolean) => ({ id, provider: "codex", enabled: true, active, limitWindows: [], familyWeekly: {} });
    fake.status = { accepting: true, routing: { codex: true }, accounts: [statusAccount("res_1", true), statusAccount("res_2", false)] };
    await poller.poll();
    expect(state.polled[0]!.map((a) => [a.number, a.count, a.picked, a.provider?.windows[0]?.usedPercent ?? null])).toEqual([
      [1, 2, true, 10],
      [2, 2, false, null],
    ]);
    for (const secret of [EMAIL, KEY, "res_1", "res_2"]) expect(JSON.stringify(state.polled)).not.toContain(secret);

    // The pool moves on to the other account: the first one still counts as picked for one poll.
    fake.status = { accepting: true, routing: { codex: true }, accounts: [statusAccount("res_1", false), statusAccount("res_2", true)] };
    await poller.poll();
    await poller.poll();
    expect(state.polled.slice(1).map((p) => p.map((a) => a.picked))).toEqual([[true, true], [false, true]]);

    // A failed push leaves the poll as it was; a pool that cannot be listed hands nothing over.
    state.pushFails = true;
    await poller.poll();
    expect((await storage.poolIndex())!.pollError).toBeNull();
    expect(state.warnings).toContain("account pool pushes: push down");
    fake.listFails = "Plugin account-pool is not installed";
    await poller.poll();
    expect(state.polled).toHaveLength(4);
  });

  it("asks bb for fresh numbers on a manual poll", async () => {
    const { fake, poller } = setup();
    fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(10, 20) }];
    await poller.poll();
    expect(fake.calls.find((c) => c.method === "provider-usage.v1.getResource")?.input).toEqual({ resourceId: "res_1", refresh: true });
  });

  it("a manual poll during a scheduled one still asks for fresh numbers, once (UF-44)", async () => {
    const { fake, poller } = setup();
    fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(10, 20) }];
    await Promise.all([poller.poll(false), poller.poll(), poller.poll()]);
    const reads = fake.calls.filter((c) => c.method === "provider-usage.v1.getResource").map((c) => c.input?.refresh);
    expect(reads).toEqual([false, true]);
  });

  it("waits for the interval between ticks and backs off after a failure", async () => {
    const { fake, poller, clock } = setup();
    fake.listFails = "Plugin account-pool is not installed";
    await poller.tick();
    expect(listCalls(fake)).toHaveLength(1);
    clock.advance(2 * MIN);
    await poller.tick();
    // After one failure the next try waits 5 minutes.
    expect(listCalls(fake)).toHaveLength(1);
    clock.advance(3 * MIN);
    fake.listFails = null;
    await poller.tick();
    expect(listCalls(fake)).toHaveLength(2);
    clock.advance(MIN);
    await poller.tick();
    expect(listCalls(fake)).toHaveLength(2);
    clock.advance(2 * MIN);
    await poller.tick();
    expect(listCalls(fake)).toHaveLength(3);
  });

  it("reports a pool that cannot be listed and keeps the accounts read before", async () => {
    const { fake, poller, storage, state, clock } = setup();
    fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(10, 20) }];
    await poller.poll();
    fake.listFails = "Plugin account-pool is not installed";
    clock.advance(MIN);
    await poller.poll();
    const pool = (await readPool(storage, "first", clock.value))!;
    expect(pool.pollError).toBe("Account Pooler: Plugin account-pool is not installed");
    expect(pool.accounts).toHaveLength(1);
    expect(state.warnings).toEqual(["account pool poll: Account Pooler: Plugin account-pool is not installed"]);
  });

  it("keeps one account's failure on its own row", async () => {
    const { fake, poller, storage, clock } = setup();
    fake.resources = [
      { id: "res_1", providerId: "codex", usage: usage(10, 20) },
      { id: "res_2", providerId: "codex", usage: usage(30, 40) },
    ];
    await poller.poll();
    fake.resources[1]!.fail = "timed out";
    clock.advance(MIN);
    await poller.poll();
    const pool = (await readPool(storage, "first", clock.value))!;
    expect(pool.pollError).toBeNull();
    expect(pool.accounts.map((a) => a.status)).toEqual(["ok", "error"]);
    const failed = pool.accounts[1]!;
    expect(failed.message).toBe("timed out");
    // The last numbers stay, without forecast and pace.
    expect(failed.windows.map((w) => [w.usedPercent, w.forecast, w.pace])).toEqual([
      [30, null, null],
      [40, null, null],
    ]);
  });

  it("forgets an account that left the pool", async () => {
    const { fake, poller, storage } = setup();
    fake.resources = [
      { id: "res_1", providerId: "codex", usage: usage(10, 20) },
      { id: "res_2", providerId: "codex", usage: usage(30, 40) },
    ];
    await poller.poll();
    const gone = poolAccountId("res_2");
    expect((await storage.latest(poolScope(gone))).providers).toHaveLength(1);
    fake.resources.pop();
    await poller.poll();
    expect((await storage.latest(poolScope(gone))).providers).toEqual([]);
    const pool = (await readPool(storage, "first", NOW))!;
    expect(pool.accounts.map((a) => [a.number, a.count])).toEqual([[1, 1]]);
  });

  it("keeps history per account, so each gets its own forecast", async () => {
    const { fake, poller, storage, clock } = setup();
    fake.resources = [
      { id: "res_1", providerId: "codex", usage: usage(10, 20) },
      { id: "res_2", providerId: "codex", usage: usage(10, 20) },
    ];
    await poller.poll();
    clock.advance(30 * MIN);
    fake.resources[0]!.usage = usage(40, 22);
    fake.resources[1]!.usage = usage(11, 20);
    await poller.poll();
    const [busy, idle] = (await readPool(storage, "first", clock.value))!.accounts;
    const session = (a: typeof busy) => a!.windows.find((w) => w.label === "Current session")!;
    expect(session(busy).forecast?.current?.projectedPercent ?? 0).toBeGreaterThan(session(idle).forecast?.current?.projectedPercent ?? 0);
  });

  it("drops the forecast of numbers older than 30 minutes", async () => {
    const { fake, poller, storage } = setup();
    fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(10, 20) }];
    await poller.poll();
    const fresh = (await readPool(storage, "first", NOW))!.accounts[0]!;
    expect(fresh.windows.some((w) => w.forecast !== null)).toBe(true);
    const old = (await readPool(storage, "first", NOW + 31 * MIN))!.accounts[0]!;
    expect(old.windows.every((w) => w.forecast === null && w.pace === null)).toBe(true);
  });

  it("shows an account that was never read as an error row", async () => {
    const storage = makeStorage();
    await storage.setPoolIndex({ polledAt: NOW, pollError: null, accounts: [{ accountId: "abc123abc123", providerId: "codex" }] });
    const pool = (await readPool(storage, "first", NOW))!;
    expect(pool.accounts[0]).toMatchObject({ status: "error", message: "Not read yet", windows: [] });
  });
});

/** A `status.get` account as bb 0.52 answers it, with the fields this plugin must not keep. */
function statusAccount(id: string, provider: "claude" | "codex", over: Record<string, unknown> = {}) {
  return {
    id,
    provider,
    kind: "oauth",
    label: EMAIL,
    email: EMAIL,
    enabled: true,
    active: false,
    status: "ready",
    limitWindows: [],
    familyWeekly: { fable: null, sonnet: null, opus: null, haiku: null, other: null },
    ...over,
  };
}

const reading = (utilization: number | null, resetAt: number | null, observedAt = NOW - 10 * MIN) => ({
  utilization,
  resetAt,
  status: null,
  observedAt,
  source: "usage",
});

describe("PoolPoller and the pool's status", () => {
  it("marks the accounts the pool gives new chats, and keeps no identifier", async () => {
    const { fake, poller, storage } = setup();
    fake.resources = [
      { id: "res_1", providerId: "codex", usage: usage(10, 20) },
      { id: "res_2", providerId: "codex", usage: usage(30, 40) },
      { id: "res_3", providerId: "claude-code", usage: usage(5, 15) },
    ];
    fake.status = {
      accepting: true,
      routing: { claude: false, codex: true },
      accounts: [
        statusAccount("res_1", "codex", { active: true }),
        statusAccount("res_2", "codex"),
        statusAccount("res_3", "claude", { active: true }),
      ],
    };
    await poller.poll();
    const pool = (await readPool(storage, "first", NOW))!;
    // Claude routing is off, so its active account is not given to chats.
    expect(pool.accounts.map((a) => a.picked)).toEqual([true, false, false]);
    const stored = await dump(storage, pool.accounts.map((a) => a.accountId));
    for (const secret of [EMAIL, KEY, "res_1", "res_2", "res_3"]) expect(stored).not.toContain(secret);
  });

  it("marks nothing while the pool stops accepting or an account is disabled", async () => {
    const { fake, poller, storage } = setup();
    fake.resources = [
      { id: "res_1", providerId: "codex", usage: usage(10, 20) },
      { id: "res_2", providerId: "codex", usage: usage(30, 40) },
    ];
    fake.status = {
      accepting: true,
      routing: { claude: true, codex: true },
      accounts: [statusAccount("res_1", "codex", { active: true, enabled: false }), statusAccount("res_2", "codex", { active: true })],
    };
    await poller.poll();
    expect((await readPool(storage, "first", NOW))!.accounts.map((a) => a.picked)).toEqual([false, true]);
    (fake.status as { accepting: boolean }).accepting = false;
    await poller.poll();
    expect((await readPool(storage, "first", NOW))!.accounts.map((a) => a.picked)).toEqual([false, false]);
  });

  it("leaves the choice unknown without status.get or its active field, and the limits poll goes on", async () => {
    const { fake, poller, storage, state } = setup();
    fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(10, 20) }];
    fake.status = null;
    await poller.poll();
    await poller.poll();
    let pool = (await readPool(storage, "first", NOW))!;
    expect(pool.pollError).toBeNull();
    expect(pool.accounts[0]).toMatchObject({ status: "ok" });
    expect(pool.accounts[0]!.picked).toBeUndefined();
    expect(state.warnings).toEqual(["account pool status: unknown_method"]);

    const { active: _active, ...older } = statusAccount("res_1", "codex");
    fake.status = { accepting: true, routing: { claude: true, codex: true }, accounts: [older] };
    await poller.poll();
    pool = (await readPool(storage, "first", NOW))!;
    expect(pool.accounts[0]!.picked).toBeUndefined();
  });

  describe("where a new chat starts (UF-56)", () => {
    /** The routes after one poll of a pool with these `status.get` accounts; `listed` have limits to read. */
    async function routes(accounts: unknown[], over: Record<string, unknown> = {}, listed = ["res_1", "res_2"]) {
      const { fake, poller, storage } = setup("after");
      fake.resources = listed.map((id) => ({ id, providerId: "codex", usage: usage(10, 20) }));
      fake.status = { accepting: true, routing: { claude: true, codex: true }, accounts, parent: null, ...over };
      await poller.poll();
      const pool = (await readPool(storage, "after", NOW))!;
      for (const secret of [EMAIL, "res_1", "res_2"]) expect(await dump(storage, [])).not.toContain(secret);
      return pool.newChats;
    }
    const [one, two] = [poolAccountId("res_1"), poolAccountId("res_2")];
    const codex = (id: string, over: Record<string, unknown> = {}) => statusAccount(id, "codex", over);
    const parent = (mode: string, serves: boolean) => ({ baseUrl: "http://parent", mode, availability: { claude: false, codex: serves } });

    it("on the machine's sign-in while the routing is off or no account is enabled", async () => {
      expect(await routes([codex("res_1", { active: true })], { routing: { claude: true, codex: false } })).toEqual({ "claude-code": "host", codex: "host" });
      expect(await routes([codex("res_1", { enabled: false, status: "disabled" })])).toMatchObject({ codex: "host" });
    });

    it("on the accounts the pool calls active", async () => {
      expect(await routes([codex("res_1"), codex("res_2", { active: true })])).toMatchObject({ codex: [two] });
      expect(await routes([codex("res_1", { active: true }), codex("res_2", { active: true })])).toMatchObject({ codex: [one, two] });
      expect(await routes([codex("res_1", { active: true }), codex("res_2", { status: "held" })])).toMatchObject({ codex: [one] });
    });

    it("on any usable account before the pool's first chat, or once the active one is refused or used up", async () => {
      expect(await routes([codex("res_1"), codex("res_2")])).toMatchObject({ codex: [one, two] });
      expect(await routes([codex("res_1"), codex("res_2", { enabled: false })])).toMatchObject({ codex: [one] });
      for (const status of ["error", "exhausted"]) {
        expect(await routes([codex("res_1", { active: true, status }), codex("res_2")])).toMatchObject({ codex: [two] });
      }
    });

    it("on any usable account while the active one has a used-up model family", async () => {
      const family = (fable: unknown) => routes([codex("res_1", { active: true, familyWeekly: { fable, opus: null } }), codex("res_2")]);
      for (const used of [reading(0.98, NOW + HOUR_MS), reading(1, null), { ...reading(null, NOW + HOUR_MS), status: "rejected" }]) {
        expect(await family(used)).toMatchObject({ codex: [one, two] });
      }
      for (const free of [reading(0.97, NOW + HOUR_MS), reading(1, NOW), reading(null, null)]) expect(await family(free)).toMatchObject({ codex: [one] });
    });

    it("on another account once the active one is past the switch threshold, while one is below it", async () => {
      // Extra usage keeps a used-up account `ready`.
      const at = (utilization: number, resetAt = NOW + HOUR_MS) => ({ limitWindows: [{ slot: "primary", windowMinutes: 300, ...reading(utilization, resetAt) }] });
      const both = (a: Record<string, unknown>, b: Record<string, unknown>) => routes([codex("res_1", { active: true, ...a }), codex("res_2", b)]);
      expect(await both(at(1), at(0.2))).toMatchObject({ codex: [two] });
      expect(await both(at(0.98), at(0.2))).toMatchObject({ codex: [two] });
      expect(await both(at(0.97), at(0.2))).toMatchObject({ codex: [one] });
      expect(await both(at(1, NOW), at(0.2))).toMatchObject({ codex: [one] });
      expect(await both(at(0.99), at(0.98))).toMatchObject({ codex: [one] });
      // The chat's family may be used up on the one below: then it can be either.
      expect(await both(at(1), { ...at(0.2), familyWeekly: { fable: reading(1, null) } })).toMatchObject({ codex: [one, two] });
    });

    it("on none with quota when every enabled account is used up", async () => {
      const used = { status: "exhausted" };
      expect(await routes([codex("res_1", { ...used, active: true })])).toMatchObject({ codex: "none" });
      expect(await routes([codex("res_1", used), codex("res_2", used)])).toMatchObject({ codex: "none" });
      expect(await routes([codex("res_1", used), codex("res_2", { enabled: false })])).toMatchObject({ codex: "none" });
      expect(await routes([codex("res_1", used), codex("res_2", { status: "error" })])).toMatchObject({ codex: "unknown" });
    });

    it("unknown when the account is held or in no known state, or the pool stops accepting", async () => {
      for (const status of ["held", undefined, "odd"]) {
        expect(await routes([codex("res_1", { active: true, status }), codex("res_2")])).toMatchObject({ codex: "unknown" });
      }
      for (const status of ["held", "error"]) expect(await routes([codex("res_1", { status })])).toMatchObject({ codex: "unknown" });
      expect(await routes([codex("res_1", { active: true })], { accepting: false })).toMatchObject({ codex: "unknown" });
      expect(await routes([codex("res_1", { active: true })], { routing: { claude: true } })).toMatchObject({ codex: "unknown" });
    });

    it("unknown on an API key, whose limits nobody reads", async () => {
      const key = (over = {}) => codex("res_key", { kind: "api-key", ...over });
      expect(await routes([key({ active: true }), codex("res_1")])).toMatchObject({ codex: "unknown" });
      expect(await routes([key(), codex("res_1")])).toMatchObject({ codex: "unknown" });
      expect(await routes([key()], {}, [])).toMatchObject({ codex: "unknown" });
      expect(await routes([key(), codex("res_1", { active: true })])).toMatchObject({ codex: [one] });
    });

    it("on the machine's sign-in when the list fails because bb's pooler is off, and only then", async () => {
      const { fake, poller, storage, state } = setup("after");
      fake.listFails = "not running";
      for (const [off, said] of [[true, { "claude-code": "host", codex: "host" }], [false, undefined], [null, undefined]] as const) {
        state.poolerOff = off;
        await poller.poll();
        expect(await readPool(storage, "after", NOW)).toMatchObject({ pollError: "Account Pooler: not running" });
        expect((await readPool(storage, "after", NOW))!.newChats).toEqual(said);
      }
    });

    it("a parent server's pool serves in place of this one's accounts", async () => {
      const own = [codex("res_1", { active: true })];
      expect(await routes(own, { parent: parent("proxy", true) })).toEqual({ "claude-code": "host", codex: "unknown" });
      expect(await routes(own, { parent: parent("proxy", false) })).toMatchObject({ codex: "host" });
      expect(await routes(own, { parent: parent("isolate", true) })).toMatchObject({ codex: [one] });
      for (const odd of [undefined, "odd"]) expect(await routes(own, { parent: odd })).toMatchObject({ codex: "unknown" });
    });

    it("is not said after a failed status read or list, and a stored one in another shape is dropped", async () => {
      const { fake, poller, storage } = setup("after");
      const said = async () => (await readPool(storage, "after", NOW))!.newChats;
      fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(10, 20) }];
      const answer = { accepting: true, routing: { claude: true, codex: true }, accounts: [codex("res_1", { active: true })], parent: null };
      for (const fail of [() => (fake.status = null), () => (fake.listFails = "down")]) {
        fake.status = answer;
        await poller.poll();
        expect(await said()).toMatchObject({ codex: [one] });
        fail();
        await poller.poll();
        expect(await said()).toBeUndefined();
      }
      await storage.setPoolIndex({ polledAt: NOW, pollError: null, accounts: [], newChats: { codex: "elsewhere" } as never });
      expect(await said()).toBeUndefined();
    });
  });

  it("shows the pool's last readings while an account has no windows of its own", async () => {
    const { fake, poller, storage, clock } = setup();
    fake.resources = [{ id: "res_1", providerId: "claude-code", usage: usage(0, 0), fail: "rate limited" }];
    fake.status = {
      accepting: true,
      routing: { claude: true, codex: true },
      accounts: [
        statusAccount("res_1", "claude", {
          limitWindows: [
            { slot: "primary", windowMinutes: 300, ...reading(0.42, NOW + 2 * HOUR_MS, NOW - 20 * MIN) },
            { slot: "secondary", windowMinutes: 10080, ...reading(0.2, NOW + 72 * HOUR_MS) },
            { slot: "secondary", windowMinutes: 1440, ...reading(0.9, NOW + HOUR_MS) },
          ],
          familyWeekly: { fable: reading(0.5, NOW + 72 * HOUR_MS), sonnet: reading(null, null), opus: null, haiku: null, other: null },
        }),
      ],
    };
    await poller.poll();
    let account = (await readPool(storage, "first", NOW))!.accounts[0]!;
    expect(account).toMatchObject({ status: "error", message: "rate limited", measuredAt: NOW - 20 * MIN });
    expect(account.windows.map((w) => [w.label, w.model, w.usedPercent, w.forecast, w.pace])).toEqual([
      ["Current session", null, 42, null, null],
      ["Weekly limit", null, 20, null, null],
      ["Fable", "fable", 50, null, null],
    ]);
    // A window whose reset has passed drops out.
    account = (await readPool(storage, "first", NOW + 3 * HOUR_MS))!.accounts[0]!;
    expect(account.windows.map((w) => w.label)).toEqual(["Weekly limit", "Fable"]);

    // The status read fails: the readings stay, they carry their own time.
    fake.status = null;
    clock.advance(MIN);
    await poller.poll();
    expect((await readPool(storage, "first", clock.value))!.accounts[0]!.windows).toHaveLength(3);

    // The account's own reading replaces them and starts its history.
    delete fake.resources[0]!.fail;
    fake.resources[0]!.usage = usage(45, 21);
    clock.advance(MIN);
    await poller.poll();
    account = (await readPool(storage, "first", clock.value))!.accounts[0]!;
    expect(account.status).toBe("ok");
    expect(account.windows.map((w) => [w.label, w.usedPercent])).toEqual([
      ["Current session", 45],
      ["Weekly limit", 21],
    ]);
  });

  it("shows them too, with the account's status, when it answers without windows", async () => {
    const { fake, poller, storage } = setup();
    fake.resources = [{ id: "res_1", providerId: "claude-code", usage: usage(0, 0, { status: "expired", windows: [] }) }];
    fake.status = {
      accepting: true,
      routing: { claude: true, codex: true },
      accounts: [statusAccount("res_1", "claude", { limitWindows: [{ slot: "primary", windowMinutes: 300, ...reading(0.42, NOW + 2 * HOUR_MS) }] })],
    };
    await poller.poll();
    const { accounts } = (await readPool(storage, "first", NOW))!;
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ status: "expired", planLabel: "Plus", planMultiplier: null, measuredAt: NOW - 10 * MIN });
    expect(accounts[0]!.windows.map((w) => [w.label, w.usedPercent])).toEqual([["Current session", 42]]);
    expect(accounts[0]).not.toHaveProperty("open");
  });

  it("a window past its reset loses its pace, the others keep theirs", async () => {
    const { fake, poller, storage } = setup();
    const answer = usage(50, 20);
    answer.windows[0]!.resetsAt = iso(NOW + 10 * MIN);
    fake.resources = [{ id: "res_1", providerId: "codex", usage: answer }];
    await poller.poll();
    const paces = async (now: number) => (await readPool(storage, "first", now))!.accounts[0]!.windows.map((w) => w.pace);
    expect(await paces(NOW + 9 * MIN)).toEqual(["calm", "calm"]);
    expect(await paces(NOW + 11 * MIN)).toEqual([null, "calm"]);
  });

  it("is there, without accounts, before the first poll", async () => {
    expect(await readPool(makeStorage(), "after", NOW)).toEqual({ position: "after", polledAt: null, pollError: null, accounts: [] });
  });

  it("keeps the account's own last windows over the pool's readings", async () => {
    const { fake, poller, storage, clock } = setup();
    fake.resources = [{ id: "res_1", providerId: "codex", usage: usage(30, 40) }];
    fake.status = {
      accepting: true,
      routing: { claude: true, codex: true },
      accounts: [statusAccount("res_1", "codex", { limitWindows: [{ slot: "primary", windowMinutes: 300, ...reading(0.9, NOW + HOUR_MS) }] })],
    };
    await poller.poll();
    fake.resources[0]!.fail = "timed out";
    clock.advance(MIN);
    await poller.poll();
    const account = (await readPool(storage, "first", clock.value))!.accounts[0]!;
    expect(account.windows.map((w) => w.usedPercent)).toEqual([30, 40]);
  });

  it("drops stored pool entries and readings in another shape", async () => {
    const storage = makeStorage();
    await storage.setPoolIndex({
      polledAt: NOW,
      pollError: null,
      accounts: [
        { accountId: "abc123abc123", providerId: "codex", picked: "yes", observed: { at: NOW, windows: [{ label: 1 }] } } as never,
        { accountId: "def456def456", providerId: "codex", picked: true, observed: { at: NOW, windows: [{ label: "Weekly limit", model: null, usedPercent: 5, resetsAt: null, durationMs: 1 }] } },
      ],
    });
    const index = (await storage.poolIndex())!;
    expect(index.accounts).toEqual([
      { accountId: "abc123abc123", providerId: "codex" },
      { accountId: "def456def456", providerId: "codex", picked: true, observed: { at: NOW, windows: [{ label: "Weekly limit", model: null, usedPercent: 5, resetsAt: null, durationMs: 1 }] } },
    ]);
  });
});
