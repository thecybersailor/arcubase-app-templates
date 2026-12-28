import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { rates } from "./process.js";
import { components } from "../_generated/api.js";
import {
  id,
  nextNo,
  num,
  notify,
  text,
  type Actor,
  type Payload,
} from "./core.js";
import { check } from "./errors.js";
import { cmp, decimal, mul } from "./decimal.js";

export function payload(value: unknown): Payload {
  check(
    value && typeof value === "object" && !Array.isArray(value),
    "请检查输入格式",
  );
  return value as Payload;
}
export async function operations(ctx: MutationCtx, orderId: Id<"workOrders">) {
  return ctx.db
    .query("workOrderOperations")
    .withIndex("by_workorder_seq", (q) => q.eq("workOrderId", orderId))
    .collect();
}

export async function line(
  ctx: MutationCtx,
  p: Payload,
  fallback?: Id<"lines">,
) {
  if (!p.lineId) return fallback;
  const result = await id(ctx, "lines", p.lineId);
  check(await ctx.db.get("lines", result), "机台不存在");
  return result;
}
function dateRange(input: Payload) {
  const planStart =
    input.planStart == null ? undefined : num(input, "planStart");
  const planEnd = input.planEnd == null ? undefined : num(input, "planEnd");
  check(
    planStart === undefined || planEnd === undefined || planEnd > planStart,
    "计划结束时间应晚于开始时间",
  );
  return { planStart, planEnd };
}
export async function createOrder(
  ctx: MutationCtx,
  actor: Actor,
  p: Payload,
  rework = false,
): Promise<Id<"workOrders">> {
  const itemId = await id(ctx, "items", p.itemId);
  const item = await ctx.db.get("items", itemId);
  check(item?.active, "产品不可用");
  const planQty = decimal(text(p, "planQty"));
  check(cmp(planQty, "0") > 0, "计划数必须为正数");
  const priority =
    p.priority == null ? (p.urgent ? 10 : 5) : num(p, "priority");
  check(
    Number.isInteger(priority) && priority >= 1 && priority <= 10,
    "优先级限 1 至 10",
  );
  const no = p.no ? text(p, "no") : await nextNo(ctx, "GD");
  check(
    no.length <= 100 &&
      !(await ctx.db
        .query("workOrders")
        .withIndex("by_no", (q) => q.eq("no", no))
        .first()),
    "工单编号重复或过长",
  );
  check(
    !(await ctx.db
      .query("workOrderOperations")
      .withIndex("by_qr", (q) => q.eq("qrCode", no))
      .first()),
    "工单编号与工序码重复",
  );
  const salesOrderLineId = p.salesOrderLineId
    ? await id(ctx, "salesOrderLines", p.salesOrderLineId)
    : undefined;
  const salesLine =
    salesOrderLineId && (await ctx.db.get("salesOrderLines", salesOrderLineId));
  if (salesOrderLineId) check(salesLine);
  const sale =
    salesLine && (await ctx.db.get("salesOrders", salesLine.salesOrderId));
  const planOrderId = p.planOrderId
    ? await id(ctx, "planOrders", p.planOrderId)
    : undefined;
  if (planOrderId)
    check((await ctx.db.get("planOrders", planOrderId))?.itemId === itemId);
  const bom = rework
    ? undefined
    : await ctx.db
        .query("boms")
        .withIndex("by_item_active", (q) =>
          q.eq("itemId", itemId).eq("active", true),
        )
        .unique();
  const lines = bom
    ? await ctx.db
        .query("bomLines")
        .withIndex("by_bom_pos", (q) => q.eq("bomId", bom._id))
        .collect()
    : [];
  let routingId = p.routingId
    ? await id(ctx, "routings", p.routingId)
    : item.defaultRoutingId;
  let steps: Payload[];
  if (Array.isArray(p.steps) && p.steps.length) {
    steps = p.steps.map(payload);
    routingId = undefined;
  } else {
    check(
      routingId && (await ctx.db.get("routings", routingId)),
      "请选择工艺路线或指定工序",
    );
    const route = routingId;
    steps = (
      await ctx.db
        .query("routingSteps")
        .withIndex("by_routing_seq", (q) => q.eq("routingId", route))
        .collect()
    ).map((s) => ({ ...s, lineId: s.defaultLineId }));
  }
  check(
    steps.length > 0 && steps.length <= 100,
    "工艺路线需包含 1 至 100 道工序",
  );
  check(
    lines.every(
      (l) =>
        l.operationSeq === undefined ||
        (l.operationSeq >= 1 && l.operationSeq <= steps.length),
    ),
    "用料清单中的工序序号不存在",
  );
  if (p.templateName)
    routingId = await ctx.db.insert("routings", {
      name: text(p, "templateName"),
      code: await nextNo(ctx, "GY"),
    });
  const workOrderId = await ctx.db.insert("workOrders", {
    no,
    itemId,
    planQty,
    goodQty: "0",
    defectQty: "0",
    finishedQty: "0",
    salesOrderLineId,
    planOrderId,
    customerId: sale?.customerId,
    routingId,
    bomSnapshot: JSON.stringify({
      baseQty: bom?.baseQty ?? "1",
      lines,
      reworkOf: rework ? text(p, "reworkOf") : undefined,
    }),
    status: "notStarted",
    urgent: p.urgent === true,
    priority,
    ...dateRange(p),
    remark: p.remark ? text(p, "remark") : undefined,
    createdBy: actor.id,
    version: 1,
    createdAt: Date.now(),
  });
  let prevOperationId: Id<"workOrderOperations"> | undefined;
  for (const [index, s] of steps.entries()) {
    const processId = await id(ctx, "processes", s.processId);
    const process = await ctx.db.get("processes", processId);
    check(process, "工序不存在");
    const seq = index + 1,
      lineId = await line(ctx, { lineId: s.lineId ?? s.defaultLineId });
    const reportRatio = s.reportRatio
      ? decimal(text(s, "reportRatio"))
      : process.reportRatio;
    const target = s.planQty
      ? decimal(text(s, "planQty"))
      : mul(planQty, reportRatio);
    check(
      cmp(target, "0") > 0 && cmp(reportRatio, "0") > 0,
      "工序计划数和配比必须为正数",
    );
    if (p.templateName && routingId) {
      const subRoutingId = s.subRoutingId
        ? await id(ctx, "routings", s.subRoutingId)
        : undefined;
      if (subRoutingId) {
        check(
          subRoutingId !== routingId &&
            (await ctx.db.get("routings", subRoutingId)),
          "子工艺路线不可用",
        );
        const children = await ctx.db
          .query("routingSteps")
          .withIndex("by_routing_seq", (q) => q.eq("routingId", subRoutingId))
          .collect();
        check(
          children.some((child) => child.processId === processId) &&
            children.every((child) => !child.subRoutingId),
          "子工艺路线只能展开一层",
        );
      }
      const stdMinutesPerUnit = s.stdMinutesPerUnit
        ? decimal(text(s, "stdMinutesPerUnit"))
        : "1";
      check(cmp(stdMinutesPerUnit, "0") > 0, "标准工时必须为正数");
      await ctx.db.insert("routingSteps", {
        routingId,
        subRoutingId,
        seq,
        processId,
        reportRatio,
        stdMinutesPerUnit,
        defaultLineId: lineId,
      });
    }
    const qrCode = no + "-" + seq;
    check(
      !(await ctx.db
        .query("workOrders")
        .withIndex("by_no", (q) => q.eq("no", qrCode))
        .first()),
      "工序码与工单编号重复",
    );
    prevOperationId = await ctx.db.insert("workOrderOperations", {
      workOrderId,
      seq,
      processId,
      processName: process.name,
      planQty: target,
      reportRatio,
      goodQty: "0",
      defectQty: "0",
      status: "locked",
      prevOperationId,
      lineId,
      assigneeMemberIds: [],
      claimable: !process.isOutsource,
      ...dateRange(s),
      ...(await rates(ctx, itemId, process)),
      fields: process.fields,
      defectReasonIds: process.defectReasonIds,
      sopText: process.sopText,
      isOutsource: process.isOutsource,
      qrCode,
      version: 1,
    });
  }
  return workOrderId;
}
export async function transition(
  ctx: MutationCtx,
  action: string,
  value: unknown,
) {
  const workOrderId = await id(ctx, "workOrders", value);
  const order = await ctx.db.get("workOrders", workOrderId);
  check(
    order && (order.status === "notStarted" || order.status === "running"),
    "工单已结束或已取消",
  );
  const ops = await operations(ctx, workOrderId);
  check(ops.length > 0, "工单没有工序");
  const version = order.version + 1;
  const patch = (
    changes: Partial<Omit<Doc<"workOrders">, "_id" | "_creationTime">>,
  ) => ctx.db.patch("workOrders", workOrderId, { ...changes, version });
  if (action === "urgent") {
    await patch({ urgent: !order.urgent, priority: order.urgent ? 5 : 10 });
  } else if (action === "release") {
    check(order.status === "notStarted", "工单已经下发");
    await patch({ status: "running", actualStart: Date.now() });
    await ctx.db.patch("workOrderOperations", ops[0]._id, {
      status: "ready",
      version: ops[0].version + 1,
    });
    for (const member of new Set(ops.flatMap((o) => o.assigneeMemberIds)))
      await notify(ctx, member, order.no + " 工单下发");
  } else if (action === "finish") {
    check(
      order.status === "running" && ops.every((o) => o.status === "done"),
      "还有未完成工序",
    );
    const logs = await ctx.db
      .query("reportLogs")
      .withIndex("by_workorder", (q) => q.eq("workOrderId", workOrderId))
      .collect();
    check(
      !logs.some((r) => !r.reversed && r.approval === "pending"),
      "存在待审批报工",
    );
    await patch({ status: "finished", actualEnd: Date.now() });
  } else {
    const reports = await ctx.db
      .query("reportLogs")
      .withIndex("by_workorder", (q) => q.eq("workOrderId", workOrderId))
      .collect();
    check(
      !reports.some((r) => !r.reversed && !r.reversalOf),
      "请先冲销已有报工",
    );
    check(
      !ops.some((o) => o.status === "running" || o.status === "paused"),
      "工序已开工",
    );
    const docs = await ctx.db
      .query("stockDocs")
      .withIndex("by_workorder", (q) => q.eq("workOrderId", workOrderId))
      .collect();
    check(!docs.some((d) => !d.reportLogId), "工单已有库存单据");
    if (action === "deleteOrder") {
      check(
        order.status === "notStarted" &&
          !order.planOrderId &&
          !reports.length &&
          !docs.length,
        "仅可删除未开始且未关联单据的独立工单",
      );
      check(
        !(await ctx.db
          .query("inspections")
          .withIndex("by_workorder", (q) => q.eq("workOrderId", workOrderId))
          .first()),
        "工单已有质检记录",
      );
      for (const op of ops) {
        check(
          !(await ctx.db
            .query("outsourceOrders")
            .withIndex("by_operation", (q) => q.eq("operationId", op._id))
            .first()),
          "工单已有委外记录",
        );
        check(
          !(await ctx.db
            .query("workSessions")
            .withIndex("by_operation", (q) => q.eq("operationId", op._id))
            .first()),
          "工单已有开工记录",
        );
        for (const a of await ctx.db
          .query("operationAssignments")
          .withIndex("by_operation", (q) => q.eq("operationId", op._id))
          .collect())
          await ctx.db.delete("operationAssignments", a._id);
        await ctx.db.delete("workOrderOperations", op._id);
      }
      await ctx.db.delete("workOrders", workOrderId);
    } else {
      check(
        action === "cancel" ||
          (action === "withdraw" && order.status === "running"),
        "仅可撤回执行中的工单",
      );
      await patch({
        status: action === "cancel" ? "cancelled" : "notStarted",
        actualStart: undefined,
      });
      for (const op of ops)
        await ctx.db.patch("workOrderOperations", op._id, {
          status: "locked",
          version: op.version + 1,
        });
    }
  }
  return workOrderId;
}

