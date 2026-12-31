import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { requirePermission, requireVerifiedMember, writeAudit } from "./lib/authz.js";
import { ensureBaseConfig, getSettings } from "./lib/helpers.js";

export const overview = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.admin.read");
    const [profiles, listings, helps, events, matches, news] = await Promise.all([
      ctx.db.query("memberProfiles").collect(),
      ctx.db.query("listings").collect(),
      ctx.db.query("helpRequests").collect(),
      ctx.db.query("events").collect(),
      ctx.db.query("listingMatches").collect(),
      ctx.db.query("newsPosts").collect(),
    ]);
    return {
      members: profiles.length,
      verifiedMembers: profiles.filter((p) => p.verified).length,
      pendingDirectory: profiles.filter((p) => p.directoryStatus === "pending").length,
      pendingListings: listings.filter((l) => l.status === "pending").length,
      pendingHelp: helps.filter((h) => h.status === "pending").length,
      pendingEvents: events.filter((e) => e.status === "pending").length,
      publishedListings: listings.filter((l) => l.status === "published").length,
      completedMatches: matches.filter((m) => m.status === "completed").length,
      publishedEvents: events.filter((e) => e.status === "published").length,
      newsCount: news.filter((n) => n.status === "published").length,
    };
  },
});

export const updateSettings = mutation({
  args: {
    requireListingReview: v.optional(v.boolean()),
    requireHelpReview: v.optional(v.boolean()),
    requireDirectoryReview: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.config.manage");
    await ensureBaseConfig(ctx);
    const settings = await getSettings(ctx);
    if ("_id" in settings) {
      await ctx.db.patch("appSettings", (settings as any)._id, {
        requireListingReview: args.requireListingReview ?? settings.requireListingReview,
        requireHelpReview: args.requireHelpReview ?? settings.requireHelpReview,
        requireDirectoryReview: args.requireDirectoryReview ?? settings.requireDirectoryReview,
        updatedAt: Date.now(),
        updatedByMemberId: actor.member._id,
      });
    }
  },
});

export const getSettingsQuery = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.admin.read");
    return getSettings(ctx);
  },
});

export const publishNews = mutation({
  args: {
    title: v.string(),
    summary: v.string(),
    body: v.string(),
    coverUrl: v.optional(v.string()),
    publish: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.news.write");
    const now = Date.now();
    const status = args.publish === false ? ("draft" as const) : ("published" as const);
    const id = await ctx.db.insert("newsPosts", {
      title: args.title.trim(),
      summary: args.summary.trim(),
      body: args.body.trim(),
      coverUrl: args.coverUrl,
      status,
      authorMemberId: actor.member._id,
      publishedAt: status === "published" ? now : undefined,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, actor.member._id, "news.publish", "newsPost", id, args.title);
    return id;
  },
});

export const listNews = query({
  args: { includeDrafts: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.news.read");
    const rows = await ctx.db.query("newsPosts").collect();
    const filtered = args.includeDrafts
      ? rows
      : rows.filter((r) => r.status === "published");
    return filtered.sort((a, b) => (b.publishedAt ?? b.createdAt) - (a.publishedAt ?? a.createdAt));
  },
});

export const upsertBanner = mutation({
  args: {
    title: v.string(),
    imageUrl: v.string(),
    linkUrl: v.optional(v.string()),
    sortOrder: v.float64(),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.config.manage");
    return ctx.db.insert("banners", {
      title: args.title,
      imageUrl: args.imageUrl,
      linkUrl: args.linkUrl,
      sortOrder: args.sortOrder,
      active: args.active,
      createdAt: Date.now(),
    });
  },
});

export const listBanners = query({
  args: {},
  handler: async (ctx) => {
    await requireVerifiedMember(ctx);
    return (
      await ctx.db
        .query("banners")
        .withIndex("by_active_sort", (q) => q.eq("active", true))
        .collect()
    ).sort((a, b) => a.sortOrder - b.sortOrder);
  },
});

export const listAuditLogs = query({
  args: { limit: v.optional(v.float64()) },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.admin.read");
    const rows = await ctx.db.query("auditLogs").withIndex("by_createdAt").collect();
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, args.limit ?? 100);
  },
});

export const verifyMember = mutation({
  args: {
    memberId: v.string(),
    tier: v.optional(v.string()),
    duesStatus: v.optional(
      v.union(v.literal("unpaid"), v.literal("paid"), v.literal("exempt")),
    ),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.directory.review");
    const profile = await ctx.db
      .query("memberProfiles")
      .withIndex("by_memberId", (q) => q.eq("memberId", args.memberId))
      .unique();
    if (!profile) throw businessError("会员不存在");
    await ctx.db.patch("memberProfiles", profile._id, {
      verified: true,
      verifiedAt: Date.now(),
      directoryStatus: "approved",
      membershipTier: args.tier ?? profile.membershipTier ?? "会员",
      duesStatus: args.duesStatus ?? profile.duesStatus,
      updatedAt: Date.now(),
    });
  },
});

export const listMembers = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.admin.read");
    return ctx.db.query("memberProfiles").collect();
  },
});
