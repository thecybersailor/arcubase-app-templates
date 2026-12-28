import { v } from "arcubase/values";
import { check, write } from "./lib/core.js";
import { cmp } from "./lib/decimal.js";
import { original, returnable } from "./lib/fulfillment.js";
import { demand, nextVersion, tracking, unavailable } from "./lib/inventory.js";
import {
  createPicking,
  current,
  loadPicking,
  reference,
} from "./lib/picking.js";
import { complete } from "./lib/posting.js";

const target = { pickingId: v.id("pickings"), expectedVersion: v.float64() };

export const create = write(
  "returns.create",
  "operations.execute",
  {
    ...target,
    detailId: v.id("moveDetails"),
    qty: v.string(),
    offset: v.optional(v.boolean()),
  },
  async (ctx, args) => {
    const parent = await current(ctx, args.pickingId, args.expectedVersion);
    const { move, detail } = await original(ctx, parent, args.detailId);
    const data = await loadPicking(ctx, parent);
    const line = data.lines.find((l) => l.move._id === move._id);
    check(line, unavailable);
    const purchase = parent.kind === "收货";
    check(
      purchase === (args.offset !== undefined),
      purchase ? "请选择是否冲减净收货量" : "客户退货自动冲减净发货量",
    );
    const qty = demand(line.item, args.qty);
    check(
      cmp(qty, await returnable(ctx, detail)) <= 0,
      "超过原明细可退量，请重新核对",
    );
    await tracking(ctx, move.skuId, detail.trackingId);
    check((line.item.tracking === "none") === !detail.trackingId, unavailable);
    const picking = await createPicking(
      ctx,
      {
        kind: purchase ? "采购退货" : "客户退货",
        relation: "退货",
        parentId: parent._id,
        orderId: parent.orderId,
        fromId: parent.toId,
        toId: parent.fromId,
        ...(purchase ? { offset: args.offset } : {}),
      },
      [
        {
          position: 0,
          item: line.item,
          demand: qty,
          orderLineId: move.orderLineId,
          originMoveId: move._id,
          originDetailId: detail._id,
        },
      ],
    );
    await ctx.db.patch("pickings", parent._id, {
      version: nextVersion(parent.version),
    });
    return reference(picking);
  },
);

export const validate = write(
  "returns.validate",
  "operations.execute",
  target,
  async (ctx, args, actor) => {
    const picking = await current(ctx, args.pickingId, args.expectedVersion);
    check(
      picking.relation === "退货" && picking.status !== "已完成",
      "请选择待验证的退货单",
    );
    const data = await loadPicking(ctx, picking);
    const { move } = data.lines[0];
    check(data.parent && move.originDetailId, unavailable);
    const { move: source, detail } = await original(
      ctx,
      data.parent,
      move.originDetailId,
    );
    check(
      source._id === move.originMoveId &&
        source.skuId === move.skuId &&
        source.orderLineId === move.orderLineId &&
        source.fromId === move.toId &&
        source.toId === move.fromId,
      unavailable,
    );
    check(
      cmp(move.demand, await returnable(ctx, detail, move._id)) <= 0,
      "原明细可退量不足",
      "CONFLICT",
    );
    const trace = await tracking(ctx, move.skuId, detail.trackingId);
    return complete(ctx, actor.memberId, picking, data, {
      requestId: args.requestId,
      balances: [],
      lines: [
        {
          moveId: move._id,
          details: [{ trackingCode: trace.trackingCode, qty: move.demand }],
        },
      ],
    });
  },
);
