// Fresh limits right after a turn: on `thread.idle` the thread's host is
// polled once, AFTER_TURN_DELAY_MS later, so the provider has booked the
// turn. Turns ending on one host within the delay share that poll; the
// poller itself skips a host that backs off or was just polled.

/** How long after a turn ends its host is polled. */
export const AFTER_TURN_DELAY_MS = 15_000;
/** How many environments' hosts are remembered. */
const ENV_CACHE = 500;

interface TurnPollDeps {
  /** `threads.get`: the thread's `environmentId`. */
  thread(threadId: string): Promise<unknown>;
  /** `environments.get`: the environment's `hostId`. */
  environment(environmentId: string): Promise<unknown>;
  pollHost(hostId: string): Promise<unknown>;
  log: { warn(message: string): void };
}

export class TurnPoll {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly hostOfEnv = new Map<string, string>();

  constructor(private readonly deps: TurnPollDeps) {}

  /** Plans the poll of the thread's host. Never throws. */
  async onIdle(threadId: string): Promise<void> {
    const hostId = await this.hostOf(threadId);
    if (hostId === null || this.timers.has(hostId)) return;
    this.timers.set(
      hostId,
      setTimeout(() => {
        this.timers.delete(hostId);
        this.deps.pollHost(hostId).catch(() => {});
      }, AFTER_TURN_DELAY_MS),
    );
  }

  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private async hostOf(threadId: string): Promise<string | null> {
    try {
      const environmentId = ((await this.deps.thread(threadId)) as { environmentId?: unknown } | null)?.environmentId;
      if (typeof environmentId !== "string" || environmentId === "") return null;
      const cached = this.hostOfEnv.get(environmentId);
      if (cached !== undefined) return cached;
      const hostId = ((await this.deps.environment(environmentId)) as { hostId?: unknown } | null)?.hostId;
      if (typeof hostId !== "string" || hostId === "") return null;
      if (this.hostOfEnv.size >= ENV_CACHE) this.hostOfEnv.delete(this.hostOfEnv.keys().next().value!);
      this.hostOfEnv.set(environmentId, hostId);
      return hostId;
    } catch (cause) {
      this.deps.log.warn(`limits poll after turn skipped: ${cause instanceof Error ? cause.name : "error"}`);
      return null;
    }
  }
}
