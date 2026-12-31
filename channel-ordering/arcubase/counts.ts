import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import {
  identify,
  isStoreScoped,
  requirePartyAccess,
} from "./lib/authz.js";
import { writeEndpoint } from "./lib/core.js";
import { cmp, decimal, sub } from "./lib/decimal.js";
import { check } from "./lib/errors.js";
import { getBalance, postLedger } from "./lib/ledger.js";
import { nextNo } from "./lib/sequences.js";

export const list = query({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("counts.read")) return null;

    const counts = isStoreScoped(actor)
      ? await ctx.db
          .query("stockCounts")
          .withIndex("by_party_time", (q) => q.eq("partyId", actor.partyId!))
          .order("desc")
          .take(100)
      : await ctx.db
          .query("stockCounts")
          .withIndex("by_time")
          .order("desc")
          .take(100);

    const [parties, warehouses, locations, skus, products] = await Promise.all([
      ctx.db.query("parties").collect(),
      ctx.db.query("warehouses").collect(),
      ctx.db.query("locations").collect(),
      ctx.db.query("skus").collect(),
      ctx.db.query("products").collect(),
    ]);

    const partyMap = new Map(parties.map((p) => [p._id, p]));
    const whMap = new Map(warehouses.map((w) => [w._id, w]));
    const locMap = new Map(locations.map((l) => [l._id, l]));
    const skuMap = new Map(skus.map((s) => [s._id, s]));
    const prodMap = new Map(products.map((p) => [p._id, p]));

    return Promise.all(
      counts.map(async (c) => {
        const lines = await ctx.db
          .query("stockCountLines")
          .withIndex("by_count_pos", (q) => q.eq("countId", c._id))
          .collect();
        return {
          ...c,
          partyName: partyMap.get(c.partyId)?.name ?? "",
          warehouseName: whMap.get(c.warehouseId)?.name ?? "",
          locationName: locMap.get(c.locationId)?.name ?? "",
          lines: lines.map((line) => {
            const sku = skuMap.get(line.skuId);
            const prod = sku ? prodMap.get(sku.productId) : undefined;
            return {
              ...line,
              skuCode: sku?.code ?? "",
              skuSpec: sku?.spec ?? "",
              productName: prod?.name ?? "",
              unit: prod?.unit ?? "件",
            };
          }),
        };
      }),
    );
  },
});

export const create = writeEndpoint(
  "counts.create",
  "counts.write",
  {
    partyId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    note: v.optional(v.string()),
    postNow: v.optional(v.boolean()),
    lines: v.array(
      v.object({
        skuId: v.id("skus"),
        countedQty: v.string(),
      }),
    ),
  },
  async (ctx, args, actor) => {
    requirePartyAccess(actor, args.partyId);
    const wh = await ctx.db.get("warehouses", args.warehouseId);
    check(wh && wh.partyId === args.partyId, "仓库与经营主体不匹配");
    const loc = await ctx.db.get("locations", args.locationId);
    check(loc && loc.warehouseId === wh._id, "库位与仓库不匹配");
    check(args.lines.length > 0, "请至少添加一行盘点商品");

    const no = await nextNo(ctx, "SC");
    const now = Date.now();
    const status = args.postNow ? "posted" : "draft";
    const countId = await ctx.db.insert("stockCounts", {
      no,
      partyId: args.partyId,
      warehouseId: wh._id,
      locationId: loc._id,
      status,
      note: args.note?.trim() ?? "",
      version: 1,
      createdBy: actor.memberId,
      createdAt: now,
      postedAt: args.postNow ? now : undefined,
    });

    for (let i = 0; i < args.lines.length; i++) {
      const line = args.lines[i];
      const sku = await ctx.db.get("skus", line.skuId);
      check(sku, "商品 SKU 不存在");
      const countedQty = decimal(line.countedQty);
      check(cmp(countedQty, "0") >= 0, "实盘数量不能为负");
      const { onHand } = await getBalance(ctx, loc._id, sku._id);
      const diffQty = sub(countedQty, onHand);

      await ctx.db.insert("stockCountLines", {
        countId,
        position: i + 1,
        skuId: sku._id,
        bookQty: onHand,
        countedQty,
        diffQty,
      });

      if (args.postNow && cmp(diffQty, "0") !== 0) {
        await postLedger(ctx, {
          partyId: args.partyId,
          warehouseId: wh._id,
          locationId: loc._id,
          skuId: sku._id,
          changeType: "count_adjust",
          qtyDelta: diffQty,
          refType: "stock_count",
          refNo: no,
          note: `库存盘点差异调整（账面 ${onHand} → 实盘 ${countedQty}）`,
          actorId: actor.memberId,
        });
      }
    }

    return { countId, no, status };
  },
);

export const post = writeEndpoint(
  "counts.post",
  "counts.write",
  {
    countId: v.id("stockCounts"),
    expectedVersion: v.float64(),
  },
  async (ctx, args, actor) => {
    const count = await ctx.db.get("stockCounts", args.countId);
    check(count, "盘点单不存在");
    requirePartyAccess(actor, count.partyId);
    check(count.version === args.expectedVersion, "盘点单已更新，请刷新后重试", "CONFLICT");
    check(count.status === "draft", "该盘点单已过账", "INVALID_STATE");

    const lines = await ctx.db
      .query("stockCountLines")
      .withIndex("by_count_pos", (q) => q.eq("countId", count._id))
      .collect();

    const now = Date.now();
    await ctx.db.patch("stockCounts", count._id, {
      status: "posted",
      postedAt: now,
      version: count.version + 1,
    });

    for (const line of lines) {
      const { onHand } = await getBalance(ctx, count.locationId, line.skuId);
      const diffQty = sub(line.countedQty, onHand);
      await ctx.db.patch("stockCountLines", line._id, { bookQty: onHand, diffQty });
      if (cmp(diffQty, "0") !== 0) {
        await postLedger(ctx, {
          partyId: count.partyId,
          warehouseId: count.warehouseId,
          locationId: count.locationId,
          skuId: line.skuId,
          changeType: "count_adjust",
          qtyDelta: diffQty,
          refType: "stock_count",
          refNo: count.no,
          note: `库存盘点差异调整（账面 ${onHand} → 实盘 ${line.countedQty}）`,
          actorId: actor.memberId,
        });
      }
    }

    return { countId: count._id, no: count.no, status: "posted" };
  },
);
