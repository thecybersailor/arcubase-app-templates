import { secondary } from "./lib/secondary.js";
import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { components, internal } from "./_generated/api.js";
import { query, mutation, internalMutation } from "./_generated/server.js";
import type { TableName } from "./_generated/dataModel.js";
import schema from "./schema.js";
import type { QueryCtx, MutationCtx } from "./_generated/server.js";
import { identify, type Actor } from "./lib/core.js";
import { audit } from "./lib/audit.js";
import { check, Refusal } from "./lib/errors.js";
import { production } from "./lib/production.js";
import { planning } from "./lib/planning.js";
import { extra } from "./lib/extra.js";

export const messages = query({
  args: { cursor: v.union(v.null(), v.string()) },
  handler: async (ctx, { cursor }) => {
    const me = await identify(ctx);
    if (!me) return null;
    const result = await ctx.runQuery(components.inbox.api.listForRecipient, {
      recipientId: me.id,
      limit: 50,
      cursor,
    });
    return {
      page: result.page.map((m) => ({
        id: m.messageId,
        title: m.title,
        read: !m.isUnread,
      })),
      next: result.isDone ? null : result.continueCursor,
    };
  },
});

function visibility(me: Actor) {
  const has = (...roles: string[]) =>
    me.roles.some((r) => r === "admin" || roles.includes(r));
  const own = !has(
    "planner",
    "supervisor",
    "warehouse",
    "finance",
    "qc",
    "sales",
  );

  return { has, own };
}

async function visibleProduction(ctx: QueryCtx, me: Actor) {
  const { own } = visibility(me);
  const allowedProcesses = new Set(
    (await ctx.db.query("processes").collect())
      .filter((t) => !t.reporterIds || t.reporterIds.includes(me.id))
      .map((t) => t._id),
  );
  const workOrderOperations = (
    await ctx.db.query("workOrderOperations").collect()
  ).filter(
    (op) =>
      !own ||
      op.assigneeMemberIds.includes(me.id) ||
      (op.claimable && allowedProcesses.has(op.processId)),
  );
  const visible = new Set(workOrderOperations.map((op) => op.workOrderId));
  const workOrders = (await ctx.db.query("workOrders").collect()).filter(
    (o) => !own || visible.has(o._id),
  );
  return { workOrders, workOrderOperations, allowedProcesses };
}

export const searchWorkOrders = query({
  args: {
    number: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal("notStarted"),
        v.literal("running"),
        v.literal("finished"),
        v.literal("cancelled"),
      ),
    ),
    overdue: v.optional(v.boolean()),
  },
  handler: async (ctx, filters) => {
    const me = await identify(ctx);
    if (!me) return null;
    const { workOrders } = await visibleProduction(ctx, me);
    const now = Date.now();
    const number = filters.number?.toLowerCase() ?? "";
    return workOrders
      .filter(
        (o) =>
          o.no.toLowerCase().includes(number) &&
          (!filters.status || o.status === filters.status),
      )
      .map((o) => ({
        workOrderId: o._id,
        number: o.no,
        status: o.status,
        planQty: o.planQty,
        goodQty: o.goodQty,
        defectQty: o.defectQty,
        planEnd: o.planEnd ?? null,
        overdue:
          !!o.planEnd &&
          o.planEnd < now &&
          (o.status === "notStarted" || o.status === "running"),
      }))
      .filter(
        (o) => filters.overdue === undefined || o.overdue === filters.overdue,
      );
  },
});

export const myTasks = query({
  args: { claimable: v.optional(v.boolean()) },
  handler: async (ctx, { claimable }) => {
    const me = await identify(ctx);
    if (!me) return null;
    if (claimable && !(await identify(ctx, "claim"))) return [];
    const { workOrders, workOrderOperations, allowedProcesses } =
      await visibleProduction(ctx, me);
    const orders = new Map(workOrders.map((o) => [o._id, o]));
    return workOrderOperations.flatMap((op) => {
      const order = orders.get(op.workOrderId);
      if (
        !order ||
        (order.status !== "running" && order.status !== "notStarted") ||
        op.status === "done"
      )
        return [];
      if (
        claimable
          ? !(
              order.status === "running" &&
              !op.isOutsource &&
              (op.status === "ready" || op.status === "paused") &&
              op.claimable &&
              !op.assigneeMemberIds.length &&
              allowedProcesses.has(op.processId)
            )
          : !op.assigneeMemberIds.includes(me.id)
      )
        return [];
      return [
        {
          operationId: op._id,
          workOrderId: order._id,
          number: order.no,
          processName: op.processName,
          status: op.status,
          planQty: op.planQty,
          goodQty: op.goodQty,
          defectQty: op.defectQty,
        },
      ];
    });
  },
});

