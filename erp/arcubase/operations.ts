import { v } from "arcubase/values";
import type { Doc, Id } from "./_generated/dataModel.js";
import type { MutationCtx } from "./_generated/server.js";
import { check, read, write } from "./lib/core.js";
import { sum } from "./lib/decimal.js";
import { returnable } from "./lib/fulfillment.js";
import {
  checkDetail,
  created,
  demand,
  details,
  location,
  matches,
  product,
  sourceQuants,
  tracking,
  unavailable,
} from "./lib/inventory.js";
import {
  createPicking,
  current,
  loadPicking,
  reference,
} from "./lib/picking.js";
import { complete } from "./lib/posting.js";
import { allocate } from "./lib/reservation.js";

type Picking = Doc<"pickings">;
type Data = Awaited<ReturnType<typeof loadPicking>>;

async function placeName(ctx: MutationCtx, place: Doc<"locations">) {
  if (!place.warehouseId) return place.name;
  const warehouse = await ctx.db.get("warehouses", place.warehouseId);
  check(warehouse, unavailable);
  return warehouse.name;
}

async function header(
  ctx: MutationCtx,
  picking: Picking,
  { from, to, parent, order, lines }: Data,
) {
  return {
    ...reference(picking),
    fromId: from._id,
    toId: to._id,
    from: await placeName(ctx, from),
    to: await placeName(ctx, to),
    sourceNo: parent?.no ?? order?.no ?? "",
    lineCount: lines.length,
    createdAt: picking.createdAt,
  };
}

async function lineData(
  ctx: MutationCtx,
  picking: Picking,
  { move, item }: Data["lines"][number],
) {
  const done = picking.status === "已完成";
  const records = await details(ctx, move._id, done ? "完成" : "预占");
  for (const detail of records) checkDetail(move, detail);
  const qty = sum(records.map((d) => d.qty));
  const { kind: productKind, ...sku } = item;
  return {
    records,
    line: {
      ...sku,
      productKind,
      moveId: move._id,
      position: move.position,
      state: move.state,
      demand: move.demand,
      reserved: done ? "0" : qty,
      actual: done ? qty : "0",
    },
  };
}

export const list = read(
  "operations.list",
  "operations.read",
  {
    q: v.optional(v.string()),
    kind: v.optional(
      v.union(
        v.literal("收货"),
        v.literal("发货"),
        v.literal("内部调拨"),
        v.literal("采购退货"),
        v.literal("客户退货"),
        v.literal("欠单"),
      ),
    ),
    status: v.optional(
      v.union(v.literal("等待"), v.literal("就绪"), v.literal("已完成")),
    ),
  },
  async (ctx, { q, kind, status }) => {
    const all = await ctx.db
      .query("pickings")
      .withIndex("by_time")
      .order("desc")
      .collect();
    const stats = { all: all.length, waiting: 0, ready: 0, done: 0 };
    for (const row of all) {
      if (row.status === "等待") stats.waiting++;
      else if (row.status === "就绪") stats.ready++;
      else stats.done++;
    }
    const candidates = status
      ? await ctx.db
          .query("pickings")
          .withIndex("by_status_time", (ix) => ix.eq("status", status))
          .order("desc")
          .collect()
      : kind && kind !== "欠单"
        ? await ctx.db
            .query("pickings")
            .withIndex("by_kind_time", (ix) => ix.eq("kind", kind))
            .order("desc")
            .collect()
        : all;
    const rows = [];
    for (const picking of candidates.sort(
      (a, b) => b.createdAt - a.createdAt || created(b, a),
    )) {
      if (
        kind === "欠单"
          ? picking.relation !== kind
          : kind && picking.kind !== kind
      )
        continue;
      const data = await loadPicking(ctx, picking);
      const summary = await header(ctx, picking, data);
      if (
        !matches(q, picking.no, summary.sourceNo, data.order?.no) &&
        !data.lines.some(({ item }) =>
          matches(q, item.name, item.code, item.spec),
        )
      )
        continue;
      const lines = [];
      for (const item of data.lines)
        lines.push((await lineData(ctx, picking, item)).line);
      rows.push({ ...summary, lines });
    }
    return { rows, total: rows.length, stats };
  },
);

type Trace = { trackingId?: Id<"trackingNumbers">; trackingCode?: string };
type Detail = Trace & {
  detailId?: Id<"moveDetails">;
  qty: string;
  returnable: string;
};
type Balance = Trace & {
  skuId: Id<"skus">;
  onHand: string;
  balanceVersion: number;
};

