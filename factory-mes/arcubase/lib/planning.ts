import {
  approve,
  registerHandlers,
  start,
  step,
} from "@arcubase-packages/workflow";
import { components } from "../_generated/api.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { type Payload, type Actor, id, nextNo, num, text } from "./core.js";
import { decimal, add, sub, mul, div, cmp, max } from "./decimal.js";
import { check } from "./errors.js";
import { createOrder, operations, transition } from "./workOrders.js";
import { materials, postStock } from "./materials.js";
import { calculate, place, type Supply } from "./planning-engine.js";

function positive(p: Payload) {
  const value = decimal(text(p, "qty"));
  check(cmp(value, "0") > 0, "数量应大于零");
  return value;
}

async function sale(ctx: MutationCtx, actor: Actor, p: Payload) {
  const customerId = await id(ctx, "partners", p.customerId);
  check(
    (await ctx.db.get("partners", customerId))?.kind === "customer",
    "请选择客户",
  );
  const dueDate = num(p, "dueDate"),
    priority = num(p, "priority");
  check(
    Number.isInteger(priority) && priority >= 1 && priority <= 10,
    "优先级应为 1 至 10 的整数",
  );
  check(
    Number.isSafeInteger(dueDate) && dueDate > 0 && dueDate < 8640000000000000,
    "交期无效",
  );
  const lines = Array.isArray(p.lines) ? p.lines : [p];
  check(lines.length > 0 && lines.length <= 100, "请填写 1 至 100 行产品明细");
  const salesOrderId = await ctx.db.insert("salesOrders", {
    no: await nextNo(ctx, "S"),
    customerId,
    priority,
    dueDate,
    orderDate: Date.now(),
    status: "confirmed",
    createdBy: actor.id,
    version: 1,
  });
  for (const [i, line] of lines.entries()) {
    check(line && typeof line === "object", "销售明细无效");
    const itemId = await id(ctx, "items", line.itemId);
    check((await ctx.db.get("items", itemId))?.active, "产品已停用或不存在");
    await ctx.db.insert("salesOrderLines", {
      salesOrderId,
      itemId,
      dueDate,
      position: i + 1,
      qty: positive(line),
      deliveredQty: "0",
    });
  }
  return { id: salesOrderId };
}

