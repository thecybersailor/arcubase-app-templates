import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { requirePermission, requireVerifiedMember, writeAudit } from "./lib/authz.js";
import { awardBadge, getSettings, grantPoints, notifyMember } from "./lib/helpers.js";

export const listPublished = query({
  args: {
    category: v.optional(v.string()),
    q: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.help.read");
    let rows = await ctx.db
      .query("helpRequests")
      .withIndex("by_status", (q) => q.eq("status", "published"))
      .collect();
    if (args.category) rows = rows.filter((r) => r.category === args.category);
    if (args.q?.trim()) {
      const q = args.q.trim().toLowerCase();
      rows = rows.filter(
        (r) => r.title.toLowerCase().includes(q) || r.description.toLowerCase().includes(q),
      );
    }
    rows.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    return rows.map((r) => ({
      ...r,
      ownerNameSnapshot: r.anonymous ? "匿名会员" : r.ownerNameSnapshot,
    }));
  },
});

export const create = mutation({
  args: {
    category: v.string(),
    title: v.string(),
    description: v.string(),
    anonymous: v.optional(v.boolean()),
    urgent: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.help.create");
    const settings = await getSettings(ctx);
    const status = settings.requireHelpReview ? ("pending" as const) : ("published" as const);
    const now = Date.now();
    const id = await ctx.db.insert("helpRequests", {
      category: args.category.trim(),
      title: args.title.trim(),
      description: args.description.trim(),
      anonymous: Boolean(args.anonymous),
      urgent: Boolean(args.urgent),
      pinned: false,
      status,
      ownerMemberId: actor.member._id,
      ownerNameSnapshot: profile.realName,
      publishedAt: status === "published" ? now : undefined,
      createdAt: now,
      updatedAt: now,
    });
    if (status === "published") {
      await grantPoints(ctx, actor.member._id, "publish_help", "发布求助");
    }
    await writeAudit(ctx, actor.member._id, "help.create", "helpRequest", id, args.title);
    return id;
  },
});

export const review = mutation({
  args: {
    helpRequestId: v.id("helpRequests"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    rejectReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.help.review");
    const row = await ctx.db.get("helpRequests", args.helpRequestId);
    if (!row || row.status !== "pending") throw businessError("无可审核的求助");
    const now = Date.now();
    if (args.decision === "approve") {
      await ctx.db.patch("helpRequests", row._id, {
        status: "published",
        publishedAt: now,
        updatedAt: now,
      });
      await grantPoints(ctx, row.ownerMemberId, "publish_help", "求助审核通过");
      await notifyMember(ctx, row.ownerMemberId, "求助已发布", `「${row.title}」已通过审核`, {
        targetType: "help",
        targetId: row._id,
      });
    } else {
      await ctx.db.patch("helpRequests", row._id, {
        status: "rejected",
        rejectReason: args.rejectReason?.trim() || "未通过审核",
        updatedAt: now,
      });
    }
  },
});

export const respond = mutation({
  args: {
    helpRequestId: v.id("helpRequests"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.help.write");
    const help = await ctx.db.get("helpRequests", args.helpRequestId);
    if (!help || help.status !== "published") throw businessError("求助不存在");
    const id = await ctx.db.insert("helpResponses", {
      helpRequestId: help._id,
      responderMemberId: actor.member._id,
      responderNameSnapshot: profile.realName,
      body: args.body.trim(),
      createdAt: Date.now(),
    });
    await grantPoints(ctx, actor.member._id, "help_response", "响应求助");
    await awardBadge(ctx, actor.member._id, "helper");
    await notifyMember(ctx, help.ownerMemberId, "有人响应了你的求助", profile.realName, {
      targetType: "help",
      targetId: help._id,
    });
    return id;
  },
});

export const thank = mutation({
  args: {
    responseId: v.id("helpResponses"),
    thanksNote: v.string(),
    rating: v.optional(v.float64()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    const response = await ctx.db.get("helpResponses", args.responseId);
    if (!response) throw businessError("响应不存在");
    const help = await ctx.db.get("helpRequests", response.helpRequestId);
    if (!help || help.ownerMemberId !== actor.member._id) {
      throw businessError("只能对自己的求助进行评价");
    }
    await ctx.db.patch("helpResponses", response._id, {
      thanksNote: args.thanksNote.trim(),
      rating: args.rating,
    });
  },
});

export const listResponses = query({
  args: { helpRequestId: v.id("helpRequests") },
  handler: async (ctx, args) => {
    await requireVerifiedMember(ctx);
    return ctx.db
      .query("helpResponses")
      .withIndex("by_help", (q) => q.eq("helpRequestId", args.helpRequestId))
      .collect();
  },
});

export const listPendingReview = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.help.review");
    return (
      await ctx.db
        .query("helpRequests")
        .withIndex("by_status", (q) => q.eq("status", "pending"))
        .collect()
    ).sort((a, b) => b.updatedAt - a.updatedAt);
  },
});
