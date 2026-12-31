import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { requirePermission, requireVerifiedMember, writeAudit } from "./lib/authz.js";
import { ASSISTANT_PERMISSION_OPTIONS } from "./lib/constants.js";
import { ROLE_KEYS, ensureBaseConfig } from "./lib/helpers.js";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.assistant.manage");
    return ctx.db
      .query("assistantLinks")
      .withIndex("by_principal", (q) => q.eq("principalMemberId", actor.member._id))
      .collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    identityKey: v.optional(v.string()),
    permissions: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.assistant.manage");
    const allowed = new Set<string>(ASSISTANT_PERMISSION_OPTIONS);
    const permissions = args.permissions.filter((p) => allowed.has(p));
    if (permissions.length === 0) throw businessError("请至少选择一项助理权限");

    const roleIds = await ensureBaseConfig(ctx);
    const memberId = await ctx.runMutation(components.organization.api.createMember, {
      name: args.name.trim(),
    });
    const memberRole = roleIds.get(ROLE_KEYS.member);
    if (memberRole) {
      await ctx.runMutation(components.permissions.api.assignRole, {
        memberId,
        roleId: memberRole as any,
      });
    }
    if (args.identityKey?.trim()) {
      await ctx.runMutation(components.organization.api.bindIdentity, {
        memberId,
        identityKey: args.identityKey.trim(),
      });
    }
    const now = Date.now();
    await ctx.db.insert("memberProfiles", {
      memberId,
      realName: args.name.trim(),
      verified: true,
      verifiedAt: now,
      showRealName: true,
      showPhone: false,
      directoryVisible: false,
      directoryStatus: "approved",
      duesStatus: "exempt",
      membershipTier: "助理",
      pointsBalance: 0,
      createdAt: now,
      updatedAt: now,
    });
    const linkId = await ctx.db.insert("assistantLinks", {
      principalMemberId: actor.member._id,
      assistantMemberId: memberId,
      permissions,
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, actor.member._id, "assistant.create", "assistantLink", linkId, args.name);
    return { linkId, memberId };
  },
});

export const setActive = mutation({
  args: {
    linkId: v.id("assistantLinks"),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.assistant.manage");
    const link = await ctx.db.get("assistantLinks", args.linkId);
    if (!link || link.principalMemberId !== actor.member._id) {
      throw businessError("助理记录不存在");
    }
    await ctx.db.patch("assistantLinks", link._id, { active: args.active, updatedAt: Date.now() });
  },
});
