import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { requirePermission, requireVerifiedMember } from "./lib/authz.js";

export const dashboard = query({
  args: {},
  handler: async (ctx) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    const [listings, helps, events, regs, badges, favorites, redemptions] = await Promise.all([
      ctx.db
        .query("listings")
        .withIndex("by_owner", (q) => q.eq("ownerMemberId", actor.member._id))
        .collect(),
      ctx.db
        .query("helpRequests")
        .withIndex("by_owner", (q) => q.eq("ownerMemberId", actor.member._id))
        .collect(),
      ctx.db
        .query("events")
        .withIndex("by_owner", (q) => q.eq("ownerMemberId", actor.member._id))
        .collect(),
      ctx.db
        .query("eventRegistrations")
        .withIndex("by_member", (q) => q.eq("memberId", actor.member._id))
        .collect(),
      ctx.db
        .query("memberBadges")
        .withIndex("by_member", (q) => q.eq("memberId", actor.member._id))
        .collect(),
      ctx.db
        .query("favorites")
        .withIndex("by_member_type", (q) => q.eq("memberId", actor.member._id).eq("targetType", "listing"))
        .collect(),
      ctx.db
        .query("redemptions")
        .withIndex("by_member", (q) => q.eq("memberId", actor.member._id))
        .collect(),
    ]);

    return {
      profile,
      listings,
      helps,
      events,
      registrations: regs,
      badges,
      favoriteListings: favorites,
      redemptions,
    };
  },
});

export const redeem = mutation({
  args: {
    title: v.string(),
    pointsSpent: v.float64(),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.points.read");
    if (args.pointsSpent <= 0) throw businessError("兑换积分必须大于 0");
    if (profile.pointsBalance < args.pointsSpent) throw businessError("积分不足");
    await ctx.db.patch("memberProfiles", profile._id, {
      pointsBalance: profile.pointsBalance - args.pointsSpent,
      updatedAt: Date.now(),
    });
    try {
      await ctx.runMutation(components.credits.api.debit, {
        ownerId: actor.member._id,
        currency: "points",
        amount: BigInt(Math.trunc(args.pointsSpent)),
        reason: args.title,
        idempotencyKey: `redeem:${actor.member._id}:${Date.now()}`,
      });
    } catch {
      // keep local balance as source of truth for demo if credits account missing
    }
    return ctx.db.insert("redemptions", {
      memberId: actor.member._id,
      title: args.title.trim(),
      pointsSpent: args.pointsSpent,
      status: "requested",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

export const submitFeedback = mutation({
  args: {
    subject: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    return ctx.db.insert("feedbackTickets", {
      memberId: actor.member._id,
      memberNameSnapshot: profile.realName,
      subject: args.subject.trim(),
      body: args.body.trim(),
      status: "open",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

export const pointRules = query({
  args: {},
  handler: async (ctx) => {
    await requireVerifiedMember(ctx);
    return ctx.db.query("pointRules").collect();
  },
});
