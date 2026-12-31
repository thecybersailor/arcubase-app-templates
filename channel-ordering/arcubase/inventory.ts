import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify, isStoreScoped } from "./lib/authz.js";
import { sub } from "./lib/decimal.js";

export const listBalances = query({
  args: {
    partyId: v.optional(v.id("parties")),
    zone: v.optional(
      v.union(
        v.literal("storage"),
        v.literal("picking"),
        v.literal("display"),
      ),
    ),
  },
  returns: v.any(),
  handler: async (ctx, { partyId, zone }) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("inventory.read")) return null;

    const scopedPartyId = isStoreScoped(actor) ? actor.partyId! : partyId;
    const rows = scopedPartyId
      ? await ctx.db
          .query("balances")
          .withIndex("by_party", (q) => q.eq("partyId", scopedPartyId))
          .collect()
      : await ctx.db.query("balances").collect();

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

    return rows
      .map((row) => {
        const party = partyMap.get(row.partyId);
        const wh = whMap.get(row.warehouseId);
        const loc = locMap.get(row.locationId);
        const sku = skuMap.get(row.skuId);
        const prod = sku ? prodMap.get(sku.productId) : undefined;
        return {
          _id: row._id,
          partyId: row.partyId,
          partyName: party?.name ?? "",
          partyKind: party?.kind ?? "store",
          warehouseId: row.warehouseId,
          warehouseName: wh?.name ?? "",
          locationId: row.locationId,
          locationCode: loc?.code ?? "",
          locationName: loc?.name ?? "",
          zone: loc?.zone ?? "storage",
          skuId: row.skuId,
          skuCode: sku?.code ?? "",
          skuSpec: sku?.spec ?? "",
          productName: prod?.name ?? "",
          unit: prod?.unit ?? "件",
          wholesalePrice: sku?.wholesalePrice ?? "0",
          retailPrice: sku?.retailPrice ?? "0",
          onHand: row.onHand,
          reserved: row.reserved,
          available: sub(row.onHand, row.reserved),
          updatedAt: row.updatedAt,
        };
      })
      .filter((r) => !zone || r.zone === zone)
      .sort((a, b) => a.partyName.localeCompare(b.partyName) || a.skuCode.localeCompare(b.skuCode));
  },
});

export const listLedger = query({
  args: {
    partyId: v.optional(v.id("parties")),
    changeType: v.optional(
      v.union(
        v.literal("supplier_in"),
        v.literal("channel_ship"),
        v.literal("channel_receive"),
        v.literal("retail_sale"),
        v.literal("count_adjust"),
      ),
    ),
  },
  returns: v.any(),
  handler: async (ctx, { partyId, changeType }) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("ledger.read")) return null;

    const scopedPartyId = isStoreScoped(actor) ? actor.partyId! : partyId;
    const rows = scopedPartyId
      ? await ctx.db
          .query("ledgerEntries")
          .withIndex("by_party_time", (q) => q.eq("partyId", scopedPartyId))
          .order("desc")
          .take(200)
      : await ctx.db
          .query("ledgerEntries")
          .withIndex("by_time")
          .order("desc")
          .take(200);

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

    return rows
      .filter((r) => !changeType || r.changeType === changeType)
      .map((r) => {
        const sku = skuMap.get(r.skuId);
        const prod = sku ? prodMap.get(sku.productId) : undefined;
        const loc = locMap.get(r.locationId);
        return {
          ...r,
          partyName: partyMap.get(r.partyId)?.name ?? "",
          warehouseName: whMap.get(r.warehouseId)?.name ?? "",
          locationName: loc?.name ?? "",
          zone: loc?.zone ?? "storage",
          skuCode: sku?.code ?? "",
          skuSpec: sku?.spec ?? "",
          productName: prod?.name ?? "",
          unit: prod?.unit ?? "件",
        };
      });
  },
});

export const options = query({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const actor = await identify(ctx);
    if (!actor) return null;
    const [parties, warehouses, locations, products, skus] = await Promise.all([
      ctx.db.query("parties").collect(),
      ctx.db.query("warehouses").collect(),
      ctx.db.query("locations").collect(),
      ctx.db.query("products").collect(),
      ctx.db.query("skus").collect(),
    ]);
    const prodMap = new Map(products.map((p) => [p._id, p]));
    return {
      parties: isStoreScoped(actor)
        ? parties.filter(
            (p) => p._id === actor.partyId || p.kind === "distributor",
          )
        : parties,
      warehouses: isStoreScoped(actor)
        ? warehouses.filter((w) => w.partyId === actor.partyId)
        : warehouses,
      locations: isStoreScoped(actor)
        ? locations.filter((l) => l.partyId === actor.partyId)
        : locations,
      skus: skus.map((s) => {
        const p = prodMap.get(s.productId);
        return {
          ...s,
          productName: p?.name ?? "",
          category: p?.category ?? "",
          unit: p?.unit ?? "件",
        };
      }),
    };
  },
});
