import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { PERMISSIONS, ROLE_KEYS, type CrmPermission } from "./lib/constants.js";
import {
  ensureBaseConfig,
  getMemberPrimaryDepartmentName,
  getUseLeads,
  writeAuditLog,
} from "./lib/helpers.js";

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { status: "unauthenticated" as const };
    }

    const member = await ctx.runQuery(components.organization.api.getMemberByIdentity, {
      identityKey: identity.tokenIdentifier,
    });
    if (!member) {
      const existingMembers = await ctx.runQuery(components.organization.api.listMembers, {});
      return {
        status: "unlinked" as const,
        identityKey: identity.tokenIdentifier,
        displayName: identity.name ?? identity.email ?? "新用户",
        email: identity.email ?? undefined,
        canBootstrap: existingMembers.length === 0,
      };
    }

    if (member.status !== "active") {
      return {
        status: "departed" as const,
        memberName: member.name,
      };
    }

    const [departmentName, memberRoles, useLeads, decisions] = await Promise.all([
      getMemberPrimaryDepartmentName(ctx, member._id),
      ctx.runQuery(components.permissions.api.listMemberRoles, { memberId: member._id }),
      getUseLeads(ctx),
      ctx.runQuery(components.permissions.api.checkMany, {
        memberId: member._id,
        permissions: [...PERMISSIONS],
      }),
    ]);

    const roles = memberRoles
      .filter((role) => role.status === "active")
      .map((role) => ({ _id: role._id, key: role.key, name: role.name }));

    const permissionsMap: Record<string, { allowed: boolean; scopes: string[] }> = {};
    for (const [index, perm] of PERMISSIONS.entries()) {
      const decision = decisions[index];
      permissionsMap[perm] = decision.allowed
        ? { allowed: true, scopes: [...decision.scopes] }
        : { allowed: false, scopes: [] };
    }

    return {
      status: "active" as const,
      member: {
        _id: member._id,
        name: member.name,
        email: identity.email ?? undefined,
        departmentName,
      },
      roles,
      permissions: permissionsMap as Record<
        CrmPermission,
        { allowed: boolean; scopes: string[] }
      >,
      useLeads,
    };
  },
});

export const bootstrapAdmin = mutation({
  args: {
    name: v.optional(v.string()),
    departmentName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw businessError("请先登录");
    }
    const existingMembers = await ctx.runQuery(components.organization.api.listMembers, {});
    if (existingMembers.length > 0) {
      throw businessError("组织已初始化，请联系管理员为您绑定成员账号");
    }

    const deptId = await ctx.runMutation(components.organization.api.createDepartment, {
      name: args.departmentName?.trim() || "管理部",
      sortOrder: 10,
    });
    const memberName = args.name?.trim() || identity.name || identity.email || "系统管理员";
    const memberId = await ctx.runMutation(components.organization.api.createMember, {
      name: memberName,
      departmentId: deptId,
    });
    await ctx.runMutation(components.organization.api.setMemberDepartment, {
      memberId,
      departmentId: deptId,
      isLeader: true,
    });
    await ctx.runMutation(components.organization.api.bindIdentity, {
      memberId,
      identityKey: identity.tokenIdentifier,
    });

    const roleIds = await ensureBaseConfig(ctx, memberId);
    const adminRole = roleIds.get(ROLE_KEYS.crmAdmin);
    if (adminRole) {
      await ctx.runMutation(components.permissions.api.assignRole, { memberId, roleId: adminRole });
    }

    const member = await ctx.runQuery(components.organization.api.getMember, { memberId });
    if (member) {
      await writeAuditLog(ctx, {
        actor: member,
        action: "session.bootstrapAdmin",
        targetType: "member",
        targetId: memberId,
        afterSummary: `初始化首位 CRM 管理员：${member.name}`,
        result: "success",
      });
    }

    return { memberId };
  },
});
