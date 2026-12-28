import {
  v,
  type ObjectType,
  type PropertyValidators,
  type Validator,
} from "arcubase/values";
import { response, type results } from "./results.js";
import { mutation, type MutationCtx } from "../_generated/server.js";
import { identify, type Actor } from "./authz.js";
import { audit } from "./audit.js";
import { check, Refusal, unavailable } from "./errors.js";
import { submit } from "./idempotency.js";
export { check, version } from "./errors.js";

export async function nextNo(ctx: MutationCtx, series: string, prefix: string) {
  const row = await ctx.db
    .query("sequences")
    .withIndex("by_series", (query) => query.eq("series", series))
    .unique();
  const last = (row?.last ?? 0) + 1;
  check(Number.isSafeInteger(last), "编号超出范围");
  if (row) await ctx.db.patch("sequences", row._id, { last });
  else await ctx.db.insert("sequences", { series, last });
  return prefix + String(last).padStart(4, "0");
}

type Input = {
  requestId: string;
  orderId?: string;
  pickingId?: string;
  templateId?: string;
};
type Handler<Args, Result> = (
  ctx: MutationCtx,
  args: Args & Input,
  actor: Actor,
) => Promise<Result>;

export async function execute<Args extends Input, Result>(
  ctx: MutationCtx,
  operation: string,
  permission: string | null,
  args: Args,
  handler: Handler<Args, Result>,
  writing: boolean,
  operator?: Actor | null,
) {
  const actor = operator === undefined ? await identify(ctx) : operator;
  const { requestId } = args;
  const valid = /^[!-~]{1,128}$/.test(requestId);
  try {
    check(
      actor,
      actor === null && operator === undefined ? "请先登录" : unavailable,
      actor === null && operator === undefined
        ? "UNAUTHENTICATED"
        : "UNAVAILABLE",
    );
    check(!permission || actor.permissions.includes(permission));
    check(valid, "请求号必须为 1–128 个可见 ASCII 字符");
    const run = (tx: MutationCtx) => handler(tx, args, actor);
    const result = writing
      ? await submit(ctx, actor, operation, args, run)
      : {
          data: await run(ctx),
          replayed: false,
          signature: "",
          complete: undefined,
        };
    const output = result.data as Input;
    const target =
      args.orderId ??
      args.pickingId ??
      args.templateId ??
      output?.orderId ??
      output?.pickingId ??
      output?.templateId;
    await audit(
      ctx,
      operator ? undefined : actor.memberId,
      operation,
      requestId,
      "success",
      writing ? (result.replayed ? "replayed" : "succeeded") : "read",
      target,
      result.signature ? { digest: result.signature } : {},
    );
    await result.complete?.();
    return { ok: true as const, data: result.data, requestId };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    await audit(
      ctx,
      operator ? undefined : actor?.memberId,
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

function endpoint(writing: boolean) {
  return function register<Fields extends PropertyValidators, Result>(
    operation: keyof typeof results,
    permission: string | null,
    fields: Fields,
    handler: Handler<ObjectType<Fields>, Result>,
  ) {
    const invoke = (ctx: MutationCtx, input: ObjectType<Fields> & Input) =>
      execute(ctx, operation, permission, input, handler, writing);
    const returns = response(operation) as unknown as Validator<
      Awaited<ReturnType<typeof invoke>>
    >;
    return mutation({
      args: { ...fields, requestId: v.string() },
      returns,
      handler: (ctx, input) => invoke(ctx, input as ObjectType<Fields> & Input),
    });
  };
}
export const read = endpoint(false);
export const write = endpoint(true);
