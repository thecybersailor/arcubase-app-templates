import { v } from "arcubase/values";
import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import { check, nextNo, version } from "./core.js";
import { cmp, decimal, mul, sub, sum } from "./decimal.js";
import {
  checkDetail,
  created,
  demand,
  matches,
  unavailable,
} from "./inventory.js";
import { dispatch, loadPicking } from "./picking.js";
import { loadSku } from "./products.js";

type Order = Doc<"orders">;
type Kind = Order["kind"];
type LineInput = Pick<Doc<"orderLines">, "skuId" | "qty" | "unitPrice">;
type Draft = Pick<Order, "partnerId" | "warehouseId"> & { lines: LineInput[] };

export const saveArgs = {
  partnerId: v.id("partners"),
  warehouseId: v.id("warehouses"),
  lines: v.array(
    v.object({ skuId: v.id("skus"), qty: v.string(), unitPrice: v.string() }),
  ),
};
export const confirmArgs = {
  orderId: v.id("orders"),
  expectedVersion: v.float64(),
};

export async function visibleOrders(
  ctx: Pick<QueryCtx, "db">,
  kind: Kind,
  memberId: string,
  status?: Order["status"],
) {
  if (kind === "purchase") {
    return (
      status
        ? ctx.db
            .query("orders")
            .withIndex("by_kind_status_time", (q) =>
              q.eq("kind", kind).eq("status", status),
            )
        : ctx.db
            .query("orders")
            .withIndex("by_kind_time", (q) => q.eq("kind", kind))
    )
      .order("desc")
      .collect();
  }
  const byOwner = (owner: string | null) =>
    (status
      ? ctx.db
          .query("orders")
          .withIndex("by_owner_status_time", (q) =>
            q.eq("kind", kind).eq("owner", owner).eq("status", status),
          )
      : ctx.db
          .query("orders")
          .withIndex("by_owner_time", (q) =>
            q.eq("kind", kind).eq("owner", owner),
          )
    )
      .order("desc")
      .collect();
  const orders = [...(await byOwner(memberId)), ...(await byOwner(null))];
  return [...new Map(orders.map((order) => [order._id, order])).values()].sort(
    (a, b) => b.createdAt - a.createdAt || created(b, a),
  );
}

export async function visibleOrder(
  ctx: MutationCtx,
  kind: Kind,
  memberId: string,
  orderId: Id<"orders">,
) {
  const order = await ctx.db.get("orders", orderId);
  check(
    order &&
      order.kind === kind &&
      (kind === "purchase" || order.owner === memberId || order.owner === null),
    unavailable,
    "UNAVAILABLE",
  );
  return order;
}

async function references(
  ctx: MutationCtx,
  { partnerId, warehouseId }: Pick<Order, "partnerId" | "warehouseId">,
) {
  const partner = await ctx.db.get("partners", partnerId);
  const warehouse = await ctx.db.get("warehouses", warehouseId);
  check(partner && warehouse, unavailable, "UNAVAILABLE");
  return {
    partnerId,
    partner: partner.name,
    warehouseId,
    warehouse: warehouse.name,
  };
}

async function pricedLine(ctx: MutationCtx, line: LineInput) {
  const product = await loadSku(ctx, line.skuId);
  const qty = demand(product, line.qty);
  const unitPrice = decimal(line.unitPrice);
  check(cmp(unitPrice, "0") >= 0, "单价不能为负数");
  return { ...product, qty, unitPrice, amount: mul(qty, unitPrice) };
}

export async function saveOrder(
  ctx: MutationCtx,
  kind: Kind,
  memberId: string,
  args: Draft,
) {
  check(args.lines.length, "请至少添加一行商品");
  await references(ctx, args);
  const lines = await Promise.all(
    args.lines.map((line) => pricedLine(ctx, line)),
  );
  const total = sum(lines.map((line) => line.amount));
  const no = await nextNo(ctx, kind, kind === "purchase" ? "PO" : "SO");
  if (
    await ctx.db
      .query("orders")
      .withIndex("by_no", (q) => q.eq("no", no))
      .unique()
  ) {
    throw new Error("订单编号重复");
  }
  const status = kind === "purchase" ? "询价" : "报价";
  const orderId = await ctx.db.insert("orders", {
    no,
    kind,
    partnerId: args.partnerId,
    warehouseId: args.warehouseId,
    owner: memberId,
    createdBy: memberId,
    status,
    version: 1,
    createdAt: Date.now(),
  });
  for (const [position, { skuId, qty, unitPrice }] of lines.entries()) {
    const existing = await ctx.db
      .query("orderLines")
      .withIndex("by_order_pos", (q) =>
        q.eq("orderId", orderId).eq("position", position),
      )
      .unique();
    if (existing) throw new Error("订单行号重复");
    await ctx.db.insert("orderLines", {
      orderId,
      position,
      skuId,
      qty,
      unitPrice,
      net: "0",
    });
  }
  return { orderId, no, status, version: 1, total } as const;
}

async function orderContent(ctx: MutationCtx, order: Order) {
  const names = await references(ctx, order);
  const records = await ctx.db
    .query("orderLines")
    .withIndex("by_order_pos", (q) => q.eq("orderId", order._id))
    .collect();
  check(records.length, "订单缺少商品行");
  const lines = await Promise.all(
    records.map(async (record, index) => {
      check(
        record.orderId === order._id &&
          Number.isSafeInteger(record.position) &&
          record.position >= 0 &&
          (!index || records[index - 1].position < record.position),
        unavailable,
      );
      const item = await pricedLine(ctx, record);
      check(item.kind !== "service" || record.net === "0", unavailable);
      return {
        orderLineId: record._id,
        position: record.position,
        ...item,
        net: record.net,
      };
    }),
  );
  const { _id: orderId, no, kind, status, createdAt } = order;
  const total = sum(lines.map((line) => line.amount));
  return {
    records,
    data: { orderId, no, kind, status, createdAt, ...names, total, lines },
  };
}

