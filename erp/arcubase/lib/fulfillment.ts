import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { check } from "./core.js";
import { add, cmp, sub, sum } from "./decimal.js";
import { checkDetail, details, nextVersion, unavailable } from "./inventory.js";

export async function original(
  ctx: MutationCtx,
  picking: Doc<"pickings">,
  detailId: Id<"moveDetails">,
) {
  check(
    picking.status === "已完成" &&
      (picking.kind === "收货" || picking.kind === "发货"),
    "只能对已完成的收货或发货明细退货",
  );
  const detail = await ctx.db.get("moveDetails", detailId);
  check(detail?.phase === "完成", unavailable, "UNAVAILABLE");
  const move = await ctx.db.get("moves", detail.moveId);
  check(
    move &&
      move.pickingId === picking._id &&
      move.state === "完成" &&
      move.orderLineId &&
      move.fromId === picking.fromId &&
      move.toId === picking.toId,
    unavailable,
    "UNAVAILABLE",
  );
  checkDetail(move, detail);
  return { move, detail };
}

export async function returnable(
  ctx: MutationCtx,
  detail: Doc<"moveDetails">,
  exclude?: Id<"moves">,
) {
  const returns = await ctx.db
    .query("moves")
    .withIndex("by_origin", (q) => q.eq("originDetailId", detail._id))
    .collect();
  let left = detail.qty;
  for (const move of returns) {
    if (move._id === exclude || move.state === "取消") continue;
    check(
      move.originMoveId === detail.moveId &&
        move.skuId === detail.skuId &&
        move.fromId === detail.toId &&
        move.toId === detail.fromId,
      unavailable,
    );
    let used = move.demand;
    if (move.state === "完成") {
      const actual = await details(ctx, move._id, "完成");
      for (const row of actual) {
        checkDetail(move, row);
        check(row.trackingId === detail.trackingId, unavailable);
      }
      used = sum(actual.map((d) => d.qty));
    }
    left = sub(left, used);
  }
  check(cmp(left, "0") >= 0, "原明细可退量异常");
  return left;
}

export async function fulfill(
  ctx: MutationCtx,
  order: Doc<"orders">,
  lines: Doc<"moves">[],
) {
  const ids = new Set(lines.map((m) => m.orderLineId));
  for (const orderLineId of ids) {
    if (!orderLineId) throw Error("作业缺少订单行");
    const related = await ctx.db
      .query("moves")
      .withIndex("by_line", (q) => q.eq("orderLineId", orderLineId))
      .collect();
    let net = "0";
    for (const move of related) {
      if (move.state !== "完成") continue;
      const picking =
        move.pickingId && (await ctx.db.get("pickings", move.pickingId));
      if (
        !picking ||
        picking.orderId !== order._id ||
        picking.status !== "已完成"
      ) {
        throw Error("作业与订单不一致");
      }
      const qty = sum((await details(ctx, move._id, "完成")).map((d) => d.qty));
      if (picking.relation !== "退货") net = add(net, qty);
      else if (picking.kind === "客户退货" || picking.offset)
        net = sub(net, qty);
    }
    await ctx.db.patch("orderLines", orderLineId, { net });
  }
  await ctx.db.patch("orders", order._id, {
    version: nextVersion(order.version),
  });
}
