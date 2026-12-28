import { businessError } from "arcubase/server";
import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import type { MemberId } from "./authz.js";
import { components } from "../_generated/api.js";
import {
  DEFAULT_LOST_REASONS,
  DEFAULT_ROLE_MATRIX,
  DEFAULT_STAGES,
} from "./constants.js";

export async function getUseLeads(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const row = await ctx.db
    .query("crmSettings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  return row ? row.useLeads : true;
}

export async function ensureBaseConfig(
  ctx: MutationCtx,
  actorMemberId?: string,
) {
  const existingSetting = await ctx.db
    .query("crmSettings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  if (!existingSetting) {
    await ctx.db.insert("crmSettings", {
      key: "default",
      useLeads: true,
      updatedAt: Date.now(),
      updatedByMemberId: actorMemberId,
    });
  }

  const stages = await ctx.db.query("stages").collect();
  if (stages.length === 0) {
    for (const s of DEFAULT_STAGES) {
      await ctx.db.insert("stages", { ...s });
    }
  }

  const reasons = await ctx.db.query("lostReasons").collect();
  if (reasons.length === 0) {
    for (const r of DEFAULT_LOST_REASONS) {
      await ctx.db.insert("lostReasons", { ...r });
    }
  }

  const roles = await ctx.runQuery(components.permissions.api.listRoles, {});
  const roleIds = new Map(roles.map((role) => [role.key, role._id]));
  for (const [key, spec] of Object.entries(DEFAULT_ROLE_MATRIX)) {
    if (roleIds.has(key)) continue;
    const roleId = await ctx.runMutation(components.permissions.api.createRole, {
      key,
      name: spec.name,
      initialPermissions: Object.entries(spec.permissions).map(([permission, scope]) => ({ permission, scope })),
    });
    roleIds.set(key, roleId);
  }
  return roleIds;
}

export async function getSortedStages(ctx: QueryCtx | MutationCtx): Promise<Doc<"stages">[]> {
  const rows = await ctx.db.query("stages").withIndex("by_sortOrder").collect();
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function getFirstOpenStage(ctx: QueryCtx | MutationCtx): Promise<Doc<"stages">> {
  const stages = await getSortedStages(ctx);
  const first = stages.find((s) => s.active && !s.isWon);
  if (!first) throw businessError("系统未配置启用的进行中阶段");
  return first;
}

export async function getWonStage(ctx: QueryCtx | MutationCtx): Promise<Doc<"stages">> {
  const stages = await getSortedStages(ctx);
  const won = stages.find((s) => s.active && s.isWon);
  if (!won) throw businessError("系统未配置启用的赢单阶段");
  return won;
}

export async function appendNote(
  ctx: Pick<MutationCtx, "db">,
  args: {
    targetType: "lead" | "customer";
    targetId: string;
    kind: "note" | "activity" | "system";
    body: string;
    author: { _id: string; name: string };
  },
): Promise<Id<"notes">> {
  return ctx.db.insert("notes", {
    targetType: args.targetType,
    targetId: args.targetId,
    kind: args.kind,
    body: args.body,
    authorMemberId: args.author._id,
    authorNameSnapshot: args.author.name,
    createdAt: Date.now(),
  });
}

export async function writeAuditLog(
  ctx: MutationCtx,
  args: {
    actor: { _id: string; name: string };
    action: string;
    targetType: string;
    targetId: string;
    beforeSummary?: string;
    afterSummary?: string;
    result: "success" | "denied";
  },
): Promise<Id<"auditLogs">> {
  return ctx.db.insert("auditLogs", {
    actorMemberId: args.actor._id,
    actorNameSnapshot: args.actor.name,
    action: args.action,
    targetType: args.targetType,
    targetId: args.targetId,
    beforeSummary: args.beforeSummary,
    afterSummary: args.afterSummary,
    result: args.result,
    createdAt: Date.now(),
  });
}

export async function getMemberNameMap(
  ctx: Pick<QueryCtx, "runQuery">,
): Promise<Map<string, { name: string; status: "active" | "departed" }>> {
  const members = await ctx.runQuery(components.organization.api.listMembers, {});
  const map = new Map<string, { name: string; status: "active" | "departed" }>();
  for (const m of members) {
    map.set(m._id, { name: m.name, status: m.status });
  }
  return map;
}

export async function getMemberPrimaryDepartmentName(
  ctx: Pick<QueryCtx, "runQuery">,
  memberId: MemberId,
): Promise<string> {
  const member = await ctx.runQuery(components.organization.api.getMember, { memberId });
  let deptId = member?.departmentId;
  if (!deptId) {
    const rels = await ctx.runQuery(components.organization.api.getMemberDepartments, { memberId });
    deptId = rels[0]?.departmentId;
  }
  if (!deptId) return "未分配部门";
  const dept = await ctx.runQuery(components.organization.api.getDepartment, { departmentId: deptId });
  return dept?.name ?? "未分配部门";
}
