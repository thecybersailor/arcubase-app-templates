import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { id, nextNo, notify, text, type Actor, type Payload } from "./core.js";
import { check } from "./errors.js";
import { add, cmp, decimal, div, mul, sub, sum } from "./decimal.js";

type Materials = {
  reworkOf?: string;
  baseQty: string;
  lines: Doc<"bomLines">[];
};
export function materials(order: Doc<"workOrders">): Materials {
  return order.bomSnapshot
    ? JSON.parse(order.bomSnapshot)
    : { baseQty: "1", lines: [] };
}
function required(line: Doc<"bomLines">, qty: string, baseQty: string) {
  return div(mul(mul(qty, line.qtyPer), add("1", line.scrapRate)), baseQty);
}

const directions = {
  purchaseIn: "in",
  finishedIn: "in",
  returnIn: "in",
  otherIn: "in",
  outsourceReceive: "in",
  pickOut: "out",
  supplementOut: "out",
  salesOut: "out",
  otherOut: "out",
  backflushOut: "out",
  outsourceSend: "out",
} as const satisfies Record<Doc<"stockDocs">["bizType"], "in" | "out">;

async function checkIssue(
  ctx: MutationCtx,
  order: Doc<"workOrders">,
  itemId: Id<"items">,
  qty: string,
  bizType: string,
) {
  check(order.status === "running", "工单尚未开始或已经结束");
  const { lines, baseQty } = materials(order);
  const picks = lines.filter(
    (l) => l.issueMethod === "pick" && l.componentItemId === itemId,
  );
  check(picks.length, "请按工单用料清单领料，自动扣料项无需领料");
  const quota = sum(picks.map((l) => required(l, order.planQty, baseQty)));
  const docs = await ctx.db
    .query("stockDocs")
    .withIndex("by_workorder", (q) => q.eq("workOrderId", order._id))
    .collect();
  let net = "0";
  for (const d of docs) {
    if (
      d.status !== "posted" ||
      !["pickOut", "returnIn", "supplementOut"].includes(d.bizType)
    )
      continue;
    const entries = await ctx.db
      .query("stockDocLines")
      .withIndex("by_doc_pos", (q) => q.eq("docId", d._id))
      .collect();
    for (const l of entries)
      if (l.itemId === itemId) net = (d.kind === "out" ? add : sub)(net, l.qty);
  }
  if (bizType === "returnIn") check(cmp(qty, net) <= 0, "退料数量超过已领数量");
  if (bizType === "pickOut")
    check(cmp(add(net, qty), quota) <= 0, "领料超过定额，请办理补料");
}

export async function postStock(
  ctx: MutationCtx,
  actor: Actor,
  p: Payload,
): Promise<Id<"stockDocs">> {
  const code = text(p, "bizType");
  check(Object.hasOwn(directions, code), "无效的库存业务类型");
  const bizType = code as keyof typeof directions;
  const kind = directions[bizType];
  const warehouseId = await id(ctx, "warehouses", p.warehouseId);
  const itemId = await id(ctx, "items", p.itemId);
  const item = await ctx.db.get("items", itemId);
  check(
    item?.active && (await ctx.db.get("warehouses", warehouseId)),
    "物料或仓库不可用",
  );
  const qty = decimal(text(p, "qty"));
  check(cmp(qty, "0") > 0, "过账数量必须大于零");
  const workOrderId = p.workOrderId
    ? await id(ctx, "workOrders", p.workOrderId)
    : undefined;
  const reportLogId = p.reportLogId
    ? await id(ctx, "reportLogs", p.reportLogId)
    : undefined;
  const order = workOrderId && (await ctx.db.get("workOrders", workOrderId));
  if (workOrderId) check(order);
  if (["pickOut", "returnIn", "supplementOut"].includes(bizType)) {
    check(order, "请先选择工单");
    await checkIssue(ctx, order, itemId, qty, bizType);
  }
  const salesLine =
    bizType === "salesOut"
      ? await ctx.db.get(
          "salesOrderLines",
          await id(ctx, "salesOrderLines", p.salesOrderLineId),
        )
      : undefined;
  const sale =
    salesLine && (await ctx.db.get("salesOrders", salesLine.salesOrderId));
  if (bizType === "salesOut") {
    check(salesLine && sale, "请选择销售订单明细");
    check(
      sale.status === "confirmed" || sale.status === "inProduction",
      "销售订单不可出库",
    );
    check(salesLine.itemId === itemId, "出库物料与销售明细不一致");
    check(
      cmp(qty, sub(salesLine.qty, salesLine.deliveredQty)) <= 0,
      "出库数量超过待交付数量",
    );
  }
  const prev = await ctx.db
    .query("stockBalances")
    .withIndex("by_item_wh", (q) =>
      q.eq("itemId", itemId).eq("warehouseId", warehouseId),
    )
    .unique();
  const balanceAfter = (kind === "in" ? add : sub)(prev?.onHand ?? "0", qty);
  check(
    cmp(balanceAfter, prev?.reserved ?? "0") >= 0,
    item.name + " 可用库存不足",
  );
  const now = Date.now();
  const docId = await ctx.db.insert("stockDocs", {
    no: await nextNo(ctx, kind === "in" ? "RK" : "CK"),
    kind,
    bizType,
    warehouseId,
    workOrderId,
    reportLogId,
    status: "posted",
    postedAt: now,
    createdAt: now,
    createdBy: actor.id,
  });
  const docLineId = await ctx.db.insert("stockDocLines", {
    docId,
    salesOrderLineId: salesLine?._id,
    position: 1,
    itemId,
    qty,
  });
  await ctx.db.insert("stockLedger", {
    itemId,
    warehouseId,
    docId,
    docLineId,
    direction: kind,
    qty,
    balanceAfter,
    occurredAt: now,
  });
  if (prev)
    await ctx.db.patch("stockBalances", prev._id, {
      onHand: balanceAfter,
      version: prev.version + 1,
    });
  else
    await ctx.db.insert("stockBalances", {
      itemId,
      warehouseId,
      onHand: balanceAfter,
      reserved: "0",
      version: 1,
    });
  if (salesLine && sale) {
    const deliveredQty = add(salesLine.deliveredQty, qty);
    await ctx.db.patch("salesOrderLines", salesLine._id, { deliveredQty });
    if (cmp(deliveredQty, salesLine.qty) === 0) {
      const lines = await ctx.db
        .query("salesOrderLines")
        .withIndex("by_order_pos", (q) => q.eq("salesOrderId", sale._id))
        .collect();
      if (lines.every((line) => cmp(line.deliveredQty, line.qty) === 0))
        await ctx.db.patch("salesOrders", sale._id, {
          status: "done",
          version: sale.version + 1,
        });
    }
  }
  if (kind === "out" && cmp(balanceAfter, item.safetyStock) < 0)
    await notify(
      ctx,
      actor.id,
      item.name + " 已低于安全库存，剩余 " + balanceAfter + item.unit,
    );
  return docId;
}

