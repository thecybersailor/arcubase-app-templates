import type { Doc } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { rates, validateReport } from "./process.js";
import { components } from "../_generated/api.js";
import {
  id,
  nextNo,
  notify,
  num,
  text,
  type Actor,
  type Payload,
} from "./core.js";
import { check } from "./errors.js";
import { add, cmp, decimal, div, mul, sub, sum } from "./decimal.js";
import { postStock, recordOutput, reverseStock } from "./materials.js";
import {
  assign,
  createOrder,
  line,
  member,
  operations,
  payload,
  transition,
} from "./workOrders.js";
export { createOrder, postStock };

type Operation = Doc<"workOrderOperations">;
type Report = Doc<"reportLogs">;
async function load(ctx: MutationCtx, p: Payload) {
  const op = await ctx.db.get(
    "workOrderOperations",
    await id(ctx, "workOrderOperations", p.operationId),
  );
  check(op);
  const order = await ctx.db.get("workOrders", op.workOrderId);
  check(order);
  return { op, order };
}
function wage(
  mode: Report["wageMode"],
  rate: string,
  qty: string,
  minutes: string,
) {
  return mode === "piece" ? mul(qty, rate) : div(mul(minutes, rate), "60", 2);
}
async function reasons(ctx: MutationCtx, p: Payload, total: string) {
  check(p.defects === undefined || Array.isArray(p.defects), "请检查不良原因");
  const defects: Report["defects"] = [];
  for (const entry of p.defects ?? []) {
    const value = payload(entry);
    const reasonId = await id(ctx, "defectReasons", value.reasonId);
    check(
      (await ctx.db.get("defectReasons", reasonId))?.active,
      "不良原因已停用",
    );
    const qty = decimal(text(value, "qty"));
    check(cmp(qty, "0") > 0, "不良原因对应的数量必须大于零");
    defects.push({ reasonId, qty });
  }
  check(
    cmp(sum(defects.map((d) => d.qty)), total) === 0,
    "请为每个不良品选择原因",
  );
  return defects;
}