export async function member(ctx: MutationCtx, memberId: string) {
  const members = await ctx.runQuery(
    components.organization.api.listMembers,
    {},
  );
  const worker = members.find((m) => m._id === memberId);
  check(worker?.status === "active", "成员不可用");
  const roles = await ctx.runQuery(components.permissions.api.listMemberRoles, {
    memberId: worker._id,
    activeOnly: true,
  });
  check(
    roles.some((r) => ["admin", "supervisor", "operator"].includes(r.key)),
    "该成员没有报工权限",
  );
  return worker._id;
}
export async function assign(
  ctx: MutationCtx,
  actor: Actor,
  op: Doc<"workOrderOperations">,
  order: Doc<"workOrders">,
  p: Payload,
  claim: boolean,
) {
  check(
    order.status === "running" || order.status === "notStarted",
    "工单已结束或取消",
  );
  check(
    !op.isOutsource && ["ready", "locked", "paused"].includes(op.status),
    "该工序当前不能派工",
  );
  if (claim)
    check(
      order.status === "running" &&
        op.status !== "locked" &&
        op.claimable &&
        !op.assigneeMemberIds.length,
      "当前任务不可领取",
    );
  const lineId = await line(ctx, p, claim ? op.lineId : undefined);
  check(!claim || !op.lineId || lineId === op.lineId, "当前机台与派工机台不符");
  const ids = claim ? [actor.id] : p.memberIds;
  check(
    Array.isArray(ids) && ids.length <= 50 && new Set(ids).size === ids.length,
    "派工人员重复或超过 50 人",
  );
  const process = await ctx.db.get("processes", op.processId);
  check(process);
  const assignees: string[] = [];
  for (const selected of ids) {
    check(typeof selected === "string");
    check(
      !process.reporterIds || process.reporterIds.includes(selected),
      "该员工没有此工序的报工权限",
    );
    assignees.push(await member(ctx, selected));
    await ctx.db.insert("operationAssignments", {
      operationId: op._id,
      memberId: selected,
      assignedBy: actor.id,
      assignedAt: Date.now(),
      claimed: claim,
    });
    if (!claim)
      await notify(
        ctx,
        selected,
        order.no + " · " + op.processName + " 已分配给你",
      );
  }
  await ctx.db.patch("workOrderOperations", op._id, {
    assigneeMemberIds: assignees,
    claimable: !assignees.length,
    lineId,
    version: op.version + 1,
  });
  return { id: op._id };
}