async function mrp(ctx: MutationCtx, actor: Actor, p: Payload) {
  check(
    Array.isArray(p.salesOrderLineIds) &&
      p.salesOrderLineIds.length &&
      p.salesOrderLineIds.length <= 100,
    "请选择 1 至 100 行订单",
  );
  const selected = new Set<Id<"salesOrderLines">>();
  for (const key of p.salesOrderLineIds)
    selected.add(await id(ctx, "salesOrderLines", key));
  const rules = {
    inTransit: p.inTransit !== false,
    inProcess: p.inProcess !== false,
    safety: p.safety !== false,
  };
  const items = (await ctx.db.query("items").collect()).filter((i) => i.active);
  const supply = new Map<string, Supply>();
  for (const i of items)
    supply.set(i._id, {
      kind: i.supplyType,
      onHand: "0",
      safetyStock: i.safetyStock,
      projected: rules.safety ? sub("0", i.safetyStock) : "0",
      baseQty: "1",
      parts: [],
    });
  function adjust(itemId: string, qty: string) {
    const item = supply.get(itemId);
    if (item) item.projected = add(item.projected, qty);
  }
  const external = new Set(
    (await ctx.db.query("warehouses").collect())
      .filter((w) => w.kind === "outsource")
      .map((w) => w._id),
  );
  for (const b of await ctx.db.query("stockBalances").collect()) {
    if (external.has(b.warehouseId)) continue;
    const item = supply.get(b.itemId);
    if (item) item.onHand = add(item.onHand, b.onHand);
    adjust(b.itemId, sub(b.onHand, b.reserved));
  }
  const boms = new Map(
    (await ctx.db.query("boms").collect())
      .filter((b) => b.active)
      .map((b) => [b._id, b]),
  );
  for (const line of (await ctx.db.query("bomLines").collect()).sort(
    (a, b) => a.position - b.position,
  )) {
    const bom = boms.get(line.bomId);
    const item = bom && supply.get(bom.itemId);
    if (item && bom) {
      item.baseQty = bom.baseQty;
      item.parts.push({
        itemId: line.componentItemId,
        qtyPer: line.qtyPer,
        scrapRate: line.scrapRate,
      });
    }
  }
  const orders = new Map(
    (await ctx.db.query("salesOrders").collect())
      .filter((o) => o.status === "confirmed" || o.status === "inProduction")
      .map((o) => [o._id, o]),
  );
  const sales = new Map(
    (await ctx.db.query("salesOrderLines").collect()).map((l) => [l._id, l]),
  );
  const demands = [];
  for (const line of sales.values()) {
    const order = orders.get(line.salesOrderId);
    const qty = sub(line.qty, line.deliveredQty);
    if (!order || cmp(qty, "0") <= 0) continue;
    if (selected.has(line._id))
      demands.push({
        source: line._id,
        itemId: line.itemId,
        qty,
        priority: order.priority,
        due: line.dueDate ?? order.dueDate ?? Number.MAX_SAFE_INTEGER,
      });
    else adjust(line.itemId, sub("0", qty));
  }
  check(demands.length === selected.size, "请选择有效且尚未交付的销售明细");
  if (rules.inTransit) {
    const open = new Set(
      (await ctx.db.query("purchaseOrders").collect())
        .filter((o) => o.status === "open" || o.status === "partial")
        .map((o) => o._id),
    );
    for (const l of await ctx.db.query("purchaseOrderLines").collect())
      if (open.has(l.purchaseOrderId))
        adjust(l.itemId, sub(l.qty, l.receivedQty));
  }
  const docs = new Map(
    (await ctx.db.query("stockDocs").collect())
      .filter(
        (d) =>
          d.workOrderId &&
          d.status === "posted" &&
          [
            "backflushOut",
            "pickOut",
            "supplementOut",
            "returnIn",
            "outsourceSend",
          ].includes(d.bizType),
      )
      .map((d) => [d._id, d]),
  );
  const issued = new Map<string, string>();
  for (const line of await ctx.db.query("stockDocLines").collect()) {
    const doc = docs.get(line.docId);
    if (!doc) continue;
    const key = doc.workOrderId + "/" + line.itemId;
    issued.set(
      key,
      (doc.kind === "out" ? add : sub)(issued.get(key) ?? "0", line.qty),
    );
  }
  for (const order of await ctx.db.query("workOrders").collect()) {
    if (order.status !== "notStarted" && order.status !== "running") continue;
    const bom = materials(order);
    if (bom.reworkOf) continue;
    if (rules.inProcess)
      adjust(order.itemId, max("0", sub(order.planQty, order.finishedQty)));
    const needs = new Map<string, string>();
    for (const part of bom.lines) {
      const amount = div(
        mul(mul(order.planQty, part.qtyPer), add("1", part.scrapRate)),
        bom.baseQty,
      );
      needs.set(
        part.componentItemId,
        add(needs.get(part.componentItemId) ?? "0", amount),
      );
    }
    for (const [key, qty] of needs)
      adjust(
        key,
        sub("0", max("0", sub(qty, issued.get(order._id + "/" + key) ?? "0"))),
      );
  }
  const previous = new Map(
    (await ctx.db.query("mrpLines").collect()).map((l) => [l._id, l]),
  );
  const plans = await ctx.db.query("planOrders").collect();
  for (const plan of plans) {
    if (plan.status !== "pending") continue;
    const line = plan.mrpLineId && previous.get(plan.mrpLineId);
    if (line?.sourceLineId && selected.has(line.sourceLineId)) {
      check(
        !plans.some(
          (other) =>
            other.status === "released" &&
            other.mrpLineId &&
            previous.get(other.mrpLineId)?.sourceLineId === line.sourceLineId,
        ),
        "已有部分下发的计划，请完成下发后再重算",
      );
      await ctx.db.patch("planOrders", plan._id, { status: "cancelled" });
      continue;
    }
    adjust(plan.itemId, plan.qty);
    const item = supply.get(plan.itemId);
    if (plan.kind === "production" && item)
      for (const child of item.parts)
        adjust(
          child.itemId,
          sub(
            "0",
            div(
              mul(mul(plan.qty, child.qtyPer), add("1", child.scrapRate)),
              item.baseQty,
            ),
          ),
        );
  }
  const allocation = calculate(supply, demands);
  const runId = await ctx.db.insert("mrpRuns", {
    salesOrderLineIds: [...selected],
    no: await nextNo(ctx, "XQJS"),
    createdAt: Date.now(),
    createdBy: actor.id,
    ruleSnapshot: JSON.stringify(rules),
    status: "calculated",
  });
  const lineIds: Id<"mrpLines">[] = [];
  for (const [i, row] of allocation.entries()) {
    const { source, parent, itemId: key, ...fields } = row;
    const itemId = key as Id<"items">,
      sourceLineId = source as Id<"salesOrderLines">;
    const mrpLineId = await ctx.db.insert("mrpLines", {
      ...fields,
      position: i + 1,
      runId,
      itemId,
      sourceLineId,
      parentLineId: parent === undefined ? undefined : lineIds[parent],
    });
    lineIds.push(mrpLineId);
    if (cmp(row.shortageQty, "0") > 0) {
      const type = supply.get(itemId)?.kind;
      const sale = sales.get(sourceLineId);
      await ctx.db.insert("planOrders", {
        runId,
        mrpLineId,
        itemId,
        kind:
          type === "make"
            ? "production"
            : type === "buy"
              ? "purchase"
              : "outsource",
        qty: row.shortageQty,
        status: "pending",
        needDate:
          sale?.dueDate ?? (sale && orders.get(sale.salesOrderId)?.dueDate),
      });
    }
  }
  return { id: runId };
}

