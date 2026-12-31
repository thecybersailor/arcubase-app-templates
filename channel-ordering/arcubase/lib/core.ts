import {
  v,
  type ObjectType,
  type PropertyValidators,
} from "arcubase/values";
import { mutation, type MutationCtx } from "../_generated/server.js";
import { audit } from "./audit.js";
import { identify, requirePermission, type Actor } from "./authz.js";
import { check, Refusal } from "./errors.js";
import { submit } from "./idempotency.js";

type Input = Record<string, unknown> & { requestId: string };
type Handler<Args, Result> = (
  ctx: MutationCtx,
  args: Args,
  actor: Actor,
) => Promise<Result>;

export type Response<T> =
  | { ok: true; data: T; requestId: string }
  | { ok: false; code: string; message: string; requestId: string };

async function execute<Args extends Record<string, unknown>, Result>(
  ctx: MutationCtx,
  operation: string,
  permission: string | null,
  input: Args & { requestId: string },
  handler: Handler<Args, Result>,
  writing: boolean,
): Promise<Response<Result>> {
  const { requestId, ...args } = input;
  const valid =
    typeof requestId === "string" &&
    requestId.trim().length > 0 &&
    requestId.length <= 128;
  let actor: Actor | null | undefined;
  try {
    check(valid, "请提供有效的请求编号", "INVALID_REQUEST_ID");
    actor = await identify(ctx);
    check(actor !== null, "请先登录", "UNAUTHENTICATED");
    check(actor !== undefined, "当前账号未绑定有效成员", "UNAVAILABLE");
    requirePermission(actor, permission);

    const run = (tx: MutationCtx) => handler(tx, args as unknown as Args, actor!);
    const result = writing
      ? await submit(ctx, actor, operation, input, run)
      : {
          data: await run(ctx),
          replayed: false,
          signature: "",
          complete: undefined,
        };

    const output = (result.data ?? {}) as Record<string, unknown>;
    const rawTarget =
      (args as Record<string, unknown>).orderId ??
      (args as Record<string, unknown>).purchaseId ??
      (args as Record<string, unknown>).eventId ??
      (args as Record<string, unknown>).countId ??
      (args as Record<string, unknown>).partyId ??
      (args as Record<string, unknown>).productId ??
      output.id ??
      output.orderId ??
      output.purchaseId ??
      output.saleId ??
      output.eventId ??
      output.countId;

    await audit(
      ctx,
      actor.memberId,
      operation,
      requestId,
      "success",
      writing ? (result.replayed ? "replayed" : "succeeded") : "read",
      typeof rawTarget === "string" ? rawTarget : undefined,
      result.signature ? { digest: result.signature } : {},
    );
    await result.complete?.();
    return { ok: true as const, data: result.data, requestId };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    await audit(
      ctx,
      actor?.memberId,
      operation,
      valid ? requestId : "invalid",
      "failed",
      error.code,
    );
    return {
      ok: false as const,
      code: error.code,
      message: error.message,
      requestId,
    };
  }
}

export function readEndpoint<Fields extends PropertyValidators, Result>(
  operation: string,
  permission: string | null,
  fields: Fields,
  handler: Handler<ObjectType<Fields>, Result>,
) {
  return mutation({
    args: { ...fields, requestId: v.string() },
    returns: v.any(),
    handler: (ctx, input) =>
      execute(ctx, operation, permission, input as ObjectType<Fields> & { requestId: string }, handler, false),
  });
}

export function writeEndpoint<Fields extends PropertyValidators, Result>(
  operation: string,
  permission: string | null,
  fields: Fields,
  handler: Handler<ObjectType<Fields>, Result>,
) {
  return mutation({
    args: { ...fields, requestId: v.string() },
    returns: v.any(),
    handler: (ctx, input) =>
      execute(ctx, operation, permission, input as ObjectType<Fields> & { requestId: string }, handler, true),
  });
}
