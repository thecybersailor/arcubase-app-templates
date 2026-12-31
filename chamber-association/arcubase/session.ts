import { businessError } from "arcubase/server";
import { mutation, query } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { v } from "arcubase/values";
import { resolveActor, getProfileByMemberId } from "./lib/authz.js";
import { ensureBaseConfig, ROLE_KEYS } from "./lib/helpers.js";
import { PERMISSIONS, type ChamberPermission } from "./lib/constants.js";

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
      const allMembers = await ctx.runQuery(components.organization.api.listMembers, {});
      return {
        status: "unlinked" as const,
        identityKey: identity.tokenIdentifier,
        displayName: identity.name ?? identity.email ?? "新用户",
        email: identity.email ?? undefined,
        canBootstrap: allMembers.length === 0,
      };
    }
    if (member.status !== "active") {
      return { status: "departed" as const, memberName: member.name };
    }

    const [profile, memberRoles, decisions, assistants] = await Promise.all([
      getProfileByMemberId(ctx, member._id),
      ctx.runQuery(components.permissions.api.listMemberRoles, { memberId: member._id }),
      ctx.runQuery(components.permissions.api.checkMany, {
        memberId: member._id,
        permissions: [...PERMISSIONS],
      }),
      ctx.db
        .query("assistantLinks")
        .withIndex("by_principal", (q) => q.eq("principalMemberId", member._id))
        .collect(),
    ]);

    const roles = memberRoles
      .filter((role: { status: string }) => role.status === "active")
      .map((role: { _id: string; key: string; name: string }) => ({
        _id: role._id,
        key: role.key,
        name: role.name,
      }));

    const permissionsMap: Record<string, { allowed: boolean; scopes: string[] }> = {};
    for (const [index, perm] of PERMISSIONS.entries()) {
      const decision = decisions[index];
      permissionsMap[perm] = decision.allowed
        ? { allowed: true, scopes: [...decision.scopes] }
        : { allowed: false, scopes: [] };
    }

    return {
      status: "ready" as const,
      member: {
        _id: member._id,
        name: member.name,
        email: identity.email ?? undefined,
      },
      profile,
      verified: Boolean(profile?.verified),
      roles,
      permissions: permissionsMap as Record<
        ChamberPermission,
        { allowed: boolean; scopes: string[] }
      >,
      assistantCount: assistants.filter((a) => a.active).length,
    };
  },
});

export const bootstrapAdmin = mutation({
  args: {
    realName: v.string(),
    companyName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw businessError("请先登录");

    const existing = await ctx.runQuery(components.organization.api.listMembers, {});
    if (existing.length > 0) {
      throw businessError("组织已初始化，无法再次引导管理员");
    }

    const roleIds = await ensureBaseConfig(ctx);
    const rootDept = await ctx.runMutation(components.organization.api.createDepartment, {
      name: "理事会",
      sortOrder: 10,
    });
    const memberId = await ctx.runMutation(components.organization.api.createMember, {
      name: args.realName,
      departmentId: rootDept,
    });
    await ctx.runMutation(components.organization.api.setMemberDepartment, {
      memberId,
      departmentId: rootDept,
      isLeader: true,
    });
    await ctx.runMutation(components.organization.api.bindIdentity, {
      memberId,
      identityKey: identity.tokenIdentifier,
    });
    const adminRole = roleIds.get(ROLE_KEYS.admin);
    if (adminRole) {
      await ctx.runMutation(components.permissions.api.assignRole, {
        memberId,
        roleId: adminRole as any,
      });
    }

    const now = Date.now();
    await ctx.db.insert("memberProfiles", {
      memberId,
      realName: args.realName,
      companyName: args.companyName,
      verified: true,
      verifiedAt: now,
      showRealName: true,
      showPhone: false,
      directoryVisible: true,
      directoryStatus: "approved",
      duesStatus: "paid",
      membershipTier: "理事",
      pointsBalance: 0,
      createdAt: now,
      updatedAt: now,
    });

    return { memberId };
  },
});

export const submitProfile = mutation({
  args: {
    realName: v.string(),
    companyName: v.optional(v.string()),
    title: v.optional(v.string()),
    industry: v.optional(v.string()),
    region: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    bio: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const existing = await getProfileByMemberId(ctx, actor.member._id);
    const now = Date.now();
    if (existing) {
      await ctx.db.patch("memberProfiles", existing._id, {
        ...args,
        updatedAt: now,
      });
      return existing._id;
    }
    return ctx.db.insert("memberProfiles", {
      memberId: actor.member._id,
      realName: args.realName,
      companyName: args.companyName,
      title: args.title,
      industry: args.industry,
      region: args.region,
      phone: args.phone,
      email: args.email,
      bio: args.bio,
      verified: false,
      showRealName: true,
      showPhone: false,
      directoryVisible: true,
      directoryStatus: "pending",
      duesStatus: "unpaid",
      pointsBalance: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});