export async function recordOutput(
  ctx: MutationCtx,
  actor: Actor,
  order: Doc<"workOrders">,
  operation: Doc<"workOrderOperations">,
  reportLogId: Id<"reportLogs">,
  good: string,
  bad: string,
  final: boolean,
  settings: Doc<"settings">,
) {
  const ref = { workOrderId: order._id, reportLogId };
  if (settings.backflushOnReport && !operation.isOutsource) {
    const { lines, baseQty } = materials(order);
    for (const line of lines) {
      if (
        line.issueMethod !== "backflush" ||
        (line.operationSeq === undefined
          ? !!operation.prevOperationId
          : line.operationSeq !== operation.seq)
      )
        continue;
      const material = await ctx.db.get("items", line.componentItemId);
      check(material?.defaultWarehouseId, "请先配置投料仓库");
      // Round the running requirement so partial reports consume the same total as one report.
      const before = add(operation.goodQty, operation.defectQty);
      const after = add(before, add(good, bad));
      const base = mul(baseQty, operation.reportRatio);
      const qty = sub(
        required(line, after, base),
        required(line, before, base),
      );
      if (qty === "0") continue;
      await postStock(ctx, actor, {
        ...ref,
        bizType: "backflushOut",
        itemId: material._id,
        warehouseId: material.defaultWarehouseId,
        qty,
      });
    }
  }
  if (final && cmp(good, "0") > 0 && !materials(order).reworkOf) {
    const item = await ctx.db.get("items", order.itemId);
    check(item);
    const warehouseId =
      (item.kind === "finished"
        ? settings.finishedGoodsWarehouseId
        : undefined) ?? item.defaultWarehouseId;
    check(warehouseId, "请先配置完工仓库");
    await postStock(ctx, actor, {
      ...ref,
      bizType: "finishedIn",
      itemId: order.itemId,
      warehouseId,
      qty: good,
    });
  }
}

export async function reverseStock(
  ctx: MutationCtx,
  actor: Actor,
  original: Id<"reportLogs">,
  reversal: Id<"reportLogs">,
) {
  const docs = await ctx.db
    .query("stockDocs")
    .withIndex("by_report", (q) => q.eq("reportLogId", original))
    .collect();
  for (const d of docs) {
    check(d.status === "posted", "库存单已冲销");
    const rows = await ctx.db
      .query("stockDocLines")
      .withIndex("by_doc_pos", (q) => q.eq("docId", d._id))
      .collect();
    for (const l of rows)
      await postStock(ctx, actor, {
        warehouseId: d.warehouseId,
        itemId: l.itemId,
        qty: l.qty,
        bizType: d.kind === "in" ? "otherOut" : "otherIn",
        workOrderId: d.workOrderId,
        reportLogId: reversal,
      });
    await ctx.db.patch("stockDocs", d._id, { status: "reversed" });
  }
}
