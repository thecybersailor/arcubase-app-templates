import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify } from "./lib/authz.js";
import { writeEndpoint } from "./lib/core.js";
import { cmp, decimal } from "./lib/decimal.js";
import { check } from "./lib/errors.js";

export const list = query({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("products.read")) return null;
    const products = await ctx.db.query("products").collect();
    const skus = await ctx.db.query("skus").collect();
    return products
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((product) => ({
        ...product,
        skus: skus
          .filter((s) => s.productId === product._id)
          .sort((a, b) => a.code.localeCompare(b.code)),
      }));
  },
});

export const createProduct = writeEndpoint(
  "products.create",
  "products.write",
  {
    name: v.string(),
    category: v.string(),
    unit: v.string(),
    skuCode: v.string(),
    spec: v.string(),
    wholesalePrice: v.string(),
    retailPrice: v.string(),
    minOrderQty: v.optional(v.string()),
  },
  async (ctx, args, actor) => {
    const name = args.name.trim();
    const category = args.category.trim() || "常规百货";
    const unit = args.unit.trim() || "件";
    const code = args.skuCode.trim().toUpperCase();
    const spec = args.spec.trim() || "标准装";
    const wholesalePrice = decimal(args.wholesalePrice);
    const retailPrice = decimal(args.retailPrice);
    const minOrderQty = decimal(args.minOrderQty ?? "1");

    check(name.length >= 2, "商品名称至少 2 个字符");
    check(code.length >= 2, "SKU 编码至少 2 个字符");
    check(cmp(wholesalePrice, "0") > 0, "批发价必须大于 0");
    check(cmp(retailPrice, "0") > 0, "零售价必须大于 0");
    check(cmp(minOrderQty, "0") > 0, "起订量必须大于 0");

    const dup = await ctx.db
      .query("skus")
      .withIndex("by_code", (q) => q.eq("code", code))
      .unique();
    check(!dup, `SKU 编码 ${code} 已存在`, "CONFLICT");

    const productId = await ctx.db.insert("products", {
      name,
      category,
      unit,
      active: true,
      createdBy: actor.memberId,
      createdAt: Date.now(),
    });
    const skuId = await ctx.db.insert("skus", {
      productId,
      code,
      spec,
      wholesalePrice,
      retailPrice,
      minOrderQty,
      active: true,
    });
    return { productId, skuId };
  },
);

export const addSku = writeEndpoint(
  "products.addSku",
  "products.write",
  {
    productId: v.id("products"),
    code: v.string(),
    spec: v.string(),
    wholesalePrice: v.string(),
    retailPrice: v.string(),
    minOrderQty: v.optional(v.string()),
  },
  async (ctx, args) => {
    const product = await ctx.db.get("products", args.productId);
    check(product, "商品不存在");
    const code = args.code.trim().toUpperCase();
    const spec = args.spec.trim();
    const wholesalePrice = decimal(args.wholesalePrice);
    const retailPrice = decimal(args.retailPrice);
    const minOrderQty = decimal(args.minOrderQty ?? "1");
    check(code.length >= 2 && spec.length >= 1, "请填写 SKU 编码与规格");
    check(cmp(wholesalePrice, "0") > 0 && cmp(retailPrice, "0") > 0, "价格必须大于 0");
    check(cmp(minOrderQty, "0") > 0, "起订量必须大于 0");
    const dup = await ctx.db
      .query("skus")
      .withIndex("by_code", (q) => q.eq("code", code))
      .unique();
    check(!dup, `SKU 编码 ${code} 已存在`, "CONFLICT");
    const skuId = await ctx.db.insert("skus", {
      productId: args.productId,
      code,
      spec,
      wholesalePrice,
      retailPrice,
      minOrderQty,
      active: true,
    });
    return { skuId };
  },
);

export const updatePrices = writeEndpoint(
  "products.updatePrices",
  "products.write",
  {
    skuId: v.id("skus"),
    wholesalePrice: v.string(),
    retailPrice: v.string(),
    minOrderQty: v.string(),
  },
  async (ctx, args) => {
    const sku = await ctx.db.get("skus", args.skuId);
    check(sku, "SKU 不存在");
    const wholesalePrice = decimal(args.wholesalePrice);
    const retailPrice = decimal(args.retailPrice);
    const minOrderQty = decimal(args.minOrderQty);
    check(cmp(wholesalePrice, "0") > 0 && cmp(retailPrice, "0") > 0, "价格必须大于 0");
    check(cmp(minOrderQty, "0") > 0, "起订量必须大于 0");
    await ctx.db.patch("skus", sku._id, { wholesalePrice, retailPrice, minOrderQty });
    return { skuId: sku._id };
  },
);
