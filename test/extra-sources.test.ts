import { describe, expect, it } from "vitest";
import { ExtraSources, type SourceRpc } from "../src/server/extra-sources";
import { LIST_METHOD } from "../src/server/pool";

const EMAIL = "someone@example.com";

interface Res {
  pluginId: string;
  id: string;
  providerId: string;
  scope?: unknown;
  fail?: string;
}

const kimiUsage = {
  status: "ok",
  planLabel: "Kimi Code",
  accountEmail: EMAIL,
  accountKey: "k-1",
  windows: [
    { kind: "five-hour", id: "a", label: "5h", usedPercent: 20, resetsAt: "2026-12-19T20:00:00.000Z" },
    { kind: "daily", id: "b", label: "Daily", usedPercent: 40, resetsAt: "2026-12-20T00:00:00.000Z" },
  ],
};

function setup(resources: Res[], publishers = ["kimi-usage", "provider-codex", "account-pool", "gemini-quota"]) {
  const state = { discovers: 0, calls: [] as { pluginId: string; method: string; input: unknown }[], warnings: [] as string[], now: 0, observedAt: 1 as unknown, listFails: new Set<string>(), discoverFails: false };
  const rpc: SourceRpc = async (pluginId, method, input, output) => {
    state.calls.push({ pluginId, method, input });
    if (method === LIST_METHOD) {
      if (state.listFails.has(pluginId)) throw new Error("list down");
      return output.parse({
        label: "group",
        resources: resources.filter((r) => r.pluginId === pluginId).map((r) => ({ id: r.id, providerId: r.providerId, label: EMAIL, accountKey: null, scope: r.scope })),
      });
    }
    const r = resources.find((x) => x.pluginId === pluginId && x.id === (input as { resourceId: string }).resourceId)!;
    if (r.fail !== undefined) throw new Error(r.fail);
    return output.parse({ accountKey: null, observedAt: state.observedAt, usage: kimiUsage });
  };
  const sources = new ExtraSources({
    discover: async (method) => {
      state.discovers++;
      if (state.discoverFails) throw new Error("no discovery");
      return [...publishers.map((pluginId) => ({ pluginId, method, displayName: pluginId })), { pluginId: "kimi-usage", method: "other.v1.x" }];
    },
    rpc,
    primaryHostId: async () => "host_a",
    now: () => state.now,
    log: { warn: (m) => state.warnings.push(m) },
  });
  return { sources, state };
}

const host = (hostId: string) => ({ kind: "host", hostId, hostName: "Server" });
const base = { codex: { status: "ok", windows: [] } };

