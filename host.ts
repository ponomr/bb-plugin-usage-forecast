// Host entry: runs on every host daemon and answers the server's calls that
// need the host itself. Today that is Codex's rate-limit reset credits, which
// only the host's own `codex app-server` reports and redeems.
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { appServerRequest, METHOD_NOT_FOUND, type AppServerResult } from "./src/host/codex-app-server";
import {
  codexHostContract,
  parseResetConsume,
  parseResetCredits,
  type ResetConsumeAnswer,
  type ResetCreditsAnswer,
} from "./src/shared/codex-resets";
import { cleanMessage } from "./src/shared/messages";

type Failure = Extract<ResetCreditsAnswer, { status: "not_installed" | "unsupported" | "error" }>;

function failure(answer: Exclude<AppServerResult, { kind: "result" }>): Failure {
  switch (answer.kind) {
    case "not-installed":
      return { status: "not_installed" };
    case "rpc-error":
      return answer.code === METHOD_NOT_FOUND ? { status: "unsupported" } : { status: "error", message: cleanMessage(answer.message) };
    case "failed":
      return { status: "error", message: cleanMessage(answer.message) };
  }
}

export default experimental_defineHostEntry({
  contract: codexHostContract,
  handlers: {
    async codexResetCredits(_input, ctx): Promise<ResetCreditsAnswer> {
      const answer = await appServerRequest("account/rateLimits/read", {}, { signal: ctx.signal });
      return answer.kind === "result" ? parseResetCredits(answer.result) : failure(answer);
    },
    async codexResetConsume({ idempotencyKey }, ctx): Promise<ResetConsumeAnswer> {
      const answer = await appServerRequest("account/rateLimitResetCredit/consume", { idempotencyKey }, { signal: ctx.signal });
      return answer.kind === "result" ? parseResetConsume(answer.result) : failure(answer);
    },
  },
});