export async function listOrders(
  ctx: MutationCtx,
  kind: Kind,
  memberId: string,
  args: { q?: string; status?: Order["status"] },
) {
  const orders = await visibleOrders(ctx, kind, memberId, args.status);
  const rows = [];
  for (const order of orders) {
    const { data } = await orderContent(ctx, order);
    if (
      !matches(args.q, data.no, data.partner) &&
      !data.lines.some((line) =>
        matches(args.q, line.name, line.spec, line.code),
      )
    )
      continue;
    const lines = data.lines.map(
      ({
        orderLineId,
        position,
        name,
        kind,
        unit,
        spec,
        code,
        tracking,
        qty,
        net,
      }) => ({
        orderLineId,
        position,
        name,
        kind,
        unit,
        spec,
        code,
        tracking,
        qty,
        net,
      }),
    );
    rows.push({ ...data, lines });
  }
  return { rows, total: rows.length };
}

export async function orderForAction(
  ctx: MutationCtx,
  kind: Kind,
  memberId: string,
  args: { orderId: Id<"orders">; expectedVersion: number },
  status: Order["status"],
) {
  const order = await visibleOrder(ctx, kind, memberId, args.orderId);
  version(order, args.expectedVersion);
  check(Number.isSafeInteger(order.version + 1), "订单版本不可用");
  check(
    order.status === status && (status === "待审批" || !order.processId),
    "订单状态已变化，请重新查看",
    "CONFLICT",
  );
  const { records, data } = await orderContent(ctx, order);
  const existing = await ctx.db
    .query("pickings")
    .withIndex("by_order", (q) => q.eq("orderId", order._id))
    .first();
  check(
    !existing && records.every((line) => line.net === "0"),
    "订单已有履约记录",
    "CONFLICT",
  );
  return { order, records, data };
}

type OrderData = Awaited<ReturnType<typeof orderContent>>["data"];
type Picking = Doc<"pickings">;

async function pickingLines(
  ctx: MutationCtx,
  data: OrderData,
  pickings: Picking[],
) {
  const byId = new Map(pickings.map((picking) => [picking._id, picking]));
  const lines = [];
  for (const line of data.lines) {
    const moves = await ctx.db
      .query("moves")
      .withIndex("by_line", (q) => q.eq("orderLineId", line.orderLineId))
      .collect();
    for (const move of moves) {
      const picking = move.pickingId && byId.get(move.pickingId);
      check(
        picking &&
          !move.adjustmentId &&
          line.kind !== "service" &&
          move.skuId === line.skuId &&
          move.fromId === picking.fromId &&
          move.toId === picking.toId,
        unavailable,
      );
      const details = await ctx.db
        .query("moveDetails")
        .withIndex("by_move", (q) => q.eq("moveId", move._id))
        .collect();
      for (const detail of details) checkDetail(move, detail);
      const quantity = (phase: Doc<"moveDetails">["phase"]) =>
        sum(details.filter((d) => d.phase === phase).map((d) => d.qty));
      lines.push({
        pickingId: picking._id,
        orderLineId: line.orderLineId,
        skuId: line.skuId,
        name: line.name,
        code: line.code,
        spec: line.spec,
        unit: line.unit,
        state: move.state,
        demand: move.demand,
        reserved: quantity("预占"),
        actual: quantity("完成"),
      });
    }
  }
  return lines;
}

export async function orderDetail(ctx: MutationCtx, order: Order) {
  const { data } = await orderContent(ctx, order);
  const related = await ctx.db
    .query("pickings")
    .withIndex("by_order", (q) => q.eq("orderId", order._id))
    .collect();
  related.sort((a, b) => a.createdAt - b.createdAt || created(a, b));
  const lines = await pickingLines(ctx, data, related);
  const pickings = await Promise.all(
    related.map(async (picking) => {
      const { _id: pickingId, no, kind, relation, status } = picking;
      const job = await loadPicking(ctx, picking);
      const { from, to } = job;
      const items = lines.filter((line) => line.pickingId === pickingId);
      check(
        job.order?._id === order._id && job.lines.length === items.length,
        unavailable,
      );
      return {
        pickingId,
        no,
        relation,
        kind,
        status,
        from: from.kind === "internal" ? data.warehouse : from.name,
        to: to.kind === "internal" ? data.warehouse : to.name,
        lines: items,
      };
    }),
  );
  return { ...data, version: order.version, pickings };
}

export async function confirmOrder(
  ctx: MutationCtx,
  { order, records, data }: Awaited<ReturnType<typeof orderForAction>>,
  fields: Partial<Pick<Order, "threshold" | "approvedBy" | "approvedAt">> = {},
) {
  const status = "已确认" as const;
  const version = order.version + 1;
  const patch = { ...fields, status, version };
  const picking = await dispatch(ctx, { ...order, ...patch }, records);
  await ctx.db.patch("orders", order._id, patch);
  const lines =
    picking && order.kind === "sales"
      ? await pickingLines(ctx, data, [picking])
      : null;
  const allocations = lines?.map(
    ({ orderLineId, skuId, demand, reserved, state }) => ({
      orderLineId,
      skuId,
      reserved,
      state,
      shortage: state === "无需预占" ? "0" : sub(demand, reserved),
    }),
  );
  return {
    orderId: order._id,
    no: order.no,
    status,
    version,
    ...(picking && {
      pickingId: picking._id,
      pickingNo: picking.no,
      pickingStatus: picking.status,
    }),
    ...(allocations && { allocations }),
  };
}
