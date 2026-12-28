import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { add, cmp, max, min, sub, sum } from "./decimal.js";
import {
  created,
  details,
  moves,
  nextVersion,
  quant,
  sourceQuants,
} from "./inventory.js";

type Move = Doc<"moves">;
type Picking = Doc<"pickings">;

function stateFor(move: Move, reserved: string): Move["state"] {
  if (move.state === "无需预占") return move.state;
  if (!cmp(reserved, "0")) return "等待";
  return cmp(reserved, move.demand) < 0 ? "部分预占" : "全部预占";
}

function statusFor(states: Move["state"][]): Picking["status"] {
  return states.some((s) => s !== "等待") ? "就绪" : "等待";
}

export async function allocate(
  ctx: MutationCtx,
  picking: Picking,
  initial = false,
) {
  const lines = [];
  let changed = false;
  for (const move of await moves(ctx, picking._id)) {
    const existing = await details(ctx, move._id, "预占");
    let reserved = sum(existing.map((d) => d.qty));
    let shortage = sub(move.demand, reserved);
    if (move.state !== "无需预占" && cmp(shortage, "0") > 0) {
      const origin =
        move.originDetailId &&
        (await ctx.db.get("moveDetails", move.originDetailId));
      if (move.originDetailId && !origin) throw Error("反向移动缺少来源明细");
      for (const row of await sourceQuants(ctx, move.skuId, move.fromId)) {
        if (origin && origin.trackingId !== row.trackingId) continue;
        const qty = min(shortage, sub(row.onHand, row.reserved));
        if (cmp(qty, "0") <= 0) continue;
        const old = existing.find((d) => d.trackingId === row.trackingId);
        if (old) {
          await ctx.db.patch("moveDetails", old._id, {
            qty: add(old.qty, qty),
          });
        } else {
          await ctx.db.insert("moveDetails", {
            moveId: move._id,
            skuId: move.skuId,
            fromId: move.fromId,
            toId: move.toId,
            trackingId: row.trackingId,
            qty,
            phase: "预占",
          });
        }
        await ctx.db.patch("quants", row._id, {
          reserved: add(row.reserved, qty),
        });
        changed = true;
        reserved = add(reserved, qty);
        shortage = sub(shortage, qty);
        if (!cmp(shortage, "0")) break;
      }
    }
    const state = stateFor(move, reserved);
    if (move.state !== state) {
      await ctx.db.patch("moves", move._id, { state });
      changed = true;
    }
    lines.push({
      moveId: move._id,
      state,
      reserved,
      shortage: state === "无需预占" ? "0" : shortage,
    });
  }
  const status = statusFor(lines.map((line) => line.state));
  const version =
    !initial && (changed || status !== picking.status)
      ? nextVersion(picking.version)
      : picking.version;
  if (status !== picking.status || version !== picking.version) {
    await ctx.db.patch("pickings", picking._id, { status, version });
  }
  return { pickingId: picking._id, no: picking.no, status, version, lines };
}

export async function release(ctx: MutationCtx, move: Move) {
  for (const detail of await details(ctx, move._id, "预占")) {
    const row = await quant(ctx, move.skuId, move.fromId, detail.trackingId);
    if (!row || cmp(row.reserved, detail.qty) < 0)
      throw Error("预占与结存不一致");
    await ctx.db.patch("quants", row._id, {
      reserved: sub(row.reserved, detail.qty),
    });
    await ctx.db.delete("moveDetails", detail._id);
  }
}

export async function reconcile(ctx: MutationCtx, reduced: Doc<"quants">[]) {
  const affected = new Map<Id<"pickings">, Picking>();
  for (const row of reduced) {
    const limit = max("0", row.onHand);
    if (cmp(row.reserved, limit) <= 0) continue;
    const allocations = await ctx.db
      .query("moveDetails")
      .withIndex("by_allocation", (q) =>
        q
          .eq("skuId", row.skuId)
          .eq("fromId", row.locationId)
          .eq("trackingId", row.trackingId)
          .eq("phase", "预占"),
      )
      .collect();
    const entries = [];
    for (const detail of allocations) {
      const move = await ctx.db.get("moves", detail.moveId);
      const picking =
        move?.pickingId && (await ctx.db.get("pickings", move.pickingId));
      if (!move || !picking || picking.status === "已完成")
        throw Error("预占缺少待验作业");
      entries.push({ detail, move, picking });
    }
    entries.sort(
      (a, b) =>
        a.picking.createdAt - b.picking.createdAt ||
        created(a.picking, b.picking) ||
        a.move.position - b.move.position ||
        created(a.detail, b.detail),
    );
    let left = limit;
    for (const { detail, picking } of entries) {
      const qty = min(detail.qty, left);
      left = sub(left, qty);
      if (!cmp(qty, detail.qty)) continue;
      if (!cmp(qty, "0")) await ctx.db.delete("moveDetails", detail._id);
      else await ctx.db.patch("moveDetails", detail._id, { qty });
      affected.set(picking._id, picking);
    }
    if (cmp(sum(allocations.map((d) => d.qty)), row.reserved))
      throw Error("预占明细合计与结存不一致");
    await ctx.db.patch("quants", row._id, { reserved: limit });
  }
  for (const picking of affected.values()) {
    const states: Move["state"][] = [];
    for (const move of await moves(ctx, picking._id)) {
      const reserved = sum(
        (await details(ctx, move._id, "预占")).map((d) => d.qty),
      );
      const state = stateFor(move, reserved);
      if (state !== move.state)
        await ctx.db.patch("moves", move._id, { state });
      states.push(state);
    }
    await ctx.db.patch("pickings", picking._id, {
      status: statusFor(states),
      version: nextVersion(picking.version),
    });
  }
}
