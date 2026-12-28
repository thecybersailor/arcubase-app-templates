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
  const domain = operation.split(".")[0];
  return ctx.runMutation(components.auditlog.api.record, {
    source: "erp",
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

export function negative(
  ctx: MutationCtx,
  memberId: string,
  requestId: string,
  pickingId: string,
  skuId: string,
  before: string,
  after: string,
  qty: string,
) {
  return audit(
    ctx,
    memberId,
    "operations.negative",
    requestId,
    "success",
    "negative",
    pickingId,
    { skuId, before, after, qty },
  );
}
