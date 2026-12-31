import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { getProfileByMemberId, requirePermission, requireVerifiedMember, writeAudit } from "./lib/authz.js";
import { displayName, notifyMember } from "./lib/helpers.js";

export const search = query({
  args: {
    q: v.optional(v.string()),
    industry: v.optional(v.string()),
    region: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor, profile: me } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.directory.read");
    let rows = await ctx.db
      .query("memberProfiles")
      .withIndex("by_directory", (q) => q.eq("directoryVisible", true).eq("directoryStatus", "approved"))
      .collect();
    rows = rows.filter((r) => r.verified && r.memberId !== actor.member._id);
    if (args.industry) rows = rows.filter((r) => r.industry === args.industry);
    if (args.region) rows = rows.filter((r) => r.region === args.region);
    if (args.q?.trim()) {
      const q = args.q.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.realName.toLowerCase().includes(q) ||
          (r.companyName ?? "").toLowerCase().includes(q) ||
          (r.title ?? "").toLowerCase().includes(q) ||
          (r.industry ?? "").toLowerCase().includes(q) ||
          (r.region ?? "").toLowerCase().includes(q),
      );
    }

    const recommended = rows
      .filter((r) => me.industry && r.industry === me.industry)
      .slice(0, 6);

    return {
      members: rows.map((r) => ({
        memberId: r.memberId,
        displayName: displayName(r),
        companyName: r.companyName,
        title: r.title,
        industry: r.industry,
        region: r.region,
        bio: r.bio,
        membershipTier: r.membershipTier,
        phone: r.showPhone ? r.phone : undefined,
      })),
      recommended: recommended.map((r) => ({
        memberId: r.memberId,
        displayName: displayName(r),
        companyName: r.companyName,
        industry: r.industry,
      })),
    };
  },
});

export const card = query({
  args: { memberId: v.string() },
  handler: async (ctx, args) => {
    await requireVerifiedMember(ctx);
    const profile = await getProfileByMemberId(ctx, args.memberId);
    if (!profile || !profile.verified || profile.directoryStatus !== "approved") {
      throw businessError("名片不可用");
    }
    return {
      memberId: profile.memberId,
      displayName: displayName(profile),
      companyName: profile.companyName,
      title: profile.title,
      industry: profile.industry,
      region: profile.region,
      bio: profile.bio,
      email: profile.email,
      phone: profile.showPhone ? profile.phone : undefined,
      membershipTier: profile.membershipTier,
    };
  },
});

export const setContactTag = mutation({
  args: {
    contactMemberId: v.string(),
    tag: v.string(),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    const existing = await ctx.db
      .query("contactTags")
      .withIndex("by_owner_contact", (q) =>
        q.eq("ownerMemberId", actor.member._id).eq("contactMemberId", args.contactMemberId),
      )
      .collect();
    const hit = existing.find((t) => t.tag === args.tag.trim());
    if (hit) return hit._id;
    return ctx.db.insert("contactTags", {
      ownerMemberId: actor.member._id,
      contactMemberId: args.contactMemberId,
      tag: args.tag.trim(),
      createdAt: Date.now(),
    });
  },
});

export const myContactTags = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    const tags = await ctx.db
      .query("contactTags")
      .withIndex("by_owner", (q) => q.eq("ownerMemberId", actor.member._id))
      .collect();
    const profiles = await ctx.db.query("memberProfiles").collect();
    const names = new Map(profiles.map((profile) => [profile.memberId, profile.realName]));
    return tags.map((tag) => ({
      ...tag,
      contactName: names.get(tag.contactMemberId) ?? "会员",
    }));
  },
});

export const reviewDirectory = mutation({
  args: {
    memberId: v.string(),
    decision: v.union(v.literal("approve"), v.literal("reject")),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.directory.review");
    const profile = await getProfileByMemberId(ctx, args.memberId);
    if (!profile) throw businessError("会员档案不存在");
    await ctx.db.patch("memberProfiles", profile._id, {
      directoryStatus: args.decision === "approve" ? "approved" : "rejected",
      verified: args.decision === "approve" ? true : profile.verified,
      verifiedAt: args.decision === "approve" ? Date.now() : profile.verifiedAt,
      updatedAt: Date.now(),
    });
    await notifyMember(
      ctx,
      args.memberId,
      args.decision === "approve" ? "实名资料已通过" : "实名资料未通过",
      args.decision === "approve" ? "你已可以访问核心模块" : "请完善资料后重新提交",
    );
    await writeAudit(ctx, actor.member._id, "directory.review", "memberProfile", profile._id, args.decision);
  },
});

export const listPendingDirectory = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.directory.review");
    const rows = await ctx.db.query("memberProfiles").collect();
    return rows.filter((r) => r.directoryStatus === "pending");
  },
});

export const updatePrivacy = mutation({
  args: {
    showRealName: v.optional(v.boolean()),
    showPhone: v.optional(v.boolean()),
    directoryVisible: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await ctx.db.patch("memberProfiles", profile._id, {
      showRealName: args.showRealName ?? profile.showRealName,
      showPhone: args.showPhone ?? profile.showPhone,
      directoryVisible: args.directoryVisible ?? profile.directoryVisible,
      updatedAt: Date.now(),
    });
  },
});
