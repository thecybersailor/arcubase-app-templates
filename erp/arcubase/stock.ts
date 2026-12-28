import { v } from "arcubase/values";
import { read } from "./lib/core.js";
import { balances } from "./lib/stock.js";

export const list = read(
  "stock.list",
  "stock.read",
  {
    warehouseId: v.optional(v.id("warehouses")),
    skuId: v.optional(v.id("skus")),
    q: v.optional(v.string()),
  },
  async (ctx, args) => {
    const result = await balances(ctx, args, false);
    return {
      ...result,
      rows: result.rows.map(({ balanceVersion, ...row }) => row),
    };
  },
);