async function supervisors(ctx: MutationCtx, title: string) {
  const members = await ctx.runQuery(
    components.organization.api.listMembers,
    {},
  );
  for (const m of members) {
    if (m.status !== "active") continue;
    const roles = await ctx.runQuery(
      components.permissions.api.listMemberRoles,
      { memberId: m._id, activeOnly: true },
    );
    if (roles.some((r) => r.key === "supervisor"))
      await notify(ctx, m._id, title);
  }
}
function canManage(actor: Actor) {
  return actor.roles.some((r) => r === "supervisor" || r === "admin");
}
async function openSessions(ctx: MutationCtx, op: Operation) {
  return (
    await ctx.db
      .query("workSessions")
      .withIndex("by_operation", (q) => q.eq("operationId", op._id))
      .collect()
  ).filter((s) => s.endedAt == null);
}
async function report(
  ctx: MutationCtx,
  actor: Actor,
  action: string,
  p: Payload,
  outsource = false,
) {
  const { op, order } = await load(ctx, p);
  check(order.status === "running", "工单未在执行中");
  check(op.status !== "locked", "前道工序未完成");
  check(op.isOutsource === outsource, "请通过委外收货登记外协工序");
  const settings = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  check(settings, "工厂尚未初始化");
  const memberId =
    p.memberId && p.memberId !== actor.id
      ? await member(ctx, text(p, "memberId"))
      : actor.id;
  check(
    outsource ||
      canManage(actor) ||
      (memberId === actor.id && op.assigneeMemberIds.includes(actor.id)),
    "请先领取任务，操作工只可为本人报工",
  );
  const lineId = await line(ctx, p, op.lineId);
  check(!op.lineId || lineId === op.lineId, "当前机台与派工机台不符");
  const sessions = await openSessions(ctx, op);
  const session = sessions.find((s) => s.memberId === memberId);
  if (p.sessionId !== undefined) {
    check(
      session &&
        session._id === p.sessionId &&
        memberId === actor.id &&
        session.lineId === lineId &&
        lineId,
      "当前机台的作业已变更，请重新扫码",
    );
  }
  const now = Date.now();
  if (action === "start") {
    const process = await ctx.db.get("processes", op.processId);
    check(
      process &&
        (!process.reporterIds || process.reporterIds.includes(memberId)),
      "该员工没有此工序的报工权限",
    );
    check(!session && op.status !== "done", "已开工或已完成");
    const sessionId = await ctx.db.insert("workSessions", {
      operationId: op._id,
      memberId,
      lineId,
      startedAt: now,
    });
    await ctx.db.patch("workOrderOperations", op._id, {
      status: "running",
      lineId,
      version: op.version + 1,
    });
    return { id: sessionId };
  }
  if (action === "pause") {
    check(session, "尚未开工");
    const pauseReason = text(p, "reason");
    await ctx.db.patch("workSessions", session._id, {
      endedAt: now,
      pauseReason,
    });
    await ctx.db.patch("workOrderOperations", op._id, {
      status: sessions.length > 1 ? "running" : "paused",
      version: op.version + 1,
    });
    await supervisors(
      ctx,
      order.no + " · " + op.processName + " 暂停：" + pauseReason,
    );
    return { id: session._id };
  }
  const goodQty = decimal(text(p, "goodQty")),
    defectQty = decimal(text(p, "defectQty"));
  check(
    cmp(goodQty, "0") >= 0 &&
      cmp(defectQty, "0") >= 0 &&
      cmp(add(goodQty, defectQty), "0") > 0,
    "请填写本次良品或不良数量",
  );
  const values = outsource
    ? undefined
    : await validateReport(ctx, op, memberId, p);
  const defects = await reasons(ctx, p, defectQty);
  check(op.status !== "done" || cmp(goodQty, "0") > 0, "工序已完成");
  const good = add(op.goodQty, goodQty),
    bad = add(op.defectQty, defectQty);
  const ceiling = mul(op.planQty, add("1", settings.overReportRatio));
  check(
    settings.allowOverReport || cmp(good, ceiling) <= 0,
    "累计良品数超过工序计划上限",
  );
  const ops = await operations(ctx, order._id);
  const previous = ops.find((o) => o._id === op.prevOperationId),
    next = ops.find((o) => o.prevOperationId === op._id);
  if (previous) {
    check(previous.status === "done", "前道工序未完成");
    check(
      cmp(mul(good, previous.planQty), mul(previous.goodQty, op.planQty)) <= 0,
      "累计良品数不能超过前道可流转数量",
    );
  }
  const late = p.late === true;
  check(!late || settings.allowLateReport, "工厂未开启补报");
  const endedAt = p.endedAt == null ? now : num(p, "endedAt");
  const startedAt =
    p.startedAt == null ? session?.startedAt : num(p, "startedAt");
  check(
    endedAt > 0 &&
      endedAt <= now + 60000 &&
      (!session || endedAt >= session.startedAt || late),
    "结束时间无效",
  );
  check(
    startedAt === undefined || (startedAt > 0 && startedAt <= endedAt),
    "开始时间不能晚于结束时间",
  );
  const durationMinutes =
    startedAt === undefined ? "0" : div(String(endedAt - startedAt), "60000");
  check(
    outsource || op.wageMode !== "time" || cmp(durationMinutes, "0") > 0,
    "计时报工需要有效的起止时间",
  );
  const unitRate = outsource
    ? "0"
    : op.wageMode === "piece"
      ? op.pieceRate
      : op.hourRate;
  const wageAmount = wage(op.wageMode, unitRate, goodQty, durationMinutes);
  const pending = !outsource && (settings.requireReportApproval || late);
  const reportLogId = await ctx.db.insert("reportLogs", {
    requestId: text(p, "requestId"),
    no: await nextNo(ctx, "BG"),
    workOrderId: order._id,
    operationId: op._id,
    memberId,
    lineId,
    goodQty,
    defectQty,
    defects,
    values,
    startedAt,
    endedAt,
    durationMinutes,
    wageMode: op.wageMode,
    unitRate,
    wageAmount,
    late,
    approval: pending ? "pending" : "approved",
    approvedAt: pending ? undefined : now,
    reversed: false,
    createdAt: now,
  });
  await recordOutput(
    ctx,
    actor,
    order,
    op,
    reportLogId,
    goodQty,
    defectQty,
    !next,
    settings,
  );
  const done = cmp(good, op.planQty) >= 0,
    nextOperationReady = done && next?.status === "locked";
  for (const s of sessions) {
    if (done || s._id === session?._id)
      await ctx.db.patch("workSessions", s._id, {
        endedAt: late || s._id !== session?._id ? now : endedAt,
      });
  }
  await ctx.db.patch("workOrderOperations", op._id, {
    goodQty: good,
    defectQty: bad,
    status: done
      ? "done"
      : sessions.some((s) => s._id !== session?._id)
        ? "running"
        : "ready",
    lineId,
    version: op.version + 1,
  });
  if (nextOperationReady) {
    await ctx.db.patch("workOrderOperations", next._id, {
      status: "ready",
      version: next.version + 1,
    });
    for (const worker of next.assigneeMemberIds)
      await notify(
        ctx,
        worker,
        order.no + " · " + next.processName + " 待接单",
      );
  }
  if (pending)
    await supervisors(ctx, order.no + " · " + op.processName + " 报工待审批");
  await ctx.db.patch("workOrders", order._id, {
    goodQty: next ? order.goodQty : good,
    finishedQty: next ? order.finishedQty : good,
    defectQty: add(order.defectQty, defectQty),
    version: order.version + 1,
  });
  return {
    id: reportLogId,
    wageAmount,
    nextOperationReady,
    operationProgress: div(mul(good, "100"), op.planQty, 2),
  };
}

