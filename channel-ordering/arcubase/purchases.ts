import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify } from "./lib/authz.js";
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
    if (!actor || !actor.permissions.includes("purchases.read")) return null;
    const purchases = await ctx.db
      .query("supplierPurchases")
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
      purchases.map(async (po) => {
        const lines = await ctx.db
          .query("supplierPurchaseLines")
          .withIndex("by_purchase_pos", (q) => q.eq("purchaseId", po._id))
          .collect();
        return {
          ...po,
          supplierName: partyMap.get(po.supplierId)?.name ?? "",
          buyerPartyName: partyMap.get(po.buyerPartyId)?.name ?? "",
          warehouseName: whMap.get(po.warehouseId)?.name ?? "",
          locationName: locMap.get(po.locationId)?.name ?? "",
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
  "purchases.create",
  "purchases.write",
  {
    supplierId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    note: v.optional(v.string()),
    receiveNow: v.optional(v.boolean()),
    lines: v.array(
      v.object({
        skuId: v.id("skus"),
        qty: v.string(),
        unitCost: v.string(),
      }),
    ),
  },
  async (ctx, args, actor) => {
    const supplier = await ctx.db.get("parties", args.supplierId);
    check(supplier && supplier.kind === "supplier", "请选择有效的供应商");
    const wh = await ctx.db.get("warehouses", args.warehouseId);
    check(wh, "仓库不存在");
    const loc = await ctx.db.get("locations", args.locationId);
    check(loc && loc.warehouseId === wh._id, "库位与仓库不匹配");
    check(args.lines.length > 0, "请至少添加一行采购商品");

    let totalAmount = "0";
    const prepared: {
      skuId: typeof args.lines[number]["skuId"];
      qty: string;
      unitCost: string;
      lineTotal: string;
    }[] = [];

    for (const line of args.lines) {
      const sku = await ctx.db.get("skus", line.skuId);
      check(sku, "商品 SKU 不存在");
      const qty = decimal(line.qty);
      const unitCost = decimal(line.unitCost);
      check(cmp(qty, "0") > 0, "采购数量必须大于 0");
      check(cmp(unitCost, "0") >= 0, "采购单价不能为负");
      const lineTotal = mul(qty, unitCost);
      totalAmount = add(totalAmount, lineTotal);
      prepared.push({ skuId: line.skuId, qty, unitCost, lineTotal });
    }

    const no = await nextNo(ctx, "PO");
    const now = Date.now();
    const status = args.receiveNow ? "received" : "draft";
    const purchaseId = await ctx.db.insert("supplierPurchases", {
      no,
      supplierId: args.supplierId,
      buyerPartyId: wh.partyId,
      warehouseId: wh._id,
      locationId: loc._id,
      status,
      totalAmount,
      note: args.note?.trim() ?? "",
      version: 1,
      createdBy: actor.memberId,
      createdAt: now,
      receivedAt: args.receiveNow ? now : undefined,
    });

    for (let i = 0; i < prepared.length; i++) {
      const line = prepared[i];
      await ctx.db.insert("supplierPurchaseLines", {
        purchaseId,
        position: i + 1,
        skuId: line.skuId,
        qty: line.qty,
        unitCost: line.unitCost,
        lineTotal: line.lineTotal,
      });
      if (args.receiveNow) {
        await postLedger(ctx, {
          partyId: wh.partyId,
          warehouseId: wh._id,
          locationId: loc._id,
          skuId: line.skuId,
          changeType: "supplier_in",
          qtyDelta: line.qty,
          refType: "supplier_purchase",
          refNo: no,
          note: `上游采购入库（${supplier.name}）`,
          actorId: actor.memberId,
        });
      }
    }

    return { purchaseId, no, status, totalAmount };
  },
);

export const receive = writeEndpoint(
  "purchases.receive",
  "purchases.write",
  {
    purchaseId: v.id("supplierPurchases"),
    expectedVersion: v.float64(),
  },
  async (ctx, args, actor) => {
    const po = await ctx.db.get("supplierPurchases", args.purchaseId);
    check(po, "采购单不存在");
    check(po.version === args.expectedVersion, "采购单已更新，请刷新后重试", "CONFLICT");
    check(po.status === "draft", "该采购单已入库", "INVALID_STATE");
    const supplier = await ctx.db.get("parties", po.supplierId);
    const lines = await ctx.db
      .query("supplierPurchaseLines")
      .withIndex("by_purchase_pos", (q) => q.eq("purchaseId", po._id))
      .collect();

    const now = Date.now();
    await ctx.db.patch("supplierPurchases", po._id, {
      status: "received",
      version: po.version + 1,
      receivedAt: now,
    });

    for (const line of lines) {
      await postLedger(ctx, {
        partyId: po.buyerPartyId,
        warehouseId: po.warehouseId,
        locationId: po.locationId,
        skuId: line.skuId,
        changeType: "supplier_in",
        qtyDelta: line.qty,
        refType: "supplier_purchase",
        refNo: po.no,
        note: `上游采购入库（${supplier?.name ?? ""}）`,
        actorId: actor.memberId,
      });
    }
    return { purchaseId: po._id, no: po.no, status: "received" };
  },
);
