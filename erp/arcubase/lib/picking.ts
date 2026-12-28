import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { check, nextNo, version } from "./core.js";
import {
  demand,
  location,
  moves,
  product,
  unavailable,
  type Product,
} from "./inventory.js";
import { allocate } from "./reservation.js";

type Picking = Doc<"pickings">;
type Header = Pick<
  Picking,
  "kind" | "relation" | "orderId" | "parentId" | "offset" | "fromId" | "toId"
>;
export type Requirement = Pick<
  Doc<"moves">,
  | "position"
  | "orderLineId"
  | "splitFromId"
  | "originMoveId"
  | "originDetailId"
  | "demand"
> & { item: Product };

const prefix = {
  收货: "IN",
  发货: "OUT",
  内部调拨: "INT",
  采购退货: "RTV",
  客户退货: "RMA",
} as const;

export function reference(picking: Picking) {
  const { _id: pickingId, no, kind, relation, status, version } = picking;
  return { pickingId, no, kind, relation, status, version };
}

export async function current(
  ctx: MutationCtx,
  id: Id<"pickings">,
  expectedVersion?: number,
) {
  const picking = await ctx.db.get("pickings", id);
  check(picking, unavailable, "UNAVAILABLE");
  if (expectedVersion !== undefined) version(picking, expectedVersion);
  return picking;
}

export async function createPicking(
  ctx: MutationCtx,
  header: Header,
  lines: Requirement[],
): Promise<Picking> {
  const { fromId, toId, kind, relation, orderId, parentId } = header;
  if (
    !lines.length ||
    new Set(lines.map((l) => l.position)).size !== lines.length
  ) {
    throw Error("作业需求行缺失或重复");
  }
  if (relation === "首次" && orderId) {
    const first = await ctx.db
      .query("pickings")
      .withIndex("by_order", (q) =>
        q.eq("orderId", orderId).eq("relation", "首次"),
      )
      .unique();
    if (first) throw Error("订单已派单");
  } else if (relation === "欠单") {
    const child = await ctx.db
      .query("pickings")
      .withIndex("by_parent", (q) =>
        q.eq("parentId", parentId).eq("relation", "欠单"),
      )
      .unique();
    if (child) throw Error("欠单已存在");
  }
  const no = await nextNo(ctx, "picking", prefix[kind]);
  if (
    await ctx.db
      .query("pickings")
      .withIndex("by_no", (q) => q.eq("no", no))
      .unique()
  ) {
    throw Error("作业号重复");
  }
  const pickingId = await ctx.db.insert("pickings", {
    ...header,
    no,
    createdAt: Date.now(),
    version: 1,
    status: "等待",
  });
  for (const { item, ...line } of lines) {
    const needsStock =
      item.kind === "stock" && kind !== "收货" && kind !== "客户退货";
    await ctx.db.insert("moves", {
      ...line,
      pickingId,
      fromId,
      toId,
      skuId: item.skuId,
      state: needsStock ? "等待" : "无需预占",
    });
  }
  const picking = await ctx.db.get("pickings", pickingId);
  if (!picking) throw Error("作业创建失败");
  const { status } = await allocate(ctx, picking, true);
  return { ...picking, status };
}

export async function dispatch(
  ctx: MutationCtx,
  order: Doc<"orders">,
  lines: Doc<"orderLines">[],
): Promise<Doc<"pickings"> | null> {
  const requirements: Requirement[] = [];
  for (const line of lines) {
    check(line.orderId === order._id, unavailable);
    const item = await product(ctx, line.skuId);
    if (item.kind === "service") continue;
    requirements.push({
      item,
      position: line.position,
      orderLineId: line._id,
      demand: demand(item, line.qty),
    });
  }
  if (!requirements.length) return null;
  const purchase = order.kind === "purchase";
  const warehouse = await location(ctx, "internal", order.warehouseId);
  const external = await location(ctx, purchase ? "supplier" : "customer");
  return createPicking(
    ctx,
    {
      kind: purchase ? "收货" : "发货",
      relation: "首次",
      orderId: order._id,
      fromId: purchase ? external._id : warehouse._id,
      toId: purchase ? warehouse._id : external._id,
    },
    requirements,
  );
}