const handlers = registerHandlers<
  MutationCtx,
  { planOrderId: Id<"planOrders"> }
>()({
  assignees: { planner: async () => ["planner"] },
});
const definition = handlers.defineWorkflow({
  name: "material_plan",
  steps: [
    step.approve("review", {
      assignee: "planner",
      actions: ["approve"],
      next: [],
    }),
  ],
});

async function releasePlan(ctx: MutationCtx, actor: Actor, p: Payload) {
  const planOrderId = await id(ctx, "planOrders", p.planOrderId);
  const plan = await ctx.db.get("planOrders", planOrderId);
  check(plan?.status === "pending", "计划已下发或已取消");
  const item = await ctx.db.get("items", plan.itemId);
  check(item?.active, "物料不可用");
  const review = await start(
    ctx,
    components.planApproval,
    definition,
    handlers,
    { owner: actor.id, data: { planOrderId }, now: Date.now() },
  );
  const task = review.tasks.find(
    (t) => t.status === "pending" && t.assignee === "planner",
  );
  check(task, "找不到计划审批任务");
  const done = await approve(
    ctx,
    components.planApproval,
    review.id,
    handlers,
    { actor: "planner", taskId: task.id, now: Date.now() },
  );
  check(
    done.status === "completed" && done.data.planOrderId === planOrderId,
    "计划审批未完成",
  );
  const supplierId =
    plan.kind === "production"
      ? undefined
      : await id(ctx, "partners", p.supplierId);
  const supplier = supplierId && (await ctx.db.get("partners", supplierId));
  let releasedDocId: string;
  if (plan.kind === "purchase") {
    check(supplier?.kind === "supplier", "请选择供应商");
    const purchaseOrderId = await ctx.db.insert("purchaseOrders", {
      supplierId: supplier._id,
      no: await nextNo(ctx, "CG"),
      status: "open",
      expectedDate: plan.needDate,
      planOrderId,
    });
    await ctx.db.insert("purchaseOrderLines", {
      purchaseOrderId,
      itemId: plan.itemId,
      qty: plan.qty,
      receivedQty: "0",
    });
    releasedDocId = purchaseOrderId;
  } else {
    const mrpLine =
      plan.mrpLineId && (await ctx.db.get("mrpLines", plan.mrpLineId));
    const salesLine =
      mrpLine?.sourceLineId &&
      (await ctx.db.get("salesOrderLines", mrpLine.sourceLineId));
    const order =
      salesLine && (await ctx.db.get("salesOrders", salesLine.salesOrderId));
    if (order)
      check(
        order.status === "confirmed" || order.status === "inProduction",
        "关联销售订单已关闭",
      );
    const workOrderId = await createOrder(ctx, actor, {
      itemId: item._id,
      planQty: plan.qty,
      planOrderId,
      planEnd: plan.needDate,
      salesOrderLineId: salesLine?._id,
      priority: order?.priority,
      urgent: order?.priority === 10,
    });
    if (order?.status === "confirmed")
      await ctx.db.patch("salesOrders", order._id, {
        status: "inProduction",
        version: order.version + 1,
      });
    if (mrpLine) {
      const lines = await ctx.db
        .query("mrpLines")
        .withIndex("by_run_pos", (q) => q.eq("runId", mrpLine.runId))
        .collect();
      const plans = await ctx.db
        .query("planOrders")
        .withIndex("by_run", (q) => q.eq("runId", mrpLine.runId))
        .collect();
      const work = await ctx.db.query("workOrders").collect();
      for (const line of lines) {
        if (
          line._id !== mrpLine.parentLineId &&
          line.parentLineId !== mrpLine._id
        )
          continue;
        const peer = plans.find((o) => o.mrpLineId === line._id);
        const linked =
          peer &&
          work.find(
            (w) => w.planOrderId === peer._id && w.status !== "cancelled",
          );
        if (linked) {
          const parent = line._id === mrpLine.parentLineId;
          await ctx.db.patch("workOrders", parent ? workOrderId : linked._id, {
            parentWorkOrderId: parent ? linked._id : workOrderId,
          });
        }
      }
    }
    releasedDocId = workOrderId;
    if (plan.kind === "outsource") {
      check(supplier?.kind === "outsourcer", "请选择外协厂");
      const op = (await operations(ctx, workOrderId)).find(
        (o) => o.isOutsource,
      );
      check(op, "请给物料配置包含委外工序的工艺路线");
      await transition(ctx, "release", workOrderId);
      releasedDocId = await ctx.db.insert("outsourceOrders", {
        no: await nextNo(ctx, "WW"),
        workOrderId,
        operationId: op._id,
        outsourcerId: supplier._id,
        planQty: op.planQty,
        sentQty: "0",
        receivedQty: "0",
        lossQty: "0",
        status: "draft",
        planReturnDate: plan.needDate,
      });
    }
  }
  await ctx.db.patch("planOrders", planOrderId, {
    status: "released",
    releasedDocId,
  });
  if (plan.runId) {
    const runId = plan.runId;
    const remaining = await ctx.db
      .query("planOrders")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .collect();
    if (
      remaining.every(
        (o) => o.status === "released" || o.status === "cancelled",
      )
    )
      await ctx.db.patch("mrpRuns", runId, { status: "released" });
  }
  return { id: releasedDocId };
}

