import { components } from "../_generated/api.js";
import type { MutationCtx } from "../_generated/server.js";

export function audit(
  ctx: MutationCtx,
  memberId: string | undefined,
  operation: string,
  requestId: string,
  result: "success" | "failed",
  outcome: string,
  target?: string,
  details: Record<string, string> = {},
) {
  const domain = operation.split(".")[0].toLowerCase();
  return ctx.runMutation(components.auditlog.api.record, {
    source: "channel-ordering",
    result,
    actor: memberId ? { type: "user", id: memberId } : { type: "system" },
    action: operation.toLowerCase(),
    summary: outcome,
    requestId,
    targets: [
      target ? { type: domain, id: target } : { type: "view", id: domain },
    ],
    details: { outcome, ...details },
  });
}
