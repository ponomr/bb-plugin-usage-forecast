// Limits that other plugins publish over the `provider-usage.v1` RPC (for
// example `kimi-usage` and `gemini-quota`) and that bb's `usageLimits` does
// not report. Each host poll asks bb for its limits and then adds these
// sources' providers for that host to the same answer (`merge`), so they get
// the host's storage, forecast, pace, pushes and widgets without a code path
// of their own.
//
// Publishers are found with `plugins.experimental_discoverRpc`. bb's own
// provider plugins mirror `usageLimits` and the Account Pooler has its own
// setting (`pool.ts`), so those are skipped; a provider the host's answer
// already has is never replaced. A resource scoped to a host goes to that
// host, a shared one to the primary host. The usage is copied through
// `poolUsage`, which drops `accountEmail` and `accountKey`; the source's
// resource ids and labels are never stored or logged.
//
// Sources are always asked with `refresh: false`: they keep their own
// readings fresh (`gemini-quota` reads every minute), and a forced refresh can
// be costly for them (it runs a terminal command there).

import { z } from "zod";
import { cleanMessage } from "./messages";
import { poolUsage } from "./pool";

export const LIST_METHOD = "provider-usage.v1.listResources";
const GET_METHOD = "provider-usage.v1.getResource";

/** bb's built-in publishers: their providers are in `usageLimits`, the pool has its own setting. */
export const SKIPPED_PUBLISHERS: ReadonlySet<string> = new Set([
  "account-pool",
  "provider-claude-code",
  "provider-codex",
  "provider-acp",
]);

/** A plugin installed or removed is picked up within this time. */
const DISCOVER_TTL_MS = 10 * 60_000;
/** One poll round lists each source once, however many hosts it polls. */
const LIST_TTL_MS = 20_000;
/** Below the host poll's 30 s timeout, so a slow source cannot fail its host. */
const CALL_TIMEOUT_MS = 10_000;

const discovered = z.array(z.object({ pluginId: z.string().min(1), method: z.string() }));

const resourcesOutput = z.object({
  resources: z.array(
    z.object({
      id: z.string().min(1),
      providerId: z.string().min(1),
      scope: z
        .object({ kind: z.string(), hostId: z.string().optional() })
        .partial()
        .nullish(),
    }),
  ),
});

const resourceOutput = z.object({ usage: z.unknown() });

export type SourceRpc = <T>(pluginId: string, method: string, input: { [key: string]: string | boolean }, output: z.ZodType<T>) => Promise<T>;

export interface ExtraSourcesDeps {
  /** `plugins.experimental_discoverRpc({method})`. */
  discover: (method: string) => Promise<unknown>;
  rpc: SourceRpc;
  primaryHostId: () => Promise<string | null>;
  now?: () => number;
  callTimeoutMs?: number;
  log?: { warn(message: string): void };
}

interface Resource {
  pluginId: string;
  id: string;
  providerId: string;
  /** Null for a shared resource. */
  hostId: string | null;
}

function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export class ExtraSources {
  private publishers: { at: number; ids: string[] } | null = null;
  private listed: { at: number; resources: Promise<Resource[]> } | null = null;
  private warned = new Map<string, string>();
  private readonly now: () => number;

  constructor(private readonly deps: ExtraSourcesDeps) {
    this.now = deps.now ?? Date.now;
  }

  /**
   * The host's `usageLimits` answer with the other plugins' providers for
   * that host added. `hostId` undefined (hosts unknown) takes every resource.
   * Never throws: a failing source adds an error row or nothing.
   */
  async merge(answer: unknown, hostId: string | undefined): Promise<unknown> {
    if (!isRecord(answer)) return answer;
    let resources: Resource[];
    try {
      resources = await this.resources();
    } catch (cause) {
      this.warn("discover", cleanMessage(cause));
      return answer;
    }
    if (resources.length === 0) return answer;
    const primary = hostId === undefined ? undefined : await this.deps.primaryHostId().catch(() => null);
    const mine = resources.filter((r) => hostId === undefined || r.hostId === hostId || (r.hostId === null && primary === hostId));
    // One row per provider: the host's own answer first, then the first resource listed.
    const picked = new Map<string, Resource>();
    for (const r of mine) if (!(r.providerId in answer) && !picked.has(r.providerId)) picked.set(r.providerId, r);
    if (picked.size === 0) return answer;
    const added = await Promise.all(
      [...picked.values()].map(async (r) => [r.providerId, await this.read(r)] as const),
    );
    const out: Record<string, unknown> = { ...answer };
    for (const [providerId, usage] of added) out[providerId] = usage;
    return out;
  }

  private get callTimeout(): number {
    return this.deps.callTimeoutMs ?? CALL_TIMEOUT_MS;
  }

  private async read(r: Resource): Promise<unknown> {
    try {
      const answer = await timeout(this.deps.rpc(r.pluginId, GET_METHOD, { resourceId: r.id, refresh: false }, resourceOutput), this.callTimeout);
      const usage = poolUsage(answer.usage);
      if (usage === null) return { status: "error", message: `${r.pluginId}: unreadable usage` };
      this.warn(r.pluginId, null);
      return usage;
    } catch (cause) {
      const text = cleanMessage(cause);
      this.warn(r.pluginId, text);
      return { status: "error", message: `${r.pluginId}: ${text}` };
    }
  }

  private async resources(): Promise<Resource[]> {
    const now = this.now();
    if (this.listed !== null && now - this.listed.at < LIST_TTL_MS) return this.listed.resources;
    const resources = this.list();
    this.listed = { at: now, resources };
    return resources;
  }

  private async list(): Promise<Resource[]> {
    const ids = await this.publisherIds();
    const lists = await Promise.all(
      ids.map(async (pluginId) => {
        try {
          const out = await timeout(this.deps.rpc(pluginId, LIST_METHOD, {}, resourcesOutput), this.callTimeout);
          return out.resources.map((r) => ({
            pluginId,
            id: r.id,
            providerId: r.providerId,
            hostId: r.scope?.kind === "host" && typeof r.scope.hostId === "string" ? r.scope.hostId : null,
          }));
        } catch (cause) {
          this.warn(pluginId, cleanMessage(cause));
          return [];
        }
      }),
    );
    return lists.flat();
  }

  private async publisherIds(): Promise<string[]> {
    const now = this.now();
    if (this.publishers !== null && now - this.publishers.at < DISCOVER_TTL_MS) return this.publishers.ids;
    const methods = discovered.parse(await this.deps.discover(LIST_METHOD));
    const ids = [...new Set(methods.filter((m) => m.method === LIST_METHOD).map((m) => m.pluginId))].filter(
      (id) => !SKIPPED_PUBLISHERS.has(id),
    );
    this.publishers = { at: now, ids };
    return ids;
  }

  /** Logs a source's error once until it changes; null clears it. */
  private warn(source: string, text: string | null): void {
    if (text === null) {
      this.warned.delete(source);
      return;
    }
    if (this.warned.get(source) === text) return;
    this.warned.set(source, text);
    this.deps.log?.warn(`usage source ${source}: ${text}`);
  }
}