async function receivePurchase(ctx: MutationCtx, actor: Actor, p: Payload) {
  const line = await ctx.db.get(
    "purchaseOrderLines",
    await id(ctx, "purchaseOrderLines", p.purchaseOrderLineId),
  );
  check(line);
  const order = await ctx.db.get("purchaseOrders", line.purchaseOrderId);
  check(
    order && (order.status === "open" || order.status === "partial"),
    "采购单已关闭",
  );
  const qty = positive(p),
    receivedQty = add(line.receivedQty, qty);
  check(cmp(receivedQty, line.qty) <= 0, "收货数量超过待收数量");
  const item = await ctx.db.get("items", line.itemId);
  check(item?.defaultWarehouseId, "请先配置入库仓库");
  const docId = await postStock(ctx, actor, {
    itemId: line.itemId,
    qty,
    warehouseId: item.defaultWarehouseId,
    bizType: "purchaseIn",
  });
  await ctx.db.patch("stockDocs", docId, { partnerId: order.supplierId });
  await ctx.db.patch("purchaseOrderLines", line._id, { receivedQty });
  const lines = await ctx.db
    .query("purchaseOrderLines")
    .withIndex("by_order", (q) => q.eq("purchaseOrderId", order._id))
    .collect();
  await ctx.db.patch("purchaseOrders", order._id, {
    status: lines.every((l) => cmp(l.qty, l.receivedQty) === 0)
      ? "received"
      : "partial",
  });
  return { id: docId };
}

