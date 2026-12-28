import type { MutationCtx } from "../_generated/server.js";
import type { Doc } from "../_generated/dataModel.js";
import { type Actor, type Payload, id, nextNo, text } from "./core.js";
import { add, sub, mul, div, cmp, decimal } from "./decimal.js";
import { check } from "./errors.js";
import { createOrder, transition } from "./workOrders.js";
import { materials, postStock } from "./materials.js";
import { reportOutsource } from "./production.js";

export function inspectionValues(p: Payload) {
  const kind = text(p, "kind");
  check(
    kind === "first" || kind === "patrol" || kind === "final",
    "请选择检验类型",
  );
  const goodQty = decimal(text(p, "goodQty")),
    defectQty = decimal(text(p, "defectQty"));
  const inspectedQty = add(goodQty, defectQty);
  check(
    cmp(goodQty, "0") >= 0 &&
      cmp(defectQty, "0") >= 0 &&
      cmp(inspectedQty, "0") > 0,
    "请填写有效的检验数量",
  );
  const failed = cmp(defectQty, "0") > 0;
  const disposition = failed ? p.disposition : undefined;
  check(
    (!failed && disposition === undefined) ||
      disposition === "rework" ||
      disposition === "scrap" ||
      disposition === "concession",
    "请选择不良品处置方式",
  );
  return {
    kind,
    goodQty,
    defectQty,
    inspectedQty,
    disposition,
    result: failed ? "fail" : "pass",
  } as const;
}

async function inspect(ctx: MutationCtx, actor: Actor, p: Payload) {
  const order = await ctx.db.get(
    "workOrders",
    await id(ctx, "workOrders", p.workOrderId),
  );
  check(
    order && (order.status === "running" || order.status === "finished"),
    "请选择执行中或已完成的工单",
  );
  const op = p.operationId
    ? await ctx.db.get(
        "workOrderOperations",
        await id(ctx, "workOrderOperations", p.operationId),
      )
    : undefined;
  if (p.operationId)
    check(
      op?.workOrderId === order._id && op.status !== "locked",
      "工序不属于此工单或尚未解锁",
    );
  const values = inspectionValues(p);
  const inspectionId = await ctx.db.insert("inspections", {
    ...values,
    workOrderId: order._id,
    operationId: op?._id,
    inspectorMemberId: actor.id,
    inspectedAt: Date.now(),
    remark: p.remark ? text(p, "remark") : undefined,
  });
  if (values.disposition === "rework") {
    check(op && !op.isOutsource, "返工请选择本厂工序");
    const reworkId = await createOrder(
      ctx,
      actor,
      {
        itemId: order.itemId,
        planQty: values.defectQty,
        urgent: true,
        remark: order.no + " · " + op.processName + " 质检返工",
        steps: [
          { processId: op.processId, reportRatio: "1", lineId: op.lineId },
        ],
        reworkOf: inspectionId,
      },
      true,
    );
    await ctx.db.patch("workOrders", reworkId, {
      parentWorkOrderId: order._id,
    });
    await transition(ctx, "release", reworkId);
    return { id: inspectionId, reworkId };
  }
  return { id: inspectionId };
}

type Quantities = Pick<
  Doc<"outsourceOrders">,
  "planQty" | "sentQty" | "receivedQty" | "lossQty"
>;
export function transfer(
  order: Quantities,
  send: boolean,
  qty: string,
  loss: string,
) {
  const moved = add(qty, loss);
  check(
    cmp(qty, "0") >= 0 && cmp(loss, "0") >= 0 && cmp(moved, "0") > 0,
    "数量必须大于零",
  );
  check(!send || loss === "0", "发料时不能登记损耗");
  const sentQty = send ? add(order.sentQty, qty) : order.sentQty;
  const lossQty = add(order.lossQty, loss);
  const receivedQty = send ? order.receivedQty : add(order.receivedQty, qty);
  check(
    cmp(add(receivedQty, lossQty), sentQty) <= 0,
    "良品和损耗合计超过委外在途数量",
  );
  check(
    cmp(sentQty, add(order.planQty, lossQty)) <= 0,
    "发料超出计划和已登记损耗之和",
  );
  return {
    sentQty,
    receivedQty,
    lossQty,
    status:
      cmp(receivedQty, order.planQty) === 0
        ? "done"
        : cmp(add(receivedQty, lossQty), "0") > 0
          ? "partial"
          : "sent",
  } as const;
}

