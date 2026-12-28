import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { check } from "./core.js";
import { add, sub, sum } from "./decimal.js";
import {
  location,
  matches,
  product,
  tracking,
  unavailable,
  warehouses,
} from "./inventory.js";
import { catalog } from "./products.js";

async function forecast(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  locationId: Id<"locations">,
  onHand: string,
) {
  const inbound = await ctx.db
    .query("moves")
    .withIndex("by_to", (q) => q.eq("skuId", skuId).eq("toId", locationId))
    .collect();
  const outbound = await ctx.db
    .query("moves")
    .withIndex("by_from", (q) => q.eq("skuId", skuId).eq("fromId", locationId))
    .collect();
  const pending = (rows: Doc<"moves">[]) =>
    sum(
      rows
        .filter((m) => m.state !== "完成" && m.state !== "取消")
        .map((m) => m.demand),
    );
  return sub(add(onHand, pending(inbound)), pending(outbound));
}

type Filter = {
  warehouseId?: Id<"warehouses">;
  skuId?: Id<"skus">;
  q?: string;
};

export async function balances(
  ctx: MutationCtx,
  args: Filter,
  counting: boolean,
) {
  const options = await warehouses(ctx);
  const selected = options.filter(
    (w) => !args.warehouseId || args.warehouseId === w.warehouseId,
  );
  check(!args.warehouseId || selected.length, unavailable, "UNAVAILABLE");
  const items = args.skuId
    ? [await product(ctx, args.skuId)].filter((item) => item.kind === "stock")
    : (await catalog(ctx, "stock")).flatMap(({ skus, ...template }) =>
        skus.map((sku) => ({ ...template, ...sku })),
      );
  const rows = [];
  for (const { warehouseId, name: warehouse, code } of selected) {
    const { _id: locationId } = await location(ctx, "internal", warehouseId);
    const quants = await ctx.db
      .query("quants")
      .withIndex("by_location", (q) =>
        args.skuId
          ? q.eq("locationId", locationId).eq("skuId", args.skuId)
          : q.eq("locationId", locationId),
      )
      .collect();
    const groups = new Map<Id<"skus">, Doc<"quants">[]>();
    for (const row of quants) {
      const group = groups.get(row.skuId) ?? [];
      group.push(row);
      groups.set(row.skuId, group);
    }
    for (const item of items) {
      const group = groups.get(item.skuId) ?? [];
      const projected = counting
        ? "0"
        : await forecast(
            ctx,
            item.skuId,
            locationId,
            sum(group.map((r) => r.onHand)),
          );
      for (const row of group.length ? group : [undefined]) {
        const trace = await tracking(ctx, item.skuId, row?.trackingId);
        if (
          !matches(
            args.q,
            warehouse,
            code,
            item.name,
            item.code,
            item.spec,
            trace.trackingCode,
          )
        )
          continue;
        const onHand = row?.onHand ?? "0";
        const reserved = row?.reserved ?? "0";
        rows.push({
          ...item,
          warehouseId,
          warehouse,
          locationId,
          ...trace,
          onHand,
          balanceVersion: row?.balanceVersion ?? 0,
          reserved,
          available: sub(onHand, reserved),
          forecast: projected,
        });
      }
    }
  }
  rows.sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      a.spec.localeCompare(b.spec) ||
      a.code.localeCompare(b.code) ||
      a.warehouse.localeCompare(b.warehouse) ||
      (a.trackingCode ?? "").localeCompare(b.trackingCode ?? "") ||
      a.warehouseId.localeCompare(b.warehouseId),
  );
  return { rows, total: rows.length, warehouses: options };
}
