import { v } from "arcubase/values";
import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { check } from "./errors.js";

export const productKind = v.union(
  v.literal("service"),
  v.literal("physical"),
  v.literal("stock"),
);
export const trackingMode = v.union(
  v.literal("none"),
  v.literal("lot"),
  v.literal("serial"),
);

function productFields(template: Doc<"productTemplates">) {
  const { _id: templateId, name, kind, unit, tracking } = template;
  check(kind === "stock" || tracking === "none", "仅计库存商品可设置追踪方式");
  return { templateId, name, kind, unit, tracking };
}

function skuFields({ _id: skuId, spec, code }: Doc<"skus">) {
  return { skuId, spec, code };
}

export async function loadSku(ctx: MutationCtx, skuId: Id<"skus">) {
  const sku = await ctx.db.get("skus", skuId);
  check(sku, "记录不可用或无权访问", "UNAVAILABLE");
  const template = await ctx.db.get("productTemplates", sku.templateId);
  check(template, "记录不可用或无权访问", "UNAVAILABLE");
  return { ...productFields(template), ...skuFields(sku) };
}

export async function templateDetail(
  ctx: MutationCtx,
  template: Doc<"productTemplates">,
) {
  const skus = await ctx.db
    .query("skus")
    .withIndex("by_template_spec", (q) => q.eq("templateId", template._id))
    .collect();
  return { ...productFields(template), skus: skus.map(skuFields) };
}

export async function catalog(
  ctx: MutationCtx,
  kind?: Doc<"productTemplates">["kind"],
) {
  const templates = await (
    kind
      ? ctx.db
          .query("productTemplates")
          .withIndex("by_kind_name", (q) => q.eq("kind", kind))
      : ctx.db.query("productTemplates").withIndex("by_name")
  ).collect();
  return Promise.all(
    templates.map((template) => templateDetail(ctx, template)),
  );
}