async function outsource(
  ctx: MutationCtx,
  actor: Actor,
  send: boolean,
  p: Payload,
) {
  let key;
  if (!p.outsourceOrderId && send) {
    const op = await ctx.db.get(
      "workOrderOperations",
      await id(ctx, "workOrderOperations", p.operationId),
    );
    check(
      op?.isOutsource && op.status === "ready",
      "请先下发含有委外任务的工单",
    );
    const existing = await ctx.db
      .query("outsourceOrders")
      .withIndex("by_operation", (q) => q.eq("operationId", op._id))
      .first();
    check(!existing, "该工序已有委外单");
    const outsourcerId = await id(ctx, "partners", p.outsourcerId);
    check(
      (await ctx.db.get("partners", outsourcerId))?.kind === "outsourcer",
      "请选择外协厂",
    );
    key = await ctx.db.insert("outsourceOrders", {
      no: await nextNo(ctx, "WW"),
      workOrderId: op.workOrderId,
      operationId: op._id,
      outsourcerId,
      planQty: op.planQty,
      sentQty: "0",
      receivedQty: "0",
      lossQty: "0",
      status: "draft",
      planReturnDate: op.planEnd,
    });
  } else key = await id(ctx, "outsourceOrders", p.outsourceOrderId);
  const order = await ctx.db.get("outsourceOrders", key);
  check(
    order && order.status !== "done" && order.status !== "cancelled",
    "委外单不可用",
  );
  const op = await ctx.db.get("workOrderOperations", order.operationId);
  const work = await ctx.db.get("workOrders", order.workOrderId);
  check(
    work?.status === "running" &&
      op?.workOrderId === work._id &&
      op.isOutsource &&
      (op.status === "ready" || op.status === "running"),
    "委外工序尚未解锁或已结束",
  );
  const qty = decimal(text(p, "qty")),
    lossQty = p.lossQty ? decimal(text(p, "lossQty")) : "0";
  const next = transfer(order, send, qty, lossQty);
  const { lines, baseQty } = materials(work);
  const external = await ctx.db.query("warehouses").collect();
  const warehouse = external.find((w) => w.kind === "outsource");
  check(warehouse, "请先建立外协仓");
  const before = send ? order.sentQty : add(order.receivedQty, order.lossQty);
  const after = add(before, add(qty, lossQty));
  for (const line of lines) {
    if (
      line.operationSeq === undefined
        ? op.prevOperationId !== undefined
        : line.operationSeq !== op.seq
    )
      continue;
    const material = await ctx.db.get("items", line.componentItemId);
    check(
      material?.defaultWarehouseId &&
        material.defaultWarehouseId !== warehouse._id,
      "请先配置原料仓库",
    );
    const required = (value: string) =>
      div(
        mul(mul(value, line.qtyPer), add("1", line.scrapRate)),
        mul(baseQty, op.reportRatio),
      );
    const amount = sub(required(after), required(before));
    if (cmp(amount, "0") === 0) continue;
    const post = async (
      warehouseId: Doc<"warehouses">["_id"],
      bizType: string,
    ) => {
      const doc = await postStock(ctx, actor, {
        itemId: material._id,
        workOrderId: work._id,
        qty: amount,
        warehouseId,
        bizType,
      });
      await ctx.db.patch("stockDocs", doc, { partnerId: order.outsourcerId });
    };
    if (send) {
      await post(material.defaultWarehouseId, "outsourceSend");
      await post(warehouse._id, "outsourceReceive");
    } else await post(warehouse._id, "otherOut");
  }
  if (!send && cmp(qty, "0") > 0)
    await reportOutsource(ctx, actor, {
      operationId: op._id,
      goodQty: qty,
      requestId: p.requestId,
    });
  await ctx.db.patch("outsourceOrders", key, next);
  return { id: key };
}
export async function secondary(
  ctx: MutationCtx,
  actor: Actor,
  action: string,
  p: Payload,
) {
  if (action === "inspect") return inspect(ctx, actor, p);
  check(action === "send" || action === "receive", "不支持的业务操作");
  return outsource(ctx, actor, action === "send", p);
}
