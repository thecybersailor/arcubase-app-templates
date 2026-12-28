import { v } from "arcubase/values";
import type { MutationCtx } from "./_generated/server.js";
import { check, read, version, write } from "./lib/core.js";
import { cmp, decimal } from "./lib/decimal.js";
import { location } from "./lib/inventory.js";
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
import {
  approvePurchase,
  isManager,
  pendingReview,
  submitPurchase,
} from "./lib/purchaseWorkflow.js";

async function settings(ctx: MutationCtx) {
  const config = await ctx.db
    .query("companySettings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  check(
    config && cmp(decimal(config.purchaseThreshold), "0") >= 0,
    "公司采购阈值不可用",
  );
  return config;
}

export const list = read(
  "purchase.list",
  "purchase.read",
  {
    q: v.optional(v.string()),
    status: v.optional(
      v.union(v.literal("询价"), v.literal("待审批"), v.literal("已确认")),
    ),
  },
  (ctx, args, actor) => listOrders(ctx, "purchase", actor.memberId, args),
);

export const get = read(
  "purchase.get",
  "purchase.read",
  {
    orderId: v.id("orders"),
  },
  async (ctx, { orderId }, actor) => {
    const order = await visibleOrder(ctx, "purchase", actor.memberId, orderId);
    const config = await settings(ctx);
    const detail = await orderDetail(ctx, order);
    const threshold =
      order.status === "询价" ? config.purchaseThreshold : order.threshold;
    check(
      threshold !== undefined && cmp(decimal(threshold), "0") >= 0,
      "采购单阈值不可用",
    );
    const canApprove =
      order.status === "待审批" &&
      cmp(detail.total, threshold) >= 0 &&
      (await isManager(ctx, actor)) &&
      !!(await pendingReview(ctx, order));
    return {
      ...detail,
      threshold,
      purchaseThreshold: config.purchaseThreshold,
      settingsVersion: config.version,
      canApprove,
    };
  },
);

export const save = write(
  "purchase.save",
  "purchase.write",
  saveArgs,
  (ctx, args, actor) => saveOrder(ctx, "purchase", actor.memberId, args),
);

export const confirm = write(
  "purchase.confirm",
  "purchase.write",
  {
    ...confirmArgs,
    settingsVersion: v.float64(),
  },
  async (ctx, args, actor) => {
    const prepared = await orderForAction(
      ctx,
      "purchase",
      actor.memberId,
      args,
      "询价",
    );
    const { order, data } = prepared;
    const config = await settings(ctx);
    version(config, args.settingsVersion);
    const threshold = config.purchaseThreshold;
    if (cmp(data.total, threshold) < 0 || (await isManager(ctx, actor))) {
      return confirmOrder(ctx, prepared, { threshold });
    }
    const processId = await submitPurchase(ctx, order, actor.memberId);
    const status = "待审批" as const;
    const next = order.version + 1;
    await ctx.db.patch("orders", order._id, {
      threshold,
      processId,
      status,
      version: next,
    });
    return { orderId: order._id, no: order.no, version: next, status };
  },
);

export const approve = write(
  "purchase.approve",
  "purchase.approve",
  confirmArgs,
  async (ctx, args, actor) => {
    check(await isManager(ctx, actor), "记录不可用或无权访问", "UNAVAILABLE");
    const prepared = await orderForAction(
      ctx,
      "purchase",
      actor.memberId,
      args,
      "待审批",
    );
    const { order, data } = prepared;
    const threshold = order.threshold;
    check(
      threshold !== undefined &&
        cmp(decimal(threshold), "0") >= 0 &&
        cmp(data.total, threshold) >= 0,
      "采购金额与送审阈值不符",
    );
    if (data.lines.some((line) => line.kind !== "service")) {
      await location(ctx, "internal", order.warehouseId);
      await location(ctx, "supplier");
    }
    const approvedAt = Date.now();
    await approvePurchase(ctx, order, approvedAt);
    return confirmOrder(ctx, prepared, {
      approvedBy: actor.memberId,
      approvedAt,
    });
  },
);