export const snapshot = query({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const me = await identify(ctx);
    if (!me) return null;
    const { has, own } = visibility(me);
    const members = [];
    for (const m of await ctx.runQuery(
      components.organization.api.listMembers,
      {},
    )) {
      if (m.status !== "active" || (own && m._id !== me.id)) continue;
      const roles = (
        await ctx.runQuery(components.permissions.api.listMemberRoles, {
          memberId: m._id,
          activeOnly: true,
        })
      ).map((r) => r.key);
      members.push({ id: m._id, name: m.name, roles });
    }
    const { unreadCount } = await ctx.runQuery(
      components.inbox.api.getUnreadCount,
      { recipientId: me.id },
    );
    const tables = Object.keys(schema.tables) as TableName[];
    const rows: Record<string, unknown[]> = {};
    for (const t of tables) {
      if (
        [
          "sequences",
          "savedFilters",
          "wageAdjustments",
          "workOrderOperations",
          "workOrders",
          "reportLogs",
          "workSessions",
          "operationAssignments",
        ].includes(t) ||
        (own &&
          ![
            "settings",
            "items",
            "lines",
            "processes",
            "defectReasons",
            "workshops",
          ].includes(t)) ||
        (t === "rates" && !has("finance", "planner", "supervisor"))
      ) {
        rows[t] = [];
        continue;
      }
      rows[t] = await ctx.db.query(t).collect();
    }
    const { workOrders, workOrderOperations } = await visibleProduction(
      ctx,
      me,
    );
    const reports = (await ctx.db.query("reportLogs").collect()).filter(
      (r) => has("finance", "supervisor") || r.memberId === me.id,
    );
    const workSessions = (await ctx.db.query("workSessions").collect()).filter(
      (s) => has("finance", "supervisor") || s.memberId === me.id,
    );
    const operationAssignments = (
      await ctx.db.query("operationAssignments").collect()
    ).filter((a) => !own || a.memberId === me.id);
    return {
      ...rows,
      workOrderOperations,
      workOrders,
      reportLogs: reports,
      workSessions,
      operationAssignments,
      me,
      members,
      unreadCount,
      canViewInventory: !own,
    };
  },
});
const args = { action: v.string(), payload: v.string(), requestId: v.string() };
export const apply = internalMutation({
  args: {
    ...args,
    actor: v.object({
      id: v.string(),
      roles: v.array(v.string()),
      name: v.string(),
    }),
  },
  returns: v.string(),
  handler: async (
    ctx,
    { action, actor, requestId, payload },
  ): Promise<string> => {
    try {
      const input = JSON.parse(payload);
      check(
        input && typeof input === "object" && !Array.isArray(input),
        "无效的表单数据",
      );
      const p = { ...input, requestId };
      if (
        ["sale", "mrp", "releasePlan", "receivePurchase", "schedule"].includes(
          action,
        )
      )
        return JSON.stringify(await planning(ctx, actor, action, p));
      if (["inspect", "send", "receive"].includes(action))
        return JSON.stringify(await secondary(ctx, actor, action, p));
      if (["master", "settings", "read", "template"].includes(action))
        return JSON.stringify(await extra(ctx, actor, action, p));
      return JSON.stringify(await production(ctx, actor, action, p));
    } catch (e) {
      if (e instanceof Refusal)
        throw businessError(e.message, { code: "INVALID_INPUT" });
      if (e instanceof SyntaxError)
        throw businessError("数据格式无效", { code: "INVALID_INPUT" });
      throw e;
    }
  },
});
export const execute = mutation({
  args,
  returns: v.string(),
  handler: executeOperation,
});

export const claimTask = mutation({
  args: { operationId: v.id("workOrderOperations"), requestId: v.string() },
  returns: v.union(
    v.object({ id: v.id("workOrderOperations") }),
    v.object({ error: v.string() }),
  ),
  handler: async (ctx, { operationId, requestId }) =>
    JSON.parse(
      await executeOperation(ctx, {
        action: "claim",
        payload: JSON.stringify({ operationId }),
        requestId,
      }),
    ),
});

async function executeOperation(
  ctx: MutationCtx,
  input: { action: string; payload: string; requestId: string },
): Promise<string> {
  const { requestId, action, payload } = input;
  const actor = await identify(ctx, action);
  if (
    !actor ||
    !/^[-a-zA-Z0-9_.:]{1,128}$/.test(requestId) ||
    payload.length > 200000
  ) {
    await audit(ctx, actor?.id, "mes.denied", "invalid", "failed", "denied");
    return JSON.stringify({ error: "无权执行该操作或请求无效" });
  }
  const receipts = components.idempotency.api;
  const digest = bytesToHex(
    sha256(new TextEncoder().encode(JSON.stringify([action, payload]))),
  );
  const ticket = await ctx.runMutation(receipts.begin, {
    scope: actor.id,
    operation: "mes.execute",
    key: requestId,
  });
  if (ticket.status === "replayed") {
    const previous = ticket.result as { digest: string; result: string };
    if (previous.digest !== digest)
      return JSON.stringify({ error: "请求号已用于其他输入" });
    return previous.result;
  }
  let result: string;
  try {
    result = await ctx.runMutation(internal.mes.apply, { ...input, actor });
  } catch (error) {
    if (!(error instanceof Error && "business" in error)) throw error;
    result = JSON.stringify({ error: error.message });
  }
  const data = JSON.parse(result);
  await audit(
    ctx,
    actor.id,
    "mes." + action,
    requestId,
    data.error ? "failed" : "success",
    data.error ? "refused" : "succeeded",
    data.id,
    { digest },
  );
  await ctx.runMutation(receipts.complete, {
    recordId: ticket.recordId,
    attemptCount: ticket.attemptCount,
    result: { digest, result },
    ttlMs: null,
  });
  return result;
}
