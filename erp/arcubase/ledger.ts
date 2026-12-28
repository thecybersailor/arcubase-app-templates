import { v } from "arcubase/values";
import type { Doc, Id } from "./_generated/dataModel.js";
import type { MutationCtx } from "./_generated/server.js";
import { check, read } from "./lib/core.js";
import {
  checkDetail,
  created,
  location,
  matches,
  product,
  tracking,
  unavailable,
  warehouses,
} from "./lib/inventory.js";

async function completed(
  ctx: MutationCtx,
  warehouseId?: Id<"warehouses">,
  skuId?: Id<"skus">,
  trackingId?: Id<"trackingNumbers">,
) {
  if (warehouseId) {
    const place = await location(ctx, "internal", warehouseId);
    const source = await ctx.db
      .query("moveDetails")
      .withIndex("by_source", (q) =>
        q.eq("phase", "完成").eq("fromId", place._id),
      )
      .collect();
    const dest = await ctx.db
      .query("moveDetails")
      .withIndex("by_dest", (q) => q.eq("phase", "完成").eq("toId", place._id))
      .collect();
    return [...new Map([...source, ...dest].map((d) => [d._id, d])).values()];
  }
  if (skuId) {
    return ctx.db
      .query("moveDetails")
      .withIndex("by_trace", (q) =>
        trackingId
          ? q
              .eq("phase", "完成")
              .eq("skuId", skuId)
              .eq("trackingId", trackingId)
          : q.eq("phase", "完成").eq("skuId", skuId),
      )
      .collect();
  }
  return ctx.db
    .query("moveDetails")
    .withIndex("by_done", (q) => q.eq("phase", "完成"))
    .collect();
}

async function sourceDocument(
  ctx: MutationCtx,
  move: Doc<"moves">,
  detail: Doc<"moveDetails">,
) {
  if (move.pickingId) {
    const picking = await ctx.db.get("pickings", move.pickingId);
    check(
      picking &&
        !move.adjustmentId &&
        picking.status === "已完成" &&
        picking.fromId === move.fromId &&
        picking.toId === move.toId,
      unavailable,
    );
    return { pickingId: picking._id, no: picking.no, kind: picking.kind };
  }
  const adjustment =
    move.adjustmentId && (await ctx.db.get("adjustments", move.adjustmentId));
  check(
    adjustment &&
      !move.orderLineId &&
      adjustment.skuId === move.skuId &&
      adjustment.trackingId === detail.trackingId &&
      (adjustment.locationId === move.fromId ||
        adjustment.locationId === move.toId),
    unavailable,
  );
  return {
    adjustmentId: adjustment._id,
    no: adjustment.no,
    kind: "盘点调整" as const,
  };
}

export const list = read(
  "ledger.list",
  "ledger.read",
  {
    warehouseId: v.optional(v.id("warehouses")),
    skuId: v.optional(v.id("skus")),
    trackingId: v.optional(v.id("trackingNumbers")),
    q: v.optional(v.string()),
  },
  async (ctx, args) => {
    const { warehouseId, trackingId } = args;
    const number =
      trackingId && (await ctx.db.get("trackingNumbers", trackingId));
    check(
      !trackingId || (number && (!args.skuId || number.skuId === args.skuId)),
      unavailable,
      "UNAVAILABLE",
    );
    const skuId = args.skuId ?? number?.skuId;
    if (skuId)
      check(await ctx.db.get("skus", skuId), unavailable, "UNAVAILABLE");
    const all = await completed(ctx, warehouseId, skuId, trackingId);
    const options = await warehouses(ctx);
    const names = new Map(options.map((w) => [w.warehouseId, w.name]));
    const rows = [];
    for (const detail of all.sort(
      (a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0) || created(b, a),
    )) {
      if (
        (skuId && detail.skuId !== skuId) ||
        (trackingId && detail.trackingId !== trackingId)
      )
        continue;
      const { _id: detailId, moveId, fromId, toId, qty, doneAt } = detail;
      const move = await ctx.db.get("moves", moveId);
      check(move && move.state === "完成" && doneAt !== undefined, unavailable);
      checkDetail(move, detail);
      const document = await sourceDocument(ctx, move, detail);
      const { kind: productKind, ...item } = await product(ctx, detail.skuId);
      const trace = await tracking(ctx, detail.skuId, detail.trackingId);
      if (
        !matches(
          args.q,
          document.no,
          item.name,
          item.spec,
          item.code,
          trace.trackingCode,
        )
      )
        continue;
      const source = await ctx.db.get("locations", fromId);
      const dest = await ctx.db.get("locations", toId);
      check(source && dest, unavailable);
      rows.push({
        ...document,
        ...item,
        productKind,
        ...trace,
        detailId,
        moveId,
        qty,
        doneAt,
        fromId,
        toId,
        from: source.warehouseId
          ? (names.get(source.warehouseId) ?? source.name)
          : source.name,
        to: dest.warehouseId
          ? (names.get(dest.warehouseId) ?? dest.name)
          : dest.name,
      });
    }
    return { rows, total: rows.length, warehouses: options };
  },
);
