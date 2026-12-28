import { start, approve, reject, retract as retractProcess, type Process } from "@arcubase-packages/workflow";
import { businessError, type FunctionArgs } from "arcubase/server";
import { v } from "arcubase/values";
import type { Id } from "./_generated/dataModel.js";
import { mutation, query, type QueryCtx } from "./_generated/server.js";
import {
  type MemberId,
  assertActiveMember,
  assertOwnerInScope,
  requirePermission,
  resolveActor,
} from "./lib/authz.js";
import { components } from "./_generated/api.js";
import { NOT_FOUND_OR_FORBIDDEN } from "./lib/constants.js";
import { appendNote } from "./lib/helpers.js";
import {
  crmTransferDef,
  crmTransferHandlers,
  type TransferWorkflowData,
} from "./lib/transferWorkflow.js";

type Transfer = Process<TransferWorkflowData, typeof components.transferWorkflow.$instance>;
type TransferId = FunctionArgs<typeof components.transferWorkflow.api.get>["processId"];

async function getTransfer(ctx: Pick<QueryCtx, "runQuery">, processId: string) {
  return await ctx.runQuery(components.transferWorkflow.api.get, {
    processId: processId as TransferId,
  }) as Transfer | null;
}

export const listInbox = query({
  args: {},
  handler: async (ctx) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.approval.read");

    const pendingTasks = await ctx.runQuery(components.transferWorkflow.api.inbox, { assignee: actor.member._id });
    const processes = await ctx.runQuery(components.transferWorkflow.api.list, {}) as Transfer[];
    const byId = new Map(processes.map((proc) => [proc.id, proc]));
    const pendingForMe = [];
    for (const task of pendingTasks) {
      const proc = byId.get(task.processId);
      if (!proc) continue;
      pendingForMe.push({
        processId: proc.id,
        taskId: task.taskId,
        nodeId: task.nodeId,
        status: proc.status,
        data: proc.data,
        history: proc.history,
      });
    }

    const myRequests = [];
    const allProcesses = [];
    for (const proc of processes) {
      const item = {
        processId: proc.id,
        status: proc.status,
        owner: proc.owner,
        data: proc.data,
        tasks: proc.tasks,
        history: proc.history,
      };
      if (proc.owner === actor.member._id) {
        myRequests.push(item);
      }
      if (scope.all) {
        allProcesses.push(item);
      }
    }

    const byLatest = (
      a: { history: { now: number }[] },
      b: { history: { now: number }[] },
    ) => (b.history[b.history.length - 1]?.now ?? 0) - (a.history[a.history.length - 1]?.now ?? 0);

    pendingForMe.sort(byLatest);
    myRequests.sort(byLatest);
    allProcesses.sort(byLatest);

    return { pendingForMe, myRequests, allProcesses };
  },
});