describe("ExtraSources.merge", () => {
  it("adds a host-scoped provider to its host only, without account fields and with host labels", async () => {
    const { sources, state } = setup([{ pluginId: "kimi-usage", id: "r1", providerId: "Kimi Code", scope: host("host_b") }]);
    const out = (await sources.merge(base, "host_b")) as Record<string, any>;
    expect(Object.keys(out)).toEqual(["codex", "Kimi Code"]);
    expect(out["Kimi Code"].accountEmail).toBeUndefined();
    expect(out["Kimi Code"].accountKey).toBeUndefined();
    expect(out["Kimi Code"].windows.map((w: { label: string }) => w.label)).toEqual(["Current session", "Daily"]);
    expect(JSON.stringify(out)).not.toContain(EMAIL);
    expect(await sources.merge(base, "host_a")).toEqual(base);
    const gets = state.calls.filter((c) => c.method !== LIST_METHOD);
    expect(gets).toEqual([{ pluginId: "kimi-usage", method: "provider-usage.v1.getResource", input: { resourceId: "r1", refresh: false } }]);
  });

  it("passes on when the source took the usage, and null when it does not tell or tells nonsense (UF-47)", async () => {
    const { sources, state } = setup([{ pluginId: "kimi-usage", id: "r1", providerId: "Kimi Code", scope: host("host_a") }]);
    for (const [told, kept] of [[1_234, 1_234], [null, null], ["yesterday", null]]) {
      state.observedAt = told;
      expect(((await sources.merge(base, "host_a")) as Record<string, any>)["Kimi Code"]).toMatchObject({ status: "ok", observedAt: kept });
    }
  });

  it("skips bb's own publishers and the Account Pooler", async () => {
    const { sources, state } = setup([
      { pluginId: "provider-codex", id: "c", providerId: "codex-2", scope: host("host_a") },
      { pluginId: "account-pool", id: "p", providerId: "pooled", scope: { kind: "shared" } },
    ]);
    expect(await sources.merge(base, "host_a")).toEqual(base);
    expect(state.calls.map((c) => c.pluginId)).toEqual(["kimi-usage", "gemini-quota"]);
  });

  it("puts a shared resource on the primary host, and every resource when hosts are unknown", async () => {
    const { sources } = setup([{ pluginId: "gemini-quota", id: "g", providerId: "Gemini", scope: { kind: "shared" } }]);
    expect(Object.keys((await sources.merge(base, "host_a")) as object)).toContain("Gemini");
    expect(await sources.merge(base, "host_b")).toEqual(base);
    expect(Object.keys((await sources.merge(base, undefined)) as object)).toContain("Gemini");
  });

  it("never replaces a provider the host reports and keeps the first of two resources", async () => {
    const { sources, state } = setup([
      { pluginId: "kimi-usage", id: "x", providerId: "codex", scope: host("host_a") },
      { pluginId: "kimi-usage", id: "k1", providerId: "Kimi Code", scope: host("host_a") },
      { pluginId: "kimi-usage", id: "k2", providerId: "Kimi Code", scope: host("host_a") },
    ]);
    const out = (await sources.merge(base, "host_a")) as Record<string, unknown>;
    expect(out.codex).toBe(base.codex);
    expect(state.calls.filter((c) => c.method !== LIST_METHOD).map((c) => (c.input as { resourceId: string }).resourceId)).toEqual(["k1"]);
  });

  it("turns a failing read into an error row and logs it once", async () => {
    const { sources, state } = setup([{ pluginId: "kimi-usage", id: "r1", providerId: "Kimi Code", scope: host("host_a"), fail: "boom" }]);
    const out = (await sources.merge(base, "host_a")) as Record<string, any>;
    expect(out["Kimi Code"]).toEqual({ status: "error", message: "kimi-usage: boom" });
    state.now = 60_000;
    await sources.merge(base, "host_a");
    expect(state.warnings).toEqual(["usage source kimi-usage: boom"]);
  });

  it("leaves the answer alone when discovery or a list fails, or the answer is not an object", async () => {
    const { sources, state } = setup([{ pluginId: "kimi-usage", id: "r1", providerId: "Kimi Code", scope: host("host_a") }]);
    state.listFails.add("kimi-usage");
    expect(await sources.merge(base, "host_a")).toEqual(base);
    expect(await sources.merge(null, "host_a")).toBeNull();
    const other = setup([]);
    other.state.discoverFails = true;
    expect(await other.sources.merge(base, "host_a")).toEqual(base);
    expect(other.state.warnings).toEqual(["usage source discover: no discovery"]);
  });

  it("caches discovery for 10 minutes and the lists for one poll round", async () => {
    const { sources, state } = setup([{ pluginId: "kimi-usage", id: "r1", providerId: "Kimi Code", scope: host("host_a") }]);
    await sources.merge(base, "host_a");
    await sources.merge(base, "host_b");
    const lists = () => state.calls.filter((c) => c.method === LIST_METHOD).length;
    expect(lists()).toBe(2);
    state.now = 120_000;
    await sources.merge(base, "host_a");
    expect(lists()).toBe(4);
    expect(state.discovers).toBe(1);
    state.now = 11 * 60_000;
    await sources.merge(base, "host_a");
    expect(state.discovers).toBe(2);
  });
});