async function schedule(ctx: MutationCtx, p: Payload) {
  const lineId = await id(ctx, "lines", p.lineId);
  check(await ctx.db.get("lines", lineId), "机台或产线不可用");
  const op = await ctx.db.get(
    "workOrderOperations",
    await id(ctx, "workOrderOperations", p.operationId),
  );
  check(
    op && (op.status === "ready" || op.status === "locked"),
    "工序已开始，不能重新排产",
  );
  const orders = new Map(
    (await ctx.db.query("workOrders").collect()).map((o) => [o._id, o]),
  );
  const order = orders.get(op.workOrderId);
  check(
    order && (order.status === "notStarted" || order.status === "running"),
    "工单已结束或已取消",
  );
  const start = num(p, "planStart");
  let end: number;
  if (p.planEnd === undefined) {
    const route = order.routingId;
    const step =
      route &&
      (await ctx.db
        .query("routingSteps")
        .withIndex("by_routing_seq", (q) =>
          q.eq("routingId", route).eq("seq", op.seq),
        )
        .first());
    end =
      start +
      Math.max(
        1,
        Math.ceil(Number(mul(op.planQty, step?.stdMinutesPerUnit ?? "1"))),
      ) *
        60000;
  } else end = num(p, "planEnd");
  const slots = await ctx.db
    .query("workOrderOperations")
    .withIndex("by_line_plan", (q) => q.eq("lineId", lineId))
    .collect();
  const existing = slots.flatMap((s) => {
    const w = orders.get(s.workOrderId);
    return !w || w.status === "cancelled" || !s.planStart || !s.planEnd
      ? []
      : [
          {
            id: s._id,
            start: s.planStart,
            end: s.planEnd,
            priority: w.priority,
            fixed: s.status !== "ready" && s.status !== "locked",
          },
        ];
  });
  const moved = place(
    existing,
    { id: op._id, start, end, priority: order.priority },
    p.insert === true,
  );
  const affected = new Set([order._id]);
  for (const slot of moved) {
    const row = slots.find((s) => s._id === slot.id);
    check(row);
    await ctx.db.patch("workOrderOperations", row._id, {
      planStart: slot.start,
      planEnd: slot.end,
      version: row.version + 1,
    });
    affected.add(row.workOrderId);
  }
  await ctx.db.patch("workOrderOperations", op._id, {
    lineId,
    planStart: start,
    planEnd: end,
    version: op.version + 1,
  });
  for (const key of affected) {
    const w = orders.get(key);
    check(w);
    const rows = (await operations(ctx, key)).filter(
      (o) => o.planStart && o.planEnd,
    );
    await ctx.db.patch("workOrders", key, {
      planStart: Math.min(...rows.map((s) => s.planStart!)),
      planEnd: Math.max(...rows.map((s) => s.planEnd!)),
      version: w.version + 1,
    });
  }
  return { id: op._id, moved };
}

export async function planning(
  ctx: MutationCtx,
  actor: Actor,
  action: string,
  p: Payload,
) {
  switch (action) {
    case "sale":
      return sale(ctx, actor, p);
    case "mrp":
      return mrp(ctx, actor, p);
    case "releasePlan": {
      if (p.planOrderIds === undefined) return releasePlan(ctx, actor, p);
      const keys = p.planOrderIds;
      check(
        Array.isArray(keys) &&
          keys.length > 0 &&
          keys.length <= 20 &&
          new Set(keys).size === keys.length,
        "每次请选择 1 至 20 条不同的计划",
      );
      const ids: string[] = [];
      for (const planOrderId of keys) {
        const result = await releasePlan(ctx, actor, {
          planOrderId,
          supplierId: p.supplierId,
        });
        ids.push(result.id);
      }
      return { id: ids[0], ids };
    }
    case "receivePurchase":
      return receivePurchase(ctx, actor, p);
    case "schedule":
      return schedule(ctx, p);
    default:
      throw new Error("不支持的计划操作");
  }
}