export const request = mutation({
  args: {
    targetType: v.union(v.literal("lead"), v.literal("customer")),
    targetId: v.string(),
    fromMemberId: v.string(),
    toMemberId: v.string(),
    reason: v.string(),
    cascadeOpenLeads: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const perm =
      args.targetType === "lead"
        ? "crm.lead.transfer.request"
        : "crm.customer.transfer.request";
    const scope = await requirePermission(ctx, actor, perm);

    const reason = args.reason.trim();
    if (!reason) throw businessError("请填写转移原因");
    if (args.fromMemberId === args.toMemberId) {
      throw businessError("目标负责人不能与当前负责人相同");
    }

    const toMember = await assertActiveMember(ctx, args.toMemberId, "目标负责人");
    const fromMember = await ctx.runQuery(components.organization.api.getMember, { memberId: args.fromMemberId as MemberId });

    let targetName = "";
    if (args.targetType === "lead") {
      const lead = await ctx.db.get("leads", args.targetId as Id<"leads">);
      if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      assertOwnerInScope(scope, lead.ownerMemberId);
      if (lead.pendingTransferProcessId) {
        throw businessError("该记录存在审批中的转移申请");
      }
      if (lead.ownerMemberId !== args.fromMemberId) {
        throw businessError("当前负责人已变更，请刷新后重试");
      }
      targetName = lead.name;
    } else {
      const customer = await ctx.db.get("customers", args.targetId as Id<"customers">);
      if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      assertOwnerInScope(scope, customer.ownerMemberId);
      if (customer.pendingTransferProcessId) {
        throw businessError("该客户存在审批中的转移申请");
      }
      if (customer.ownerMemberId !== args.fromMemberId) {
        throw businessError("当前负责人已变更，请刷新后重试");
      }
      targetName = customer.name;
    }

    const data: TransferWorkflowData = {
      targetType: args.targetType,
      targetId: args.targetId,
      targetName,
      fromMemberId: args.fromMemberId,
      fromMemberName: fromMember?.name ?? "原负责人",
      toMemberId: toMember._id,
      toMemberName: toMember.name,
      requesterMemberId: actor.member._id,
      requesterName: actor.member.name,
      reason,
      cascadeOpenLeads: Boolean(args.cascadeOpenLeads),
    };

    const proc = await start(ctx, components.transferWorkflow, crmTransferDef, crmTransferHandlers, {
      owner: actor.member._id,
      data,
      now: Date.now(),
    });

    if (args.targetType === "lead") {
      await ctx.db.patch("leads", args.targetId as Id<"leads">, {
        pendingTransferProcessId: proc.id,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.patch("customers", args.targetId as Id<"customers">, {
        pendingTransferProcessId: proc.id,
        updatedAt: Date.now(),
      });
    }

    await appendNote(ctx, {
      targetType: args.targetType,
      targetId: args.targetId,
      kind: "system",
      body: `${actor.member.name} 发起转移审批：申请转交给 ${toMember.name}（原因：${reason}）`,
      author: actor.member,
    });

    return { processId: proc.id, status: proc.status };
  },
});

export const decide = mutation({
  args: {
    processId: v.string(),
    taskId: v.string(),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.approval.decide");

    const proc = await getTransfer(ctx, args.processId);
    if (!proc) throw businessError(NOT_FOUND_OR_FORBIDDEN);

    const task = proc.tasks.find((t) => t.id === args.taskId && t.status === "pending");
    if (!task || task.assignee !== actor.member._id) {
      throw businessError("当前审批任务不存在或未指派给您");
    }

    const comment = args.comment?.trim();
    if (args.decision === "reject" && !comment) {
      throw businessError("拒绝转移审批时必须填写审批意见");
    }

    const now = Date.now();
    if (args.decision === "approve") {
      const next = await approve(ctx, components.transferWorkflow, proc.id, crmTransferHandlers, {
        actor: actor.member._id,
        taskId: args.taskId,
        comment,
        now,
      });
      return { processId: next.id, status: next.status };
    }

    const next = await reject(ctx, components.transferWorkflow, proc.id, crmTransferHandlers, {
      actor: actor.member._id,
      taskId: args.taskId,
      comment,
      now,
    });

    if (proc.data.targetType === "lead") {
      const lead = await ctx.db.get("leads", proc.data.targetId as Id<"leads">);
      if (lead && lead.pendingTransferProcessId === args.processId) {
        await ctx.db.patch("leads", lead._id, {
          pendingTransferProcessId: undefined,
          updatedAt: now,
        });
      }
    } else {
      const customer = await ctx.db.get("customers", proc.data.targetId as Id<"customers">);
      if (customer && customer.pendingTransferProcessId === args.processId) {
        await ctx.db.patch("customers", customer._id, {
          pendingTransferProcessId: undefined,
          updatedAt: now,
        });
      }
    }

    await appendNote(ctx, {
      targetType: proc.data.targetType,
      targetId: proc.data.targetId,
      kind: "system",
      body: `${actor.member.name} 拒绝了转移审批（意见：${comment}）`,
      author: actor.member,
    });

    return { processId: next.id, status: next.status };
  },
});

export const retract = mutation({
  args: {
    processId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.approval.read");

    const proc = await getTransfer(ctx, args.processId);
    if (!proc || proc.owner !== actor.member._id) {
      throw businessError(NOT_FOUND_OR_FORBIDDEN);
    }

    const now = Date.now();
    const next = await retractProcess(ctx, components.transferWorkflow, proc.id, crmTransferHandlers, {
      actor: actor.member._id,
      now,
    });

    if (proc.data.targetType === "lead") {
      const lead = await ctx.db.get("leads", proc.data.targetId as Id<"leads">);
      if (lead && lead.pendingTransferProcessId === args.processId) {
        await ctx.db.patch("leads", lead._id, {
          pendingTransferProcessId: undefined,
          updatedAt: now,
        });
      }
    } else {
      const customer = await ctx.db.get("customers", proc.data.targetId as Id<"customers">);
      if (customer && customer.pendingTransferProcessId === args.processId) {
        await ctx.db.patch("customers", customer._id, {
          pendingTransferProcessId: undefined,
          updatedAt: now,
        });
      }
    }

    await appendNote(ctx, {
      targetType: proc.data.targetType,
      targetId: proc.data.targetId,
      kind: "system",
      body: `${actor.member.name} 撤回了转移审批申请`,
      author: actor.member,
    });

    return { processId: next.id, status: next.status };
  },
});

export const direct = mutation({
  args: {
    targetType: v.union(v.literal("lead"), v.literal("customer")),
    targetId: v.string(),
    fromMemberId: v.string(),
    toMemberId: v.string(),
    reason: v.string(),
    cascadeOpenLeads: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const perm =
      args.targetType === "lead"
        ? "crm.lead.transfer.direct"
        : "crm.customer.transfer.direct";
    const scope = await requirePermission(ctx, actor, perm);

    const reason = args.reason.trim();
    if (!reason) throw businessError("请填写转移原因");
    if (args.fromMemberId === args.toMemberId) {
      throw businessError("目标负责人不能与当前负责人相同");
    }

    const toMember = await assertActiveMember(ctx, args.toMemberId, "目标负责人");
    const fromMember = await ctx.runQuery(components.organization.api.getMember, { memberId: args.fromMemberId as MemberId });
    const now = Date.now();

    if (args.targetType === "lead") {
      const leadId = args.targetId as Id<"leads">;
      const lead = await ctx.db.get("leads", leadId);
      if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      assertOwnerInScope(scope, lead.ownerMemberId);
      if (lead.pendingTransferProcessId) {
        throw businessError("该记录存在审批中的转移申请，请先处理审批");
      }
      if (lead.ownerMemberId !== args.fromMemberId) {
        throw businessError("当前负责人已变更，请刷新");
      }

      await ctx.db.patch("leads", leadId, {
        ownerMemberId: toMember._id,
        updatedAt: now,
      });
      await appendNote(ctx, {
        targetType: "lead",
        targetId: leadId,
        kind: "system",
        body: `${actor.member.name} 直接转移负责人：${fromMember?.name ?? "原负责人"} → ${toMember.name}（原因：${reason}）`,
        author: actor.member,
      });
      return { transferredCount: 1 };
    }

    const customerId = args.targetId as Id<"customers">;
    const customer = await ctx.db.get("customers", customerId);
    if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, customer.ownerMemberId);
    if (customer.pendingTransferProcessId) {
      throw businessError("该客户存在审批中的转移申请，请先处理审批");
    }
    if (customer.ownerMemberId !== args.fromMemberId) {
      throw businessError("当前负责人已变更，请刷新");
    }

    await ctx.db.patch("customers", customerId, {
      ownerMemberId: toMember._id,
      updatedAt: now,
    });

    let cascaded = 0;
    if (args.cascadeOpenLeads) {
      const linked = await ctx.db
        .query("leads")
        .withIndex("by_customer", (q) => q.eq("customerId", customerId))
        .collect();
      for (const lead of linked) {
        if (
          lead.status === "open" &&
          lead.ownerMemberId === args.fromMemberId &&
          !lead.pendingTransferProcessId
        ) {
          await ctx.db.patch("leads", lead._id, {
            ownerMemberId: toMember._id,
            updatedAt: now,
          });
          await appendNote(ctx, {
            targetType: "lead",
            targetId: lead._id,
            kind: "system",
            body: `随客户直接转移：负责人由 ${fromMember?.name ?? "原负责人"} 变更为 ${toMember.name}`,
            author: actor.member,
          });
          cascaded++;
        }
      }
    }

    await appendNote(ctx, {
      targetType: "customer",
      targetId: customerId,
      kind: "system",
      body: `${actor.member.name} 直接转移客户负责人：${fromMember?.name ?? "原负责人"} → ${toMember.name}${cascaded > 0 ? `（连带转移 ${cascaded} 条未关闭的线索或商机）` : ""}（原因：${reason}）`,
      author: actor.member,
    });
    return { transferredCount: 1 + cascaded };
  },
});