export async function loadPicking(ctx: MutationCtx, picking: Picking) {
  const { fromId, toId, kind, parentId, orderId, relation } = picking;
  const from = await ctx.db.get("locations", fromId);
  const to = await ctx.db.get("locations", toId);
  check(from && to && fromId !== toId, unavailable);
  const transfer = kind === "内部调拨";
  const purchase = kind === "收货" || kind === "采购退货";
  const reverse = kind === "采购退货" || kind === "客户退货";
  check((kind === "采购退货") === (picking.offset !== undefined), unavailable);
  const order = orderId ? await ctx.db.get("orders", orderId) : null;
  const parent = parentId ? await current(ctx, parentId) : null;
  check(
    reverse === (relation === "退货") && (relation === "首次") === !parent,
    unavailable,
  );
  if (parent) {
    check(
      parent.status === "已完成" && parent.orderId === orderId,
      unavailable,
    );
    check(
      reverse
        ? parent.kind === (purchase ? "收货" : "发货") &&
            parent.fromId === toId &&
            parent.toId === fromId
        : parent.kind === kind &&
            parent.fromId === fromId &&
            parent.toId === toId,
      unavailable,
    );
  }
  if (transfer) {
    check(
      !orderId &&
        from.kind === "internal" &&
        to.kind === "internal" &&
        from.warehouseId &&
        to.warehouseId &&
        from.warehouseId !== to.warehouseId,
      unavailable,
    );
  } else {
    check(
      order &&
        order.status === "已确认" &&
        order.kind === (purchase ? "purchase" : "sales"),
      unavailable,
    );
    const [inside, outside] = purchase !== reverse ? [to, from] : [from, to];
    check(
      inside.kind === "internal" &&
        inside.warehouseId === order.warehouseId &&
        outside.kind === (purchase ? "supplier" : "customer") &&
        !outside.warehouseId,
      unavailable,
    );
  }
  const lines = [];
  for (const move of await moves(ctx, picking._id)) {
    check(
      !move.adjustmentId && move.fromId === fromId && move.toId === toId,
      unavailable,
    );
    const item = await product(ctx, move.skuId);
    check(
      item.kind !== "service" && (!transfer || item.kind === "stock"),
      unavailable,
    );
    if (order) {
      const line =
        move.orderLineId && (await ctx.db.get("orderLines", move.orderLineId));
      check(
        line && line.orderId === order._id && line.skuId === move.skuId,
        unavailable,
      );
    } else check(!move.orderLineId, unavailable);
    check((relation === "欠单") === !!move.splitFromId, unavailable);
    if (relation === "欠单") {
      const previous =
        move.splitFromId && (await ctx.db.get("moves", move.splitFromId));
      check(
        previous &&
          previous.pickingId === parentId &&
          previous.skuId === move.skuId &&
          previous.orderLineId === move.orderLineId &&
          previous.fromId === fromId &&
          previous.toId === toId,
        unavailable,
      );
    }
    check(
      reverse
        ? move.originDetailId && move.originMoveId
        : !move.originDetailId && !move.originMoveId,
      unavailable,
    );
    if (picking.status !== "已完成") {
      const exempt = item.kind === "physical" || from.kind !== "internal";
      check(
        move.state !== "完成" &&
          move.state !== "取消" &&
          (move.state === "无需预占") === exempt,
        unavailable,
      );
    } else {
      check(move.state === "完成" || move.state === "取消", unavailable);
    }
    lines.push({ move, item });
  }
  check(lines.length && (!reverse || lines.length === 1), unavailable);
  return { from, to, order, parent, lines };
}