export function reportOutsource(ctx: MutationCtx, actor: Actor, p: Payload) {
  return report(ctx, actor, "report", { ...p, defectQty: "0" }, true);
}
async function review(
  ctx: MutationCtx,
  actor: Actor,
  action: string,
  p: Payload,
) {
  const log = await ctx.db.get(
    "reportLogs",
    await id(ctx, "reportLogs", p.reportLogId),
  );
  check(log && !log.reversalOf && !log.reversed, "报工记录已冲销或不可用");
  const { order, op } = await load(ctx, log);
  check(!op.isOutsource, "委外报工需核对委外收货记录");
  const now = Date.now();
  if (action !== "reverse") {
    check(log.approval === "pending", "报工已审批");
    check(
      canManage(actor) || (log.wageMode === "time" && !log.late),
      "财务仅可审批计时工资",
    );
    await ctx.db.patch("reportLogs", log._id, {
      approval: action === "approve" ? "approved" : "rejected",
      approvedAt: now,
      approvedBy: actor.id,
    });
    await notify(
      ctx,
      log.memberId,
      log.no + (action === "approve" ? " 审批通过" : " 审批驳回"),
    );
    return { id: log._id };
  }
  check(
    order.status === "running" || order.status === "finished",
    "工单状态不允许冲销",
  );
  const goodQty = sub(op.goodQty, log.goodQty),
    defectQty = sub(op.defectQty, log.defectQty);
  check(cmp(goodQty, "0") >= 0 && cmp(defectQty, "0") >= 0, "工序数量异常");
  const next = (await operations(ctx, order._id)).find(
    (o) => o.prevOperationId === op._id,
  );
  const done = cmp(goodQty, op.planQty) >= 0;
  if (next && !done) {
    check(
      ["ready", "locked"].includes(next.status) &&
        cmp(add(next.goodQty, next.defectQty), "0") === 0,
      "请先冲销后道报工并结束作业",
    );
    await ctx.db.patch("workOrderOperations", next._id, {
      status: "locked",
      version: next.version + 1,
    });
  } else if (next)
    check(
      cmp(mul(next.goodQty, op.planQty), mul(goodQty, next.planQty)) <= 0,
      "请先冲销后道报工",
    );
  const reversal = await ctx.db.insert("reportLogs", {
    no: await nextNo(ctx, "CX"),
    operationId: op._id,
    workOrderId: order._id,
    memberId: log.memberId,
    lineId: log.lineId,
    goodQty: sub("0", log.goodQty),
    defectQty: sub("0", log.defectQty),
    defects: [],
    endedAt: now,
    durationMinutes: "0",
    wageMode: log.wageMode,
    unitRate: log.unitRate,
    wageAmount: sub("0", log.wageAmount),
    approval: "approved",
    approvedBy: actor.id,
    approvedAt: now,
    late: false,
    reversed: true,
    reversalOf: log._id,
    requestId: text(p, "requestId"),
    createdAt: now,
  });
  await reverseStock(ctx, actor, log._id, reversal);
  await ctx.db.patch("reportLogs", log._id, { reversed: true });
  await ctx.db.patch("workOrderOperations", op._id, {
    goodQty,
    defectQty,
    status: done
      ? "done"
      : (await openSessions(ctx, op)).length
        ? "running"
        : "ready",
    version: op.version + 1,
  });
  await ctx.db.patch("workOrders", order._id, {
    status: "running",
    actualEnd: undefined,
    finishedQty: next ? order.finishedQty : goodQty,
    goodQty: next ? order.goodQty : goodQty,
    defectQty: sub(order.defectQty, log.defectQty),
    version: order.version + 1,
  });
  return { id: reversal };
}

