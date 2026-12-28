import type { DataScope } from "@arcubase-packages/permissions";
import { businessError, type FunctionArgs } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { type MemberId, isOwnerInScope, requirePermission, resolveActor } from "./lib/authz.js";
import { components } from "./_generated/api.js";
import { ROLE_KEYS } from "./lib/constants.js";
import {
  getSortedStages,
  getUseLeads,
  writeAuditLog,
} from "./lib/helpers.js";

type RoleId = FunctionArgs<typeof components.permissions.api.getRole>["roleId"];

const dataScopeValidator = v.union(
  v.literal("self"),
  v.literal("department"),
  v.literal("department_tree"),
  v.literal("subordinates"),
  v.literal("all"),
);

export const get = query({
  args: {},
  handler: async (ctx) => {
    const actor = await resolveActor(ctx);
    const [useLeads, stages, lostReasons, leadTagRows, customerTagRows] = await Promise.all([
      getUseLeads(ctx),
      getSortedStages(ctx),
      ctx.db.query("lostReasons").withIndex("by_sortOrder").collect(),
      ctx.runQuery(components.tags.api.list, { system: "leads" }),
      ctx.runQuery(components.tags.api.list, { system: "customers" }),
    ]);
    void actor;
    return {
      useLeads,
      stages,
      lostReasons: lostReasons.sort((a, b) => a.sortOrder - b.sortOrder),
      leadTags: leadTagRows.sort(),
      customerTags: customerTagRows.sort(),
    };
  },
});

export const updateUseLeads = mutation({
  args: { useLeads: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.config.manage");

    const existing = await ctx.db
      .query("crmSettings")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();
    const prev = existing?.useLeads ?? true;
    if (existing) {
      await ctx.db.patch("crmSettings", existing._id, {
        useLeads: args.useLeads,
        updatedAt: Date.now(),
        updatedByMemberId: actor.member._id,
      });
    } else {
      await ctx.db.insert("crmSettings", {
        key: "default",
        useLeads: args.useLeads,
        updatedAt: Date.now(),
        updatedByMemberId: actor.member._id,
      });
    }

    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "settings.updateUseLeads",
      targetType: "crmSettings",
      targetId: "default",
      beforeSummary: `useLeads=${prev}`,
      afterSummary: `useLeads=${args.useLeads}`,
      result: "success",
    });
    return { useLeads: args.useLeads };
  },
});

export const upsertStage = mutation({
  args: {
    stageId: v.optional(v.id("stages")),
    name: v.string(),
    sortOrder: v.float64(),
    defaultProbability: v.float64(),
    isWon: v.boolean(),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.config.manage");

    const name = args.name.trim();
    if (!name) throw businessError("阶段名称不能为空");
    const prob = Math.max(0, Math.min(100, args.defaultProbability));

    if (args.stageId) {
      const current = await ctx.db.get("stages", args.stageId);
      if (!current) throw businessError("阶段不存在");
      const all = await getSortedStages(ctx);
      const nextAll = all.map((s) =>
        s._id === args.stageId
          ? { ...s, name, sortOrder: args.sortOrder, defaultProbability: prob, isWon: args.isWon, active: args.active }
          : s,
      );
      if (!nextAll.some((s) => s.active && !s.isWon)) {
        throw businessError("至少保留一个启用的非赢单阶段");
      }
      if (!nextAll.some((s) => s.active && s.isWon)) {
        throw businessError("至少保留一个启用的赢单阶段");
      }
      await ctx.db.patch("stages", args.stageId, {
        name,
        sortOrder: args.sortOrder,
        defaultProbability: prob,
        isWon: args.isWon,
        active: args.active,
      });
      await writeAuditLog(ctx, {
        actor: actor.member,
        action: "settings.updateStage",
        targetType: "stage",
        targetId: args.stageId,
        beforeSummary: current.name,
        afterSummary: name,
        result: "success",
      });
      return { stageId: args.stageId };
    }

    const stageId = await ctx.db.insert("stages", {
      name,
      sortOrder: args.sortOrder,
      defaultProbability: prob,
      isWon: args.isWon,
      active: args.active,
    });
    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "settings.createStage",
      targetType: "stage",
      targetId: stageId,
      afterSummary: name,
      result: "success",
    });
    return { stageId };
  },
});

export const removeStage = mutation({
  args: { stageId: v.id("stages") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.config.manage");

    const stage = await ctx.db.get("stages", args.stageId);
    if (!stage) throw businessError("阶段不存在");

    const used = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stageId", args.stageId))
      .collect();
    if (used.length > 0) {
      throw businessError("该阶段已被商机引用，禁止删除，请改为停用");
    }

    const remaining = (await getSortedStages(ctx)).filter((s) => s._id !== args.stageId);
    if (!remaining.some((s) => s.active && !s.isWon)) {
      throw businessError("至少保留一个启用的非赢单阶段");
    }
    if (!remaining.some((s) => s.active && s.isWon)) {
      throw businessError("至少保留一个启用的赢单阶段");
    }

    await ctx.db.delete("stages", args.stageId);
    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "settings.removeStage",
      targetType: "stage",
      targetId: args.stageId,
      beforeSummary: stage.name,
      result: "success",
    });
    return { deleted: true };
  },
});

