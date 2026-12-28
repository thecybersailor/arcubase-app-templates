import { v } from "arcubase/values";
import { check, read } from "./lib/core.js";
import {
  authorizeTarget,
  findReceipt,
  operations,
  receiptKey,
  verifyResult,
} from "./lib/idempotency.js";

export const lookup = read(
  "requests.lookup",
  null,
  { operation: v.string(), targetId: v.optional(v.string()) },
  async (ctx, { operation, targetId, requestId }, actor) => {
    check(
      Object.hasOwn(operations, operation) &&
        actor.permissions.includes(operations[operation]),
    );
    await authorizeTarget(ctx, actor, operation, targetId);
    const result = await findReceipt(
      ctx,
      receiptKey(actor, operation, requestId, targetId),
    );
    if (!result) return { status: "not_found" as const };
    if (result === "processing") return { status: "processing" as const };
    await verifyResult(ctx, actor, operation, result.data);
    return { status: "succeeded" as const, result: result.data };
  },
);