export const get = read(
  "operations.get",
  "operations.read",
  { pickingId: v.id("pickings") },
  async (ctx, { pickingId }) => {
    const picking = await current(ctx, pickingId);
    const data = await loadPicking(ctx, picking);
    const children = await ctx.db
      .query("pickings")
      .withIndex("by_parent", (q) => q.eq("parentId", pickingId))
      .collect();
    const lines = [];
    const balances: Balance[] = [];
    const seen = new Set<Id<"skus">>();
    const done = picking.status === "已完成";
    const allowReturn =
      done && (picking.kind === "收货" || picking.kind === "发货");
    for (const entry of data.lines) {
      const { line, records } = await lineData(ctx, picking, entry);
      const { skuId } = line;
      const values: Detail[] = [];
      if (!done && entry.move.originDetailId) {
        const source = await ctx.db.get(
          "moveDetails",
          entry.move.originDetailId,
        );
        check(
          source &&
            source.phase === "完成" &&
            source.moveId === entry.move.originMoveId &&
            source.skuId === skuId,
          unavailable,
        );
        values.push({
          ...(await tracking(ctx, skuId, source.trackingId)),
          qty: line.demand,
          returnable: "0",
        });
      } else {
        for (const detail of records) {
          values.push({
            detailId: detail._id,
            ...(await tracking(ctx, skuId, detail.trackingId)),
            qty: detail.qty,
            returnable: allowReturn ? await returnable(ctx, detail) : "0",
          });
        }
        if (!done && !values.length) {
          values.push({
            qty:
              line.state === "无需预占" && line.tracking !== "serial"
                ? line.demand
                : "0",
            returnable: "0",
          });
        }
      }
      lines.push({ ...line, details: values });
      if (
        data.from.kind === "internal" &&
        line.productKind === "stock" &&
        !seen.has(skuId)
      ) {
        seen.add(skuId);
        const rows = await sourceQuants(ctx, skuId, picking.fromId);
        for (const row of rows) {
          balances.push({
            skuId,
            ...(await tracking(ctx, skuId, row.trackingId)),
            onHand: row.onHand,
            balanceVersion: row.balanceVersion,
          });
        }
        if (!rows.length)
          balances.push({ skuId, onHand: "0", balanceVersion: 0 });
      }
    }
    return {
      ...(await header(ctx, picking, data)),
      lines,
      balances,
      offset: picking.offset,
      doneAt: picking.doneAt,
      parent: data.parent ? reference(data.parent) : null,
      children: children.sort(created).map(reference),
    };
  },
);

const target = { pickingId: v.id("pickings"), expectedVersion: v.float64() };

export const reserve = write(
  "operations.reserve",
  "operations.execute",
  target,
  async (ctx, args) => {
    const picking = await current(ctx, args.pickingId, args.expectedVersion);
    check(
      picking.status !== "已完成" &&
        (picking.kind === "发货" || picking.kind === "内部调拨"),
      "仅待验证的发货和内部调拨可检查预占",
    );
    await loadPicking(ctx, picking);
    return allocate(ctx, picking);
  },
);

export const validate = write(
  "operations.validate",
  "operations.execute",
  {
    ...target,
    lines: v.array(
      v.object({
        moveId: v.id("moves"),
        details: v.array(
          v.object({ trackingCode: v.optional(v.string()), qty: v.string() }),
        ),
      }),
    ),
    balances: v.array(
      v.object({
        skuId: v.id("skus"),
        trackingCode: v.optional(v.string()),
        balanceVersion: v.float64(),
      }),
    ),
    remainder: v.optional(v.union(v.literal("create"), v.literal("cancel"))),
  },
  async (ctx, args, actor) => {
    const picking = await current(ctx, args.pickingId, args.expectedVersion);
    check(
      picking.status !== "已完成" && picking.relation !== "退货",
      "请选择待验证的收货、发货或内部调拨",
    );
    return complete(
      ctx,
      actor.memberId,
      picking,
      await loadPicking(ctx, picking),
      args,
    );
  },
);

export const transfer = write(
  "operations.transfer",
  "operations.execute",
  {
    fromWarehouseId: v.id("warehouses"),
    toWarehouseId: v.id("warehouses"),
    skuId: v.id("skus"),
    qty: v.string(),
  },
  async (ctx, args) => {
    check(args.fromWarehouseId !== args.toWarehouseId, "请选择两个不同的仓库");
    const from = await location(ctx, "internal", args.fromWarehouseId);
    const to = await location(ctx, "internal", args.toWarehouseId);
    const item = await product(ctx, args.skuId);
    check(item.kind === "stock", "仅计库存商品可内部调拨");
    const picking = await createPicking(
      ctx,
      {
        kind: "内部调拨",
        relation: "首次",
        fromId: from._id,
        toId: to._id,
      },
      [{ item, position: 0, demand: demand(item, args.qty) }],
    );
    return reference(picking);
  },
);
