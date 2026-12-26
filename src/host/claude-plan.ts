// The Claude plan's multiplier from this host's own `claude auth status`,
// which reads the sign-in Claude Code keeps and asks no server. Its answer
// also holds the e-mail and the organization: nothing but `planTier` is read.
// Runs in the plugin's host entry.

import { execFile } from "node:child_process";
import type { ClaudePlanAnswer } from "../shared/claude-plan";
import { cleanMessage } from "../shared/messages";

const TIMEOUT_MS = 5_000;

/** Runs `claude` with these arguments and gives its output; rejects when it fails. */
export type RunClaude = (args: readonly string[]) => Promise<string>;

export const runClaude =
  (signal?: AbortSignal): RunClaude =>
  (args) =>
    new Promise((resolve, reject) => {
      // `claude` may be a .cmd shim on Windows.
      const options = { timeout: TIMEOUT_MS, signal, shell: process.platform === "win32", windowsHide: true };
      const child = execFile("claude", [...args], options, (error, stdout) => (error ? reject(error) : resolve(stdout)));
      child.stdin?.end();
    });

/** `max_5x` → Max and 5; null for a tier without a multiplier. */
function parseStatus(text: string): ClaudePlanAnswer {
  let tier: unknown;
  try {
    tier = (JSON.parse(text) as { planTier?: unknown } | null)?.planTier;
  } catch {
    return { status: "none" };
  }
  const match = typeof tier === "string" ? /^([a-z]+)_(\d+)x$/.exec(tier) : null;
  return match === null ? { status: "none" } : { status: "ok", plan: match[1]!, multiplier: Number(match[2]) };
}

export async function readClaudePlan(run: RunClaude): Promise<ClaudePlanAnswer> {
  try {
    // A Claude Code without `auth` would take the words for a prompt and spend tokens; `--help` never does.
    if (!(await run(["auth", "--help"])).includes("Usage: claude auth")) return { status: "none" };
    return parseStatus(await run(["auth", "status"]));
  } catch (error) {
    return (error as { code?: unknown }).code === "ENOENT" ? { status: "none" } : { status: "error", message: cleanMessage(error) };
  }
}
