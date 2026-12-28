import { v } from "arcubase/values";
import { check, read } from "./lib/core.js";
import { warehouses as warehouseOptions } from "./lib/inventory.js";
import { catalog } from "./lib/products.js";

const permissions = {
  采购: "purchase.write",
  销售: "sales.write",
  调拨: "operations.execute",
} as const;

export const forForm = read(
  "options.forForm",
  null,
  {
    kind: v.union(v.literal("采购"), v.literal("销售"), v.literal("调拨")),
  },
  async (ctx, { kind }, actor) => {
    check(
      actor.permissions.includes(permissions[kind]),
      "记录不可用或无权访问",
      "UNAVAILABLE",
    );
    const transfer = kind === "调拨";
    const partners = transfer
      ? []
      : (await ctx.db.query("partners").withIndex("by_name").collect()).map(
          ({ _id, name }) => ({ partnerId: _id, name }),
        );
    const warehouses = await warehouseOptions(ctx);
    const templates = await catalog(ctx, transfer ? "stock" : undefined);
    const skus = templates.flatMap(({ skus, ...template }) =>
      skus.map((sku) => ({ ...template, ...sku })),
    );
    const missing = [];
    if (!transfer && !partners.length) missing.push("往来方");
    if (warehouses.length < (transfer ? 2 : 1))
      missing.push(transfer ? "两个不同的仓库" : "仓库");
    if (!skus.length) missing.push(transfer ? "计库存商品规格" : "商品规格");
    return { partners, warehouses, skus, missing };
  },
);
