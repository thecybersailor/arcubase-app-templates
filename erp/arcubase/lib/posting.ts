import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { negative } from "./audit.js";
import { check } from "./core.js";
import { add, cmp, decimal, max, sub, sum } from "./decimal.js";
import { fulfill } from "./fulfillment.js";
import {
  checkDetail,
  checkSerial,
  ensureNumber,
  findNumber,
  nextVersion,
  normalizeCode,
  quant,
  unavailable,
  type Product,
} from "./inventory.js";
import {
  createPicking,
  type loadPicking,
  type Requirement,
} from "./picking.js";
import { reconcile, release } from "./reservation.js";

type Entry = { trackingCode?: string; qty: string };
type Balance = {
  skuId: Id<"skus">;
  trackingCode?: string;
  balanceVersion: number;
};
type Input = {
  requestId: string;
  lines: { moveId: Id<"moves">; details: Entry[] }[];
  balances: Balance[];
  remainder?: "create" | "cancel";
};
type Context = Awaited<ReturnType<typeof loadPicking>>;
type KeyTotal = { item: Product; code?: string; qty: string };

function key(skuId: Id<"skus">, code?: string) {
  return JSON.stringify([skuId, code]);
}

async function prepare(
  ctx: MutationCtx,
  picking: Doc<"pickings">,
  data: Context,
  args: Input,
) {
  const inputs = new Map(args.lines.map((line) => [line.moveId, line.details]));
  check(
    inputs.size === args.lines.length && inputs.size === data.lines.length,
    "请完整提交每一行，不要重复提交",
  );
  const totals = new Map<string, KeyTotal>();
  const remaining: Requirement[] = [];
  const lines = [];
  let any = false;
  for (const { move, item } of data.lines) {
    const input = inputs.get(move._id);
    check(input, "作业行不属于本单或缺少实绩行");
    const existing = await ctx.db
      .query("moveDetails")
      .withIndex("by_move", (q) => q.eq("moveId", move._id))
      .collect();
    for (const row of existing) {
      checkDetail(move, row);
      check(
        row.phase === "预占" &&
          data.from.kind === "internal" &&
          item.kind === "stock",
        unavailable,
      );
    }
    const entries: Entry[] = [];
    for (const entry of input) {
      const qty = decimal(entry.qty);
      check(cmp(qty, "0") >= 0, item.name + " 实际数量不能为负数");
      if (!cmp(qty, "0")) continue;
      const code = normalizeCode(item, entry.trackingCode);
      const id = key(item.skuId, code);
      const previous = totals.get(id);
      if (item.tracking === "serial") {
        check(!cmp(qty, "1"), item.name + " 每个序列号只能登记一件");
        check(!previous, item.name + " 序列号重复");
      }
      if (item.kind === "stock")
        totals.set(id, { item, code, qty: add(previous?.qty ?? "0", qty) });
      entries.push({ trackingCode: code, qty });
      any = true;
    }
    const actual = sum(entries.map((d) => d.qty));
    if (picking.kind === "内部调拨")
      check(cmp(actual, move.demand) <= 0, "调拨实绩不能超过计划量");
    if (picking.relation === "退货")
      check(!cmp(actual, move.demand), "退货量与锁定数量不符");
    const rest = max("0", sub(move.demand, actual));
    if (cmp(rest, "0") > 0) {
      remaining.push({
        item,
        position: move.position,
        orderLineId: move.orderLineId,
        splitFromId: move._id,
        demand: rest,
      });
    }
    lines.push({ move, entries, actual });
  }
  check(any, "请至少填写一条正数实绩，缺货时请补货后重新检查");
  const balances = new Map<string, number>();
  for (const b of args.balances) {
    const id = key(b.skuId, b.trackingCode?.trim() || undefined);
    check(
      !balances.has(id) &&
        Number.isSafeInteger(b.balanceVersion) &&
        b.balanceVersion >= 0,
      "库存底数重复或版本无效",
    );
    balances.set(id, b.balanceVersion);
  }
  const internal = data.from.kind === "internal";
  const requireBase = internal && picking.relation !== "退货";
  check(
    balances.size === (requireBase ? totals.size : 0),
    "请核对本次实绩涉及的库存底数",
    "CONFLICT",
  );
  for (const [id, { item, code, qty }] of totals) {
    const trackingId = await findNumber(ctx, item.skuId, code);
    if (internal) {
      const row =
        code && !trackingId
          ? null
          : await quant(ctx, item.skuId, picking.fromId, trackingId);
      if (requireBase) {
        check(
          balances.get(id) === (row?.balanceVersion ?? 0),
          "库存底数已变化，请重新核对",
          "CONFLICT",
        );
      }
      check(
        picking.kind === "发货" || cmp(row?.onHand ?? "0", qty) >= 0,
        "来源仓现货不足，请补货后重新检查",
      );
    }
    if (item.tracking === "serial")
      await checkSerial(
        ctx,
        item.skuId,
        trackingId,
        internal ? picking.fromId : undefined,
      );
  }
  if (remaining.length) {
    check(
      args.remainder,
      "请选择如何处理剩余需求：" +
        remaining
          .map(
            (r) =>
              r.item.name +
              "（第" +
              (r.position + 1) +
              "行）" +
              r.demand +
              r.item.unit,
          )
          .join("、"),
    );
  } else check(!args.remainder, "本次没有剩余需求，请重新核对");
  return { lines, remaining, totals };
}

