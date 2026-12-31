import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify } from "./lib/authz.js";
import { writeEndpoint } from "./lib/core.js";
import { cmp, decimal, sub } from "./lib/decimal.js";
import { check } from "./lib/errors.js";
import { nextNo } from "./lib/sequences.js";

export const list = query({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("events.read")) return null;
    const events = await ctx.db
      .query("orderingEvents")
      .withIndex("by_time")
      .order("desc")
      .take(50);
    const [skus, products, parties] = await Promise.all([
      ctx.db.query("skus").collect(),
      ctx.db.query("products").collect(),
      ctx.db.query("parties").collect(),
    ]);
    const skuMap = new Map(skus.map((s) => [s._id, s]));
    const prodMap = new Map(products.map((p) => [p._id, p]));
    const partyMap = new Map(parties.map((p) => [p._id, p]));
    const now = Date.now();

    return Promise.all(
      events.map(async (ev) => {
        const items = await ctx.db
          .query("orderingEventItems")
          .withIndex("by_event", (q) => q.eq("eventId", ev._id))
          .collect();
        const inWindow = ev.status === "active" && now >= ev.startsAt && now <= ev.endsAt;
        return {
          ...ev,
          distributorName: partyMap.get(ev.distributorId)?.name ?? "",
          inWindow,
          items: items.map((item) => {
            const sku = skuMap.get(item.skuId);
            const prod = sku ? prodMap.get(sku.productId) : undefined;
            const remainingQty =
              item.limitQty !== null ? sub(item.limitQty, item.reservedQty) : null;
            return {
              ...item,
              skuCode: sku?.code ?? "",
              skuSpec: sku?.spec ?? "",
              productName: prod?.name ?? "",
              unit: prod?.unit ?? "件",
              regularPrice: sku?.wholesalePrice ?? "0",
              remainingQty,
            };
          }),
        };
      }),
    );
  },
});

export const create = writeEndpoint(
  "events.create",
  "events.write",
  {
    title: v.string(),
    description: v.optional(v.string()),
    distributorId: v.id("parties"),
    startsAt: v.float64(),
    endsAt: v.float64(),
    activateNow: v.optional(v.boolean()),
    items: v.array(
      v.object({
        skuId: v.id("skus"),
        eventPrice: v.string(),
        limitQty: v.union(v.string(), v.null()),
      }),
    ),
  },
  async (ctx, args, actor) => {
    const title = args.title.trim();
    check(title.length >= 2, "活动名称至少 2 个字符");
    check(args.endsAt > args.startsAt, "结束时间必须晚于开始时间");
    check(args.items.length > 0, "请至少添加一个活动商品");
    const dist = await ctx.db.get("parties", args.distributorId);
    check(dist && dist.kind === "distributor", "请选择有效的经销商主体");

    const seen = new Set<string>();
    const prepared = [];
    for (const item of args.items) {
      check(!seen.has(item.skuId), "同一活动中 SKU 不能重复");
      seen.add(item.skuId);
      const sku = await ctx.db.get("skus", item.skuId);
      check(sku, "商品 SKU 不存在");
      const eventPrice = decimal(item.eventPrice);
      check(cmp(eventPrice, "0") > 0, "活动价必须大于 0");
      let limitQty: string | null = null;
      if (item.limitQty !== null && item.limitQty.trim() !== "") {
        limitQty = decimal(item.limitQty);
        check(cmp(limitQty, "0") > 0, "活动限量必须大于 0");
      }
      prepared.push({ skuId: item.skuId, eventPrice, limitQty });
    }

    const code = await nextNo(ctx, "EV");
    const status = args.activateNow ? "active" : "draft";
    const eventId = await ctx.db.insert("orderingEvents", {
      code,
      title,
      description: args.description?.trim() ?? "",
      distributorId: args.distributorId,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      status,
      version: 1,
      createdBy: actor.memberId,
      createdAt: Date.now(),
    });

    for (const item of prepared) {
      await ctx.db.insert("orderingEventItems", {
        eventId,
        skuId: item.skuId,
        eventPrice: item.eventPrice,
        limitQty: item.limitQty,
        reservedQty: "0",
      });
    }

    return { eventId, code, status };
  },
);

export const setStatus = writeEndpoint(
  "events.setStatus",
  "events.write",
  {
    eventId: v.id("orderingEvents"),
    status: v.union(v.literal("active"), v.literal("ended")),
    expectedVersion: v.float64(),
  },
  async (ctx, args) => {
    const ev = await ctx.db.get("orderingEvents", args.eventId);
    check(ev, "订货活动不存在");
    check(ev.version === args.expectedVersion, "活动已更新，请刷新后重试", "CONFLICT");
    check(ev.status !== "ended", "已结束的活动不可再修改", "INVALID_STATE");
    await ctx.db.patch("orderingEvents", ev._id, {
      status: args.status,
      version: ev.version + 1,
    });
    return { eventId: ev._id, status: args.status };
  },
);
