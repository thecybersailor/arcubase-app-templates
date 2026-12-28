import { v } from "arcubase/values";
import { check, nextNo, read, write } from "./lib/core.js";
import { matches } from "./lib/inventory.js";
import {
  catalog,
  productKind,
  templateDetail,
  trackingMode,
} from "./lib/products.js";

export const list = read(
  "products.list",
  "product.read",
  {
    q: v.optional(v.string()),
    kind: v.optional(productKind),
  },
  async (ctx, args) => {
    const templates = await catalog(ctx, args.kind);
    const rows = templates
      .filter(
        ({ name, skus }) =>
          matches(args.q, name) ||
          skus.some(({ spec, code }) => matches(args.q, spec, code)),
      )
      .map(({ skus, ...template }) => ({
        ...template,
        skus: skus.map(({ spec, code }) => ({ spec, code })),
      }));
    return { rows, total: rows.length };
  },
);

export const get = read(
  "products.get",
  "product.read",
  {
    templateId: v.id("productTemplates"),
  },
  async (ctx, { templateId }) => {
    const template = await ctx.db.get("productTemplates", templateId);
    check(template, "记录不可用或无权访问", "UNAVAILABLE");
    return templateDetail(ctx, template);
  },
);

export const create = write(
  "products.create",
  "product.create",
  {
    name: v.string(),
    kind: productKind,
    unit: v.string(),
    tracking: trackingMode,
    specs: v.array(v.string()),
  },
  async (ctx, args, actor) => {
    const name = args.name.trim();
    const unit = args.unit.trim();
    const { kind, tracking } = args;
    check(name, "请填写商品名称");
    check(unit, "请填写商品单位");
    check(
      kind === "stock" || tracking === "none",
      "仅计库存商品可设置追踪方式",
    );
    const specs = args.specs.map((spec) => spec.trim());
    check(specs.every(Boolean), "规格不能为空");
    check(new Set(specs).size === specs.length, "商品规格重复");
    if (!specs.length) specs.push("");

    const templateId = await ctx.db.insert("productTemplates", {
      name,
      unit,
      kind,
      tracking,
      createdBy: actor.memberId,
    });
    const skuIds = [];
    for (const spec of specs) {
      const existing = await ctx.db
        .query("skus")
        .withIndex("by_template_spec", (q) =>
          q.eq("templateId", templateId).eq("spec", spec),
        )
        .unique();
      if (existing) throw new Error("商品规格重复");
      const code = await nextNo(ctx, "product", "SKU");
      const duplicate = await ctx.db
        .query("skus")
        .withIndex("by_code", (q) => q.eq("code", code))
        .unique();
      if (duplicate) throw new Error("商品编码重复");
      skuIds.push(await ctx.db.insert("skus", { templateId, spec, code }));
    }
    return { templateId, skuIds };
  },
);