export const upsertLostReason = mutation({
  args: {
    lostReasonId: v.optional(v.id("lostReasons")),
    name: v.string(),
    sortOrder: v.optional(v.float64()),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.config.manage");

    const name = args.name.trim();
    if (!name) throw businessError("丢单原因名称不能为空");

    if (args.lostReasonId) {
      const existing = await ctx.db.get("lostReasons", args.lostReasonId);
      if (!existing) throw businessError("丢单原因不存在");
      await ctx.db.patch("lostReasons", args.lostReasonId, {
        name,
        sortOrder: args.sortOrder ?? existing.sortOrder,
        active: args.active ?? existing.active,
      });
      await writeAuditLog(ctx, {
        actor: actor.member,
        action: "settings.updateLostReason",
        targetType: "lostReason",
        targetId: args.lostReasonId,
        beforeSummary: existing.name,
        afterSummary: name,
        result: "success",
      });
      return { lostReasonId: args.lostReasonId };
    }

    const all = await ctx.db.query("lostReasons").collect();
    const lostReasonId = await ctx.db.insert("lostReasons", {
      name,
      sortOrder: args.sortOrder ?? (all.length + 1) * 10,
      active: args.active ?? true,
    });
    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "settings.createLostReason",
      targetType: "lostReason",
      targetId: lostReasonId,
      afterSummary: name,
      result: "success",
    });
    return { lostReasonId };
  },
});

export const toggleLostReason = mutation({
  args: {
    lostReasonId: v.id("lostReasons"),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.config.manage");

    const existing = await ctx.db.get("lostReasons", args.lostReasonId);
    if (!existing) throw businessError("丢单原因不存在");
    await ctx.db.patch("lostReasons", args.lostReasonId, { active: args.active });
    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "settings.toggleLostReason",
      targetType: "lostReason",
      targetId: args.lostReasonId,
      beforeSummary: `${existing.name}: active=${existing.active}`,
      afterSummary: `${existing.name}: active=${args.active}`,
      result: "success",
    });
    return { lostReasonId: args.lostReasonId, active: args.active };
  },
});

/**
 * 选人列表最小化：仅返回在职成员的基础信息，不暴露 identityKey 或角色配置。
 */
export const listOrgPicker = query({
  args: { forPoolAssignment: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const assignScope = args.forPoolAssignment
      ? await requirePermission(ctx, actor, "crm.lead.assign")
      : null;
    await requirePermission(ctx, actor, "crm.org.read");

    const [members, departments, relations] = await Promise.all([
      ctx.runQuery(components.organization.api.listMembers, {}),
      ctx.runQuery(components.organization.api.listDepartments, {}),
      ctx.runQuery(components.organization.api.listMemberDepartments, {}),
    ]);
    const names = new Map(departments.map((d) => [d._id, d.name]));
    const fallback = new Map<MemberId, typeof relations[number]>();
    for (const relation of relations) {
      const first = fallback.get(relation.memberId);
      const order = relation.sortOrder ?? Infinity;
      const previous = first?.sortOrder ?? Infinity;
      if (!first || order < previous || (order === previous && relation.departmentId < first.departmentId)) {
        fallback.set(relation.memberId, relation);
      }
    }
    const list = members.filter((m) =>
      m.status === "active" && (!assignScope || isOwnerInScope(assignScope, m._id)),
    ).map((m) => {
      const departmentId = m.departmentId ?? fallback.get(m._id)?.departmentId;
      return {
        memberId: m._id,
        name: m.name,
        departmentName: (departmentId && names.get(departmentId)) ?? "未分配部门",
      };
    });
    list.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    return list;
  },
});

export const getOrgTree = query({
  args: {},
  handler: async (ctx) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.org.read");

    const [departments, members, rels] = await Promise.all([
      ctx.runQuery(components.organization.api.listDepartments, {}),
      ctx.runQuery(components.organization.api.listMembers, {}),
      ctx.runQuery(components.organization.api.listMemberDepartments, {}),
    ]);

    const memberMap = new Map<string, typeof members[number]>(members.map((m) => [m._id, m]));
    return {
      departments: departments.map((d) => ({
        _id: d._id,
        name: d.name,
        parentId: d.parentId,
        leaderId: d.leaderId,
        leaderName: d.leaderId ? memberMap.get(d.leaderId)?.name : undefined,
        status: d.status,
        sortOrder: d.sortOrder,
      })),
      members: members.map((m) => ({
        _id: m._id,
        name: m.name,
        status: m.status,
        managerId: m.managerId,
        managerName: m.managerId ? memberMap.get(m.managerId)?.name : undefined,
        departmentIds: rels.filter((r) => r.memberId === m._id).map((r) => r.departmentId),
      })),
    };
  },
});

