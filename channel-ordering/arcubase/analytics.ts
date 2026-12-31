import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify } from "./lib/authz.js";
import { add, mul, sub } from "./lib/decimal.js";

export const summary = query({
  args: {
    days: v.optional(v.union(v.literal(7), v.literal(30), v.literal(0))),
  },
  returns: v.any(),
  handler: async (ctx, { days = 30 }) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("analytics.read")) return null;

    const cutoff = days > 0 ? Date.now() - days * 86400 * 1000 : 0;

    const [
      parties,
      products,
      skus,
      balances,
      purchases,
      channelOrders,
      channelOrderLines,
      retailSales,
      retailSaleLines,
      events,
    ] = await Promise.all([
      ctx.db.query("parties").collect(),
      ctx.db.query("products").collect(),
      ctx.db.query("skus").collect(),
      ctx.db.query("balances").collect(),
      ctx.db.query("supplierPurchases").collect(),
      ctx.db.query("channelOrders").collect(),
      ctx.db.query("channelOrderLines").collect(),
      ctx.db.query("retailSales").collect(),
      ctx.db.query("retailSaleLines").collect(),
      ctx.db.query("orderingEvents").collect(),
    ]);

    const partyMap = new Map(parties.map((p) => [p._id, p]));
    const prodMap = new Map(products.map((p) => [p._id, p]));
    const skuMap = new Map(skus.map((s) => [s._id, s]));

    // Current inventory split by distributor vs stores
    let distributorUnits = "0";
    let distributorValue = "0";
    let storeUnits = "0";
    let storeValue = "0";

    for (const b of balances) {
      const party = partyMap.get(b.partyId);
      const sku = skuMap.get(b.skuId);
      if (!party || !sku) continue;
      if (party.kind === "distributor") {
        distributorUnits = add(distributorUnits, b.onHand);
        distributorValue = add(distributorValue, mul(b.onHand, sku.wholesalePrice));
      } else if (party.kind === "store") {
        storeUnits = add(storeUnits, b.onHand);
        storeValue = add(storeValue, mul(b.onHand, sku.wholesalePrice));
      }
    }

    // Purchases from suppliers in period
    const periodPurchases = purchases.filter(
      (p) => p.status === "received" && p.createdAt >= cutoff,
    );
    let purchaseAmount = "0";
    for (const p of periodPurchases) {
      purchaseAmount = add(purchaseAmount, p.totalAmount);
    }

    // Channel orders in period (excluding cancelled)
    const periodOrders = channelOrders.filter(
      (o) => o.status !== "cancelled" && o.createdAt >= cutoff,
    );
    const validOrderIds = new Set(periodOrders.map((o) => o._id));
    let channelOrderAmount = "0";
    let pendingOrders = 0;
    for (const o of periodOrders) {
      channelOrderAmount = add(channelOrderAmount, o.totalAmount);
      if (o.status === "submitted" || o.status === "confirmed") pendingOrders++;
    }

    // Retail sell-through in period
    const periodSales = retailSales.filter((s) => s.createdAt >= cutoff);
    const validSaleIds = new Set(periodSales.map((s) => s._id));
    let retailAmount = "0";
    for (const s of periodSales) {
      retailAmount = add(retailAmount, s.totalAmount);
    }

    // SKU sales aggregation
    const skuStats = new Map<
      string,
      {
        skuId: string;
        skuCode: string;
        productName: string;
        spec: string;
        unit: string;
        wholesaleQty: string;
        wholesaleAmount: string;
        retailQty: string;
        retailAmount: string;
        distributorStock: string;
        storeStock: string;
      }
    >();

    function ensureSku(skuId: string) {
      let row = skuStats.get(skuId);
      if (!row) {
        const sku = skuMap.get(skuId as never);
        const prod = sku ? prodMap.get(sku.productId) : undefined;
        row = {
          skuId,
          skuCode: sku?.code ?? "",
          productName: prod?.name ?? "",
          spec: sku?.spec ?? "",
          unit: prod?.unit ?? "件",
          wholesaleQty: "0",
          wholesaleAmount: "0",
          retailQty: "0",
          retailAmount: "0",
          distributorStock: "0",
          storeStock: "0",
        };
        skuStats.set(skuId, row);
      }
      return row;
    }

    for (const b of balances) {
      const party = partyMap.get(b.partyId);
      if (!party) continue;
      const row = ensureSku(b.skuId);
      if (party.kind === "distributor") {
        row.distributorStock = add(row.distributorStock, sub(b.onHand, b.reserved));
      } else if (party.kind === "store") {
        row.storeStock = add(row.storeStock, b.onHand);
      }
    }

    for (const line of channelOrderLines) {
      if (!validOrderIds.has(line.orderId)) continue;
      const row = ensureSku(line.skuId);
      row.wholesaleQty = add(row.wholesaleQty, line.qty);
      row.wholesaleAmount = add(row.wholesaleAmount, line.lineTotal);
    }

    for (const line of retailSaleLines) {
      if (!validSaleIds.has(line.saleId)) continue;
      const row = ensureSku(line.skuId);
      row.retailQty = add(row.retailQty, line.qty);
      row.retailAmount = add(row.retailAmount, line.lineTotal);
    }

    // Store performance aggregation
    const storeStats = new Map<
      string,
      {
        storeId: string;
        storeName: string;
        region: string;
        orderCount: number;
        orderAmount: string;
        retailCount: number;
        retailAmount: string;
        onHandUnits: string;
      }
    >();

    for (const p of parties) {
      if (p.kind !== "store") continue;
      storeStats.set(p._id, {
        storeId: p._id,
        storeName: p.name,
        region: p.region,
        orderCount: 0,
        orderAmount: "0",
        retailCount: 0,
        retailAmount: "0",
        onHandUnits: "0",
      });
    }

    for (const o of periodOrders) {
      const st = storeStats.get(o.storeId);
      if (!st) continue;
      st.orderCount++;
      st.orderAmount = add(st.orderAmount, o.totalAmount);
    }

    for (const s of periodSales) {
      const st = storeStats.get(s.storeId);
      if (!st) continue;
      st.retailCount++;
      st.retailAmount = add(st.retailAmount, s.totalAmount);
    }

    for (const b of balances) {
      const st = storeStats.get(b.partyId);
      if (!st) continue;
      st.onHandUnits = add(st.onHandUnits, b.onHand);
    }

    const activeEvents = events.filter((e) => e.status === "active").length;

    return {
      days,
      kpis: {
        distributorUnits,
        distributorValue,
        storeUnits,
        storeValue,
        purchaseCount: periodPurchases.length,
        purchaseAmount,
        channelOrderCount: periodOrders.length,
        channelOrderAmount,
        pendingOrders,
        retailSaleCount: periodSales.length,
        retailAmount,
        activeEvents,
      },
      skuRanking: [...skuStats.values()].sort(
        (a, b) =>
          Number(b.wholesaleAmount) +
          Number(b.retailAmount) -
          (Number(a.wholesaleAmount) + Number(a.retailAmount)),
      ),
      storeRanking: [...storeStats.values()].sort(
        (a, b) =>
          Number(b.orderAmount) +
          Number(b.retailAmount) -
          (Number(a.orderAmount) + Number(a.retailAmount)),
      ),
    };
  },
});
