import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { components } from "../_generated/api.js";
import type { MutationCtx } from "../_generated/server.js";
import type { Actor } from "./authz.js";
import { check, Refusal } from "./errors.js";
import { decimal } from "./decimal.js";

export const operations: Record<string, string> = {
  "products.create": "product.create",
  "purchase.save": "purchase.write",
  "purchase.confirm": "purchase.write",
  "purchase.approve": "purchase.approve",
  "sales.save": "sales.write",
  "sales.confirm": "sales.write",
  "counts.apply": "counts.apply",
  "operations.transfer": "operations.execute",
  "operations.reserve": "operations.execute",
  "operations.validate": "operations.execute",
  "returns.create": "operations.execute",
  "returns.validate": "operations.execute",
};

export function digest(value: unknown) {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(value))));
}

function canonical(value: unknown, field = ""): unknown {
  if (Array.isArray(value)) return value.map((item) => canonical(item, field));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, entry]) => [key, canonical(entry, key)]),
    );
  if (typeof value === "string") {
    if (["qty", "unitPrice", "actual", "base", "amount"].includes(field))
      return decimal(value);
    if (["name", "specs", "unit", "trackingCode"].includes(field))
      return value.trim();
  }
  return value;
}

export async function authorizeTarget(
  ctx: MutationCtx,
  actor: Actor,
  operation: string,
  target?: string,
) {
  if (
    ["sales.confirm", "purchase.confirm", "purchase.approve"].includes(
      operation,
    )
  ) {
    check(target);
    const orderId = await ctx.db.normalizeId("orders", target);
    check(orderId);
    const order = await ctx.db.get("orders", orderId);
    check(
      order &&
        operation.startsWith(order.kind + ".") &&
        (order.kind !== "sales" ||
          order.owner === null ||
          order.owner === actor.memberId),
    );
  } else if (
    [
      "operations.reserve",
      "operations.validate",
      "returns.create",
      "returns.validate",
    ].includes(operation)
  ) {
    const pickingId = target && (await ctx.db.normalizeId("pickings", target));
    check(pickingId && (await ctx.db.get("pickings", pickingId)));
  } else check(target === undefined);
}

export function receiptKey(
  actor: Actor,
  operation: string,
  requestId: string,
  target?: string,
) {
  return {
    scope: JSON.stringify(["default", actor.memberId]),
    operation: JSON.stringify([operation, target ?? null]),
    key: requestId,
  };
}

type Snapshot<Result> = { digest: string; data: Result };
type Key = ReturnType<typeof receiptKey>;
const receipts = components.idempotency.api;
export async function findReceipt<Result>(ctx: MutationCtx, key: Key) {
  const record = await ctx.runQuery(receipts.get, key);
  if (!record) return null;
  if (record.status !== "succeeded") return "processing";
  return JSON.parse(record.resultSnapshot!) as Snapshot<Result>;
}

export async function verifyResult(
  ctx: MutationCtx,
  actor: Actor,
  operation: string,
  data: unknown,
) {
  if (
    operation === "sales.save" &&
    data &&
    typeof data === "object" &&
    "orderId" in data
  )
    await authorizeTarget(ctx, actor, "sales.confirm", String(data.orderId));
}

class Replay {
  constructor(readonly result: unknown) {}
}

export async function submit<Result>(
  ctx: MutationCtx,
  actor: Actor,
  operation: string,
  input: { requestId: string; orderId?: string; pickingId?: string },
  run: (tx: MutationCtx) => Promise<Result>,
) {
  const target = input.orderId ?? input.pickingId;
  await authorizeTarget(ctx, actor, operation, target);
  const key = receiptKey(actor, operation, input.requestId, target);
  const existing = await findReceipt<Result>(ctx, key);
  const signature = digest(canonical(input));
  const replay = async (snapshot: Snapshot<Result>) => {
    await verifyResult(ctx, actor, operation, snapshot.data);
    check(
      snapshot.digest === signature,
      "请求号已用于其他输入，请重新提交",
      "CONFLICT",
    );
    return {
      data: snapshot.data,
      replayed: true,
      signature,
      complete: undefined,
    };
  };
  check(existing !== "processing", "请求处理中，请稍后核对", "CONFLICT");
  if (existing) return replay(existing);
  async function begin() {
    const started = await ctx.runMutation(receipts.begin, key);
    if (started.status === "replayed") throw new Replay(started.result);
    return started;
  }
  let ticket: ReturnType<typeof begin> | undefined;
  const acquire = () => (ticket ??= begin());
  const writer = (source: object, property: PropertyKey) => {
    const method = Reflect.get(source, property);
    return async (...args: unknown[]) => {
      await acquire();
      return Reflect.apply(method, source, args);
    };
  };
  const db = new Proxy({} as MutationCtx["db"], {
    get(_target, property) {
      const source = ctx.db;
      if (
        ["insert", "insertMany", "patch", "replace", "delete"].includes(
          String(property),
        )
      )
        return writer(source, property);
      const field = Reflect.get(source, property);
      return typeof field === "function" ? field.bind(source) : field;
    },
  });
  const tx = {
    ...ctx,
    db,
    runMutation: writer(ctx, "runMutation") as MutationCtx["runMutation"],
  };
  try {
    const data = await run(tx);
    const { recordId, attemptCount } = await acquire();
    const complete = () =>
      ctx.runMutation(receipts.complete, {
        recordId,
        attemptCount,
        result: { digest: signature, data },
        ttlMs: null,
      });
    return { data, replayed: false, signature, complete };
  } catch (error) {
    if (error instanceof Replay)
      return replay(error.result as Snapshot<Result>);
    if (ticket && error instanceof Refusal)
      throw new Error("库存或单据事务未完成", { cause: error });
    throw error;
  }
}