async function refreshRates(ctx: MutationCtx) {
  const logs = await ctx.db
    .query("reportLogs")
    .withIndex("by_approval_time", (q) => q.eq("approval", "pending"))
    .collect();
  let count = 0;
  for (const log of logs) {
    if (log.reversed || log.reversalOf) continue;
    const { op, order } = await load(ctx, log);
    const process = await ctx.db.get("processes", op.processId);
    check(process);
    const price = await rates(ctx, order.itemId, process);
    const unitRate =
      log.wageMode === "piece" ? price.pieceRate : price.hourRate;
    await ctx.db.patch("reportLogs", log._id, {
      unitRate,
      wageAmount: wage(
        log.wageMode,
        unitRate,
        log.goodQty,
        log.durationMinutes,
      ),
    });
    count++;
  }
  return { count };
}
export async function production(
  ctx: MutationCtx,
  actor: Actor,
  action: string,
  p: Payload,
) {
  if (action === "createOrder") {
    if (p.orders !== undefined) {
      check(
        Array.isArray(p.orders) &&
          p.orders.length > 0 &&
          p.orders.length <= 100,
        "单次可导入 1 至 100 张工单",
      );
      const ids = [];
      for (const entry of p.orders)
        ids.push(await createOrder(ctx, actor, payload(entry)));
      return { id: ids[0], ids };
    }
    return { id: await createOrder(ctx, actor, p) };
  }
  if (
    [
      "release",
      "finish",
      "cancel",
      "withdraw",
      "deleteOrder",
      "urgent",
    ].includes(action)
  ) {
    const targets = p.workOrderIds ?? [p.workOrderId];
    check(
      Array.isArray(targets) &&
        targets.length > 0 &&
        targets.length <= 100 &&
        new Set(targets).size === targets.length,
      "请选择 1 至 100 张不同的工单",
    );
    const ids = [];
    for (const value of targets) ids.push(await transition(ctx, action, value));
    return { id: ids[0], ids };
  }
  if (action === "claim" || action === "dispatch") {
    const { op, order } = await load(ctx, p);
    return assign(ctx, actor, op, order, p, action === "claim");
  }
  if (action === "stock") {
    const warehouseId = await id(ctx, "warehouses", p.warehouseId);
    check(
      (await ctx.db.get("warehouses", warehouseId))?.kind !== "outsource",
      "外协仓仅允许委外单据过账",
    );
    check(
      [
        "purchaseIn",
        "otherIn",
        "returnIn",
        "pickOut",
        "salesOut",
        "supplementOut",
        "otherOut",
      ].includes(text(p, "bizType")) && !p.reportLogId,
      "该业务必须由源单过账",
    );
    return { id: await postStock(ctx, actor, p) };
  }
  if (action === "refreshRates") return refreshRates(ctx);
  if (["approve", "reject", "reverse"].includes(action))
    return review(ctx, actor, action, p);
  check(["start", "pause", "report"].includes(action), "未知生产操作");
  return report(ctx, actor, action, p);
}
