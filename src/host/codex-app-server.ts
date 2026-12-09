// One JSON-RPC request to a short-lived `codex app-server` on this host:
// spawn it, `initialize`, `initialized`, the request, then stop it. The
// protocol is newline-delimited JSON over stdio (Codex's app-server, the same
// one bb's Codex provider talks to). Runs in the plugin's host entry.

import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from "node:child_process";
import { createInterface } from "node:readline";

/** JSON-RPC "method not found": a Codex too old for the request. */
export const METHOD_NOT_FOUND = -32601;
/** How long one request may take, start-up included. */
export const APP_SERVER_TIMEOUT_MS = 25_000;

export type AppServerResult =
  | { kind: "result"; result: unknown }
  | { kind: "rpc-error"; code: number | null; message: string }
  | { kind: "not-installed" }
  | { kind: "failed"; message: string };

export type SpawnFn = (command: string, args: readonly string[], options: SpawnOptionsWithoutStdio) => ChildProcessWithoutNullStreams;

export interface AppServerOptions {
  spawn?: SpawnFn;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** The command to run; `codex` from PATH by default. */
  command?: string;
  clientVersion?: string;
}

const INIT_ID = 1;
const REQUEST_ID = 2;

function rpcError(value: unknown): { code: number | null; message: string } {
  const error = (value ?? {}) as { code?: unknown; message?: unknown };
  return {
    code: typeof error.code === "number" ? error.code : null,
    message: typeof error.message === "string" ? error.message : "Unknown error.",
  };
}

export function appServerRequest(method: string, params: unknown, options: AppServerOptions = {}): Promise<AppServerResult> {
  const spawn = options.spawn ?? (nodeSpawn as SpawnFn);
  const timeoutMs = options.timeoutMs ?? APP_SERVER_TIMEOUT_MS;
  return new Promise<AppServerResult>((resolve) => {
    let child: ChildProcessWithoutNullStreams;
    let done = false;
    let stderrTail = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: AppServerResult) => {
      if (done) return;
      done = true;
      if (timer !== undefined) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      try {
        child?.stdin.end();
        child?.kill();
      } catch {
        // The process is gone already.
      }
      resolve(result);
    };
    const onAbort = () => finish({ kind: "failed", message: "Cancelled." });

    try {
      child = spawn(options.command ?? "codex", ["app-server"], {
        stdio: ["pipe", "pipe", "pipe"],
        env: process.env,
        // `codex` is a .cmd shim on Windows.
        shell: process.platform === "win32",
        windowsHide: true,
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      resolve(code === "ENOENT" ? { kind: "not-installed" } : { kind: "failed", message: String((error as Error).message ?? error) });
      return;
    }
    if (options.signal?.aborted) return onAbort();
    options.signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => finish({ kind: "failed", message: `codex app-server did not answer in ${Math.round(timeoutMs / 1000)} s.` }), timeoutMs);

    child.on("error", (error: NodeJS.ErrnoException) =>
      finish(error.code === "ENOENT" ? { kind: "not-installed" } : { kind: "failed", message: error.message }),
    );
    child.on("close", (code) => {
      const tail = stderrTail.trim().split("\n").pop() ?? "";
      // A shell that cannot find the command exits with 127 (POSIX) or 1 with "not recognized" (Windows).
      if (code === 127 || /not recognized|command not found/i.test(tail)) return finish({ kind: "not-installed" });
      finish({ kind: "failed", message: `codex app-server exited (${code ?? "signal"})${tail ? `: ${tail}` : "."}` });
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000);
    });
    child.stdin.on("error", () => {
      // EPIPE when the process exits first; `close` reports it.
    });

    const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      let message: { id?: unknown; result?: unknown; error?: unknown };
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.id === INIT_ID) {
        if (message.error !== undefined) return finish({ kind: "rpc-error", ...rpcError(message.error) });
        send({ method: "initialized" });
        send({ id: REQUEST_ID, method, params });
      } else if (message.id === REQUEST_ID) {
        if (message.error !== undefined) return finish({ kind: "rpc-error", ...rpcError(message.error) });
        finish({ kind: "result", result: message.result });
      }
      // Notifications and server requests are ignored.
    });

    send({
      id: INIT_ID,
      method: "initialize",
      params: { clientInfo: { name: "bb-usage-forecast", title: "Ultimate Usage Widgets", version: options.clientVersion ?? "0" } },
    });
  });
}