async function change(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  locationId: Id<"locations">,
  trackingId: Id<"trackingNumbers"> | undefined,
  delta: string,
): Promise<Doc<"quants">> {
  const row = await quant(ctx, skuId, locationId, trackingId);
  const onHand = add(row?.onHand ?? "0", delta);
  const balanceVersion = nextVersion(row?.balanceVersion ?? 0);
  if (row) {
    await ctx.db.patch("quants", row._id, { onHand, balanceVersion });
    return { ...row, onHand, balanceVersion };
  }
  const id = await ctx.db.insert("quants", {
    skuId,
    locationId,
    trackingId,
    onHand,
    reserved: "0",
    balanceVersion,
  });
  const inserted = await ctx.db.get("quants", id);
  if (!inserted) throw Error("结存创建失败");
  return inserted;
}

export async function postPair(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  fromId: Id<"locations">,
  toId: Id<"locations">,
  trackingId: Id<"trackingNumbers"> | undefined,
  qty: string,
) {
  const source = await change(ctx, skuId, fromId, trackingId, sub("0", qty));
  const dest = await change(ctx, skuId, toId, trackingId, qty);
  return { source, dest };
}

export async function complete(
  ctx: MutationCtx,
  memberId: string,
  picking: Doc<"pickings">,
  data: Context,
  args: Input,
) {
  const { lines, remaining, totals } = await prepare(ctx, picking, data, args);
  const { _id: pickingId, no, fromId, toId, orderId, kind } = picking;
  const doneAt = Date.now();
  const version = nextVersion(picking.version);
  const status = "已完成" as const;
  for (const { move } of lines) await release(ctx, move);
  const reduced = [];
  const numbers = new Map<string, Id<"trackingNumbers"> | undefined>();
  for (const [
    id,
    {
      item: { skuId },
      code,
      qty,
    },
  ] of totals) {
    const trackingId = await ensureNumber(ctx, skuId, code);
    numbers.set(id, trackingId);
    const { source } = await postPair(
      ctx,
      skuId,
      fromId,
      toId,
      trackingId,
      qty,
    );
    if (data.from.kind === "internal") reduced.push(source);
    if (kind === "发货" && cmp(source.onHand, "0") < 0) {
      await negative(
        ctx,
        memberId,
        args.requestId,
        pickingId,
        skuId,
        add(source.onHand, qty),
        source.onHand,
        qty,
      );
    }
  }
  for (const { move, entries } of lines) {
    for (const { trackingCode, qty } of entries) {
      await ctx.db.insert("moveDetails", {
        moveId: move._id,
        skuId: move.skuId,
        fromId,
        toId,
        trackingId: numbers.get(key(move.skuId, trackingCode)),
        phase: "完成",
        qty,
        doneAt,
      });
    }
    await ctx.db.patch("moves", move._id, {
      state: entries.length ? "完成" : "取消",
    });
  }
  await ctx.db.patch("pickings", pickingId, { status, version, doneAt });
  await reconcile(ctx, reduced);
  const backorder =
    args.remainder === "create"
      ? await createPicking(
          ctx,
          {
            fromId,
            toId,
            orderId,
            kind,
            parentId: pickingId,
            relation: "欠单",
          },
          remaining,
        )
      : null;
  if (data.order)
    await fulfill(
      ctx,
      data.order,
      lines.map((l) => l.move),
    );
  if (picking.relation === "退货" && data.parent) {
    await ctx.db.patch("pickings", data.parent._id, {
      version: nextVersion(data.parent.version),
    });
  }
  return {
    pickingId,
    no,
    status,
    version,
    lines: lines.map(({ move, actual }) => ({ moveId: move._id, actual })),
    ...(backorder
      ? { backorderId: backorder._id, backorderNo: backorder.no }
      : {}),
  };
}