export const listRoles = query({
  args: {},
  handler: async (ctx) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.role.manage");

    const [roles, rolePermissions, memberRoles, members] = await Promise.all([
      ctx.runQuery(components.permissions.api.listRoles, {}),
      ctx.runQuery(components.permissions.api.listRolePermissions, {}),
      ctx.runQuery(components.permissions.api.listAllMemberRoles, {}),
      ctx.runQuery(components.organization.api.listMembers, {}),
    ]);

    const memberMap = new Map<string, typeof members[number]>(members.map((m) => [m._id, m]));
    return roles.map((role) => ({
      _id: role._id,
      key: role.key,
      name: role.name,
      status: role.status,
      permissions: rolePermissions
        .filter((rp) => rp.roleId === role._id)
        .map((rp) => ({ permission: rp.permission, scope: rp.scope })),
      members: memberRoles
        .filter((mr) => mr.roleId === role._id)
        .map((mr) => ({
          memberId: mr.memberId,
          name: memberMap.get(mr.memberId)?.name ?? "未知成员",
          status: memberMap.get(mr.memberId)?.status ?? "departed",
        })),
    }));
  },
});

export const assignRole = mutation({
  args: {
    memberId: v.string(),
    roleId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.role.manage");

    const member = await ctx.runQuery(components.organization.api.getMember, { memberId: args.memberId as MemberId });
    if (!member || member.status !== "active") {
      throw businessError("仅可为在职成员分配角色");
    }
    const role = await ctx.runQuery(components.permissions.api.getRole, { roleId: args.roleId as RoleId });
    if (!role || role.status !== "active") {
      throw businessError("角色不存在或已停用");
    }

    await ctx.runMutation(components.permissions.api.assignRole, {
      memberId: args.memberId,
      roleId: role._id,
    });
    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "role.assign",
      targetType: "memberRole",
      targetId: `${args.memberId}:${args.roleId}`,
      afterSummary: `授予 ${member.name} 角色「${role.name}」`,
      result: "success",
    });
    return { assigned: true };
  },
});

export const revokeRole = mutation({
  args: {
    memberId: v.string(),
    roleId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.role.manage");

    const role = await ctx.runQuery(components.permissions.api.getRole, { roleId: args.roleId as RoleId });
    if (!role) throw businessError("角色不存在");

    if (role.key === ROLE_KEYS.crmAdmin) {
      const allMemberRoles = await ctx.runQuery(components.permissions.api.listAllMemberRoles, {});
      const adminMemberIds = allMemberRoles
        .filter((mr) => mr.roleId === role._id && mr.memberId !== args.memberId)
        .map((mr) => mr.memberId);
      let activeRemaining = 0;
      for (const id of adminMemberIds) {
        const m = await ctx.runQuery(components.organization.api.getMember, { memberId: id as MemberId });
        if (m && m.status === "active") activeRemaining++;
      }
      if (activeRemaining < 1) {
        throw businessError("至少保留一名在职 CRM 管理员");
      }
    }

    const member = await ctx.runQuery(components.organization.api.getMember, { memberId: args.memberId as MemberId });
    await ctx.runMutation(components.permissions.api.revokeRole, {
      memberId: args.memberId,
      roleId: role._id,
    });
    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "role.revoke",
      targetType: "memberRole",
      targetId: `${args.memberId}:${args.roleId}`,
      beforeSummary: `撤销 ${member?.name ?? args.memberId} 的角色「${role.name}」`,
      result: "success",
    });
    return { revoked: true };
  },
});

export const setRolePermission = mutation({
  args: {
    roleId: v.string(),
    permission: v.string(),
    scope: dataScopeValidator,
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.role.manage");

    const role = await ctx.runQuery(components.permissions.api.getRole, { roleId: args.roleId as RoleId });
    if (!role) throw businessError("角色不存在");

    await ctx.runMutation(components.permissions.api.setRolePermission, {
      roleId: role._id,
      permission: args.permission,
      scope: args.scope as DataScope,
    });
    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "role.setPermission",
      targetType: "rolePermission",
      targetId: `${args.roleId}:${args.permission}`,
      afterSummary: `${role.name} · ${args.permission} -> ${args.scope}`,
      result: "success",
    });
    return { updated: true };
  },
});

export const listAuditLogs = query({
  args: {},
  handler: async (ctx) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.role.manage");
    const rows = await ctx.db.query("auditLogs").withIndex("by_createdAt").collect();
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
  },
});
