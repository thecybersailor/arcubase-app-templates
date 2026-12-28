import { v } from "arcubase/values";
import { read, write } from "./lib/core.js";
import {
  confirmArgs,
  confirmOrder,
  listOrders,
  orderDetail,
  orderForAction,
  saveArgs,
  saveOrder,
  visibleOrder,
} from "./lib/orders.js";

export const list = read(
  "sales.list",
  "sales.read",
  {
    q: v.optional(v.string()),
    status: v.optional(v.union(v.literal("报价"), v.literal("已确认"))),
  },
  (ctx, args, actor) => listOrders(ctx, "sales", actor.memberId, args),
);

export const get = read(
  "sales.get",
  "sales.read",
  {
    orderId: v.id("orders"),
  },
  async (ctx, { orderId }, actor) =>
    orderDetail(ctx, await visibleOrder(ctx, "sales", actor.memberId, orderId)),
);

export const save = write(
  "sales.save",
  "sales.write",
  saveArgs,
  (ctx, args, actor) => saveOrder(ctx, "sales", actor.memberId, args),
);

export const confirm = write(
  "sales.confirm",
  "sales.write",
  confirmArgs,
  async (ctx, args, actor) => {
    const prepared = await orderForAction(
      ctx,
      "sales",
      actor.memberId,
      args,
      "报价",
    );
    return confirmOrder(ctx, prepared);
  },
);
