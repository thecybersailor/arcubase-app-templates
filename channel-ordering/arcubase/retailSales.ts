import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import {
  identify,
  isStoreScoped,
  requirePartyAccess,
} from "./lib/authz.js";
import { writeEndpoint } from "./lib/core.js";
import { add, cmp, decimal, mul } from "./lib/decimal.js";
import { check } from "./lib/errors.js";
import { postLedger } from "./lib/ledger.js";
import { nextNo } from "./lib/sequences.js";

export const list = query({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("retail.read")) return null;

    const sales = isStoreScoped(actor)
      ? await ctx.db
          .query("retailSales")
          .withIndex("by_store_time", (q) => q.eq("storeId", actor.partyId!))
          .order("desc")
          .take(150)
      : await ctx.db
          .query("retailSales")
          .withIndex("by_time")
          .order("desc")
          .take(150);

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
      sales.map(async (sale) => {
        const lines = await ctx.db
          .query("retailSaleLines")
          .withIndex("by_sale_pos", (q) => q.eq("saleId", sale._id))
          .collect();
        return {
          ...sale,
          storeName: partyMap.get(sale.storeId)?.name ?? "",
          warehouseName: whMap.get(sale.warehouseId)?.name ?? "",
          locationName: locMap.get(sale.locationId)?.name ?? "",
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

export const record = writeEndpoint(
  "retailSales.record",
  "retail.write",
  {
    storeId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    customerName: v.optional(v.string()),
    paymentMethod: v.union(
      v.literal("cash"),
      v.literal("external_qr"),
      v.literal("card"),
      v.literal("transfer"),
    ),
    paymentRef: v.optional(v.string()),
    note: v.optional(v.string()),
    lines: v.array(
      v.object({
        skuId: v.id("skus"),
        qty: v.string(),
        unitPrice: v.optional(v.string()),
      }),
    ),
  },
  async (ctx, args, actor) => {
    requirePartyAccess(actor, args.storeId);
    const store = await ctx.db.get("parties", args.storeId);
    check(store && store.kind === "store", "请选择有效的零售门店");
    const wh = await ctx.db.get("warehouses", args.warehouseId);
    check(wh && wh.partyId === store._id, "出库仓库不属于该门店");
    const loc = await ctx.db.get("locations", args.locationId);
    check(loc && loc.warehouseId === wh._id, "出库库位与仓库不匹配");
    check(args.lines.length > 0, "请至少添加一件零售商品");

    let totalAmount = "0";
    const prepared = [];
    for (const line of args.lines) {
      const sku = await ctx.db.get("skus", line.skuId);
      check(sku && sku.active, "商品 SKU 不可用");
      const qty = decimal(line.qty);
      check(cmp(qty, "0") > 0, "销售数量必须大于 0");
      const unitPrice = decimal(line.unitPrice ?? sku.retailPrice);
      check(cmp(unitPrice, "0") >= 0, "销售单价不能为负");
      const lineTotal = mul(qty, unitPrice);
      totalAmount = add(totalAmount, lineTotal);
      prepared.push({ skuId: sku._id, qty, unitPrice, lineTotal });
    }

    const no = await nextNo(ctx, "RS");
    const now = Date.now();
    const saleId = await ctx.db.insert("retailSales", {
      no,
      storeId: store._id,
      warehouseId: wh._id,
      locationId: loc._id,
      customerName: args.customerName?.trim() || "散客",
      paymentMethod: args.paymentMethod,
      paymentStatus: "staff_confirmed",
      paymentRef: args.paymentRef?.trim() || "员工核对已收款",
      totalAmount,
      note: args.note?.trim() ?? "",
      createdBy: actor.memberId,
      createdAt: now,
    });

    for (let i = 0; i < prepared.length; i++) {
      const line = prepared[i];
      await ctx.db.insert("retailSaleLines", {
        saleId,
        position: i + 1,
        skuId: line.skuId,
        qty: line.qty,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      });
      await postLedger(ctx, {
        partyId: store._id,
        warehouseId: wh._id,
        locationId: loc._id,
        skuId: line.skuId,
        changeType: "retail_sale",
        qtyDelta: `-${line.qty}`,
        refType: "retail_sale",
        refNo: no,
        note: `门店零售出库（${args.customerName?.trim() || "散客"}）`,
        actorId: actor.memberId,
      });
    }

    return { saleId, no, totalAmount, paymentStatus: "staff_confirmed" };
  },
);
