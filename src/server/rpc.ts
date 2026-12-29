// The server functions behind RPC `usage-forecast.v1.*` and the CLI. Both call
// the same service, so a change made from the CLI invalidates open pages too.

import { isInheritOverride, normalizeOverride, type CardStyleInput, type CodexResetResult, type CompactResult, type HiddenProviders, type HideProviderInput, type LimitsSnapshot, type ThreadOverride, type ThreadState } from "../shared/contract";
import { parseHiddenProviders } from "../shared/hidden-providers";
import type { AutoCompactor } from "./auto-compact";
import { CODEX_PROVIDER_ID, codexHosts, type CodexResets } from "./codex-resets";
import { readHosts, toSnapshot, type Poller } from "./poller";
import { readPool, type PoolPoller } from "./pool";
import type { Storage } from "./storage";
import { readThreadState, type ThreadReaderDeps } from "./threads";

interface ServiceDeps extends ThreadReaderDeps {
  storage: Storage;
  poller: Poller;
  /** bb's Account Pooler; without it the snapshot has no pool. */
  pool?: Pick<PoolPoller, "poll">;
  compactor: AutoCompactor;
  invalidateThread: (threadId: string) => void;
  /** Codex reset credits; without it the snapshot carries none and `codexReset` answers `unsupported`. */
  resets?: CodexResets;
  /** Re-reads the open pages' limits after a reset. */
  invalidateLimits?: () => void;
}

export interface Service {
  snapshot(): Promise<LimitsSnapshot>;
  thread(threadId: string): Promise<ThreadState>;
  refresh(): Promise<LimitsSnapshot>;
  compact(threadId: string): Promise<CompactResult>;
  setThreadOverride(threadId: string, override: ThreadOverride): Promise<{ override: ThreadOverride }>;
  /** Redeems one Codex reset credit on the host, then polls the limits. */
  codexReset(hostId: string): Promise<CodexResetResult>;
}

export function createService(deps: ServiceDeps): Service {
  const now = deps.now ?? Date.now;
  const snapshot = async () => {
    const [hosts, log, pool, cardStyle] = await Promise.all([readHosts(deps.storage), deps.storage.log(), poolOf(), deps.storage.cardStyle()]);
    const out = { ...withResetCredits(toSnapshot(hosts, log, now()), deps.resets), cardStyle };
    return pool === null ? out : { ...out, pool };
  };
  /** The pool part, or null while it is off; a failed read leaves the hosts' snapshot intact. */
  const poolOf = async () => {
    if (!deps.pool) return null;
    try {
      return await readPool(deps.storage, (await deps.settings()).accountPool ?? "off", now());
    } catch {
      return null;
    }
  };
  return {
    snapshot,
    async thread(threadId) {
      const generation = deps.compactor.turnGeneration(threadId);
      const state = await readThreadState(deps, threadId);
      if (generation !== deps.compactor.turnGeneration(threadId)) {
        // A turn started during the read: the estimate is from the turn before it. An `undefined` value would fail the RPC.
        const { cacheExpiresAt: _, ...rest } = state;
        return rest;
      }
      const plannedAt = deps.compactor.plannedAt(threadId);
      if (state.active || !state.autoCompact.enabled || plannedAt === null || plannedAt <= now()) return state;
      return { ...state, autoCompact: { ...state.autoCompact, plannedAt } };
    },
    async refresh() {
      await Promise.all([deps.poller.poll(), deps.pool?.poll(true)]);
      // The user asked for fresh numbers: re-read the credits too, without
      // holding the answer for a cold `codex app-server`; a change invalidates.
      if (deps.resets) void readHosts(deps.storage).then((hosts) => deps.resets!.refresh(codexHosts(hosts), { force: true })).catch(() => {});
      return snapshot();
    },
    compact: (threadId) => deps.compactor.manual(threadId),
    async setThreadOverride(threadId, input) {
      const override = normalizeOverride(input);
      if (isInheritOverride(override)) {
        await deps.threads.updatePluginMetadata({ threadId, remove: ["override"] });
      } else {
        await deps.threads.updatePluginMetadata({ threadId, set: { override } });
      }
      deps.invalidateThread(threadId);
      return { override };
    },
    async codexReset(hostId) {
      if (!deps.resets) return { status: "unsupported" };
      const result = await deps.resets.consume(hostId);
      if (result.status === "ok") {
        // The windows changed on the provider's side; show them now. The
        // credit is spent either way, so a failed poll must not hide that.
        await deps.poller.poll({ fresh: true }).catch(() => {});
        deps.invalidateLimits?.();
      }
      return result;
    },
  };
}

/** Puts each host's Codex reset credits on its `codex` provider. */
export function withResetCredits(snapshot: LimitsSnapshot, resets: CodexResets | undefined): LimitsSnapshot {
  if (!resets) return snapshot;
  return {
    ...snapshot,
    hosts: snapshot.hosts.map((h) => {
      const credits = resets.summary(h.hostId);
      if (credits === null) return h;
      return {
        ...h,
        providers: h.providers.map((p) => (p.providerId === CODEX_PROVIDER_ID ? { ...p, resetCredits: credits } : p)),
      };
    }),
  };
}

/** Reads the plugin's settings and writes the `hiddenProviders` setting, through the settings handle. */
interface HiddenWriter {
  read: () => Promise<Record<string, unknown>>;
  write: (values: { hiddenProviders: string }) => Promise<Record<string, unknown>>;
}

/**
 * RPC `hideProvider`: appends the id to the `hiddenProviders` setting unless
 * it is there already, and answers with the parsed list after the write. The
 * settings' onChange invalidates the open pages.
 */
export async function hideProvider(settings: HiddenWriter, input: HideProviderInput): Promise<HiddenProviders> {
  const [id] = parseHiddenProviders(input.providerId);
  const current = parseHiddenProviders((await settings.read()).hiddenProviders);
  if (id === undefined || current.includes(id)) return { hiddenProviders: current };
  const next = await settings.write({ hiddenProviders: [...current, id].join(", ") });
  return { hiddenProviders: parseHiddenProviders(next.hiddenProviders) };
}

/** RPC `setCardStyle`: stores the limits card's style and answers with the stored one; the open pages re-read the snapshot. */
export async function setCardStyle(storage: Storage, invalidateLimits: () => void, input: CardStyleInput): Promise<CardStyleInput> {
  await storage.setCardStyle(input.cardStyle);
  invalidateLimits();
  return { cardStyle: await storage.cardStyle() };
}
