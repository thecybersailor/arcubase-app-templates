import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import type { Id } from "./_generated/dataModel.js";
import { mutation, query } from "./_generated/server.js";
import {
  assertActiveMember,
  assertOwnerInScope,
  isOwnerInScope,
  requirePermission,
  resolveActor,
} from "./lib/authz.js";
import { NOT_FOUND_OR_FORBIDDEN } from "./lib/constants.js";
import { appendNote, getMemberNameMap } from "./lib/helpers.js";

const TYPE_LABEL: Record<string, string> = {
  call: "电话",
  meeting: "会议",
  email: "邮件",
  todo: "待办",
};

export const list = query({
  args: {
    onlyPending: v.optional(v.boolean()),
    assigneeMemberId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.activity.read");

    const [rows, memberMap, leads, customers] = await Promise.all([
      ctx.db.query("activities").collect(),
      getMemberNameMap(ctx),
      ctx.db.query("leads").collect(),
      ctx.db.query("customers").collect(),
    ]);

    const leadMap = new Map(leads.map((l) => [l._id as string, l]));
    const customerMap = new Map(customers.map((c) => [c._id as string, c]));

    const out = [];
    for (const row of rows) {
      if (args.onlyPending && row.doneAt !== undefined) continue;
      if (args.assigneeMemberId && row.assigneeMemberId !== args.assigneeMemberId) continue;

      const targetOwner =
        row.targetType === "lead"
          ? leadMap.get(row.targetId)?.ownerMemberId ?? null
          : customerMap.get(row.targetId)?.ownerMemberId ?? null;

      const visible =
        scope.all ||
        row.assigneeMemberId === actor.member._id ||
        isOwnerInScope(scope, row.assigneeMemberId) ||
        isOwnerInScope(scope, targetOwner);
      if (!visible) continue;

      const targetName =
        row.targetType === "lead"
          ? leadMap.get(row.targetId)?.name ?? "已删除记录"
          : customerMap.get(row.targetId)?.name ?? "已删除客户";

      out.push({
        ...row,
        targetName,
        assigneeName: memberMap.get(row.assigneeMemberId)?.name ?? "未知成员",
      });
    }

    out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return out;
  },
});

export const create = mutation({
  args: {
    targetType: v.union(v.literal("lead"), v.literal("customer")),
    targetId: v.string(),
    type: v.union(
      v.literal("call"),
      v.literal("meeting"),
      v.literal("email"),
      v.literal("todo"),
    ),
    summary: v.string(),
    dueDate: v.string(),
    assigneeMemberId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.activity.write");

    const summary = args.summary.trim();
    if (!summary) throw businessError("跟进内容摘要不能为空");
    if (!args.dueDate.trim()) throw businessError("请选择截止日期");

    if (args.targetType === "lead") {
      const lead = await ctx.db.get("leads", args.targetId as Id<"leads">);
      if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      assertOwnerInScope(scope, lead.ownerMemberId);
    } else {
      const customer = await ctx.db.get("customers", args.targetId as Id<"customers">);
      if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      assertOwnerInScope(scope, customer.ownerMemberId);
    }

    const assigneeId = args.assigneeMemberId ?? actor.member._id;
    await assertActiveMember(ctx, assigneeId, "活动执行人");

    const activityId = await ctx.db.insert("activities", {
      targetType: args.targetType,
      targetId: args.targetId,
      type: args.type,
      summary,
      dueDate: args.dueDate.trim(),
      assigneeMemberId: assigneeId,
      createdByMemberId: actor.member._id,
      createdAt: Date.now(),
    });
    return { activityId };
  },
});

export const complete = mutation({
  args: {
    activityId: v.id("activities"),
    feedback: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.activity.write");

    const activity = await ctx.db.get("activities", args.activityId);
    if (!activity) throw businessError(NOT_FOUND_OR_FORBIDDEN);

    let targetOwner: string | null = null;
    if (activity.targetType === "lead") {
      const lead = await ctx.db.get("leads", activity.targetId as Id<"leads">);
      targetOwner = lead?.ownerMemberId ?? null;
    } else {
      const customer = await ctx.db.get("customers", activity.targetId as Id<"customers">);
      targetOwner = customer?.ownerMemberId ?? null;
    }

    const canComplete =
      activity.assigneeMemberId === actor.member._id ||
      isOwnerInScope(scope, targetOwner);
    if (!canComplete) {
      throw businessError(NOT_FOUND_OR_FORBIDDEN);
    }

    if (activity.doneAt !== undefined) {
      throw businessError("该跟进活动已完成");
    }

    const feedback = args.feedback?.trim() || undefined;
    const now = Date.now();
    await ctx.db.patch("activities", args.activityId, {
      doneAt: now,
      feedback,
    });

    await appendNote(ctx, {
      targetType: activity.targetType,
      targetId: activity.targetId,
      kind: "activity",
      body: `完成${TYPE_LABEL[activity.type] ?? "跟进"}「${activity.summary}」${feedback ? `：${feedback}` : ""}`,
      author: actor.member,
    });

    return { activityId: args.activityId, doneAt: now };
  },
});
