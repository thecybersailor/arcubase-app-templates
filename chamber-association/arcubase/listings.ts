import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import {
  requirePermission,
  requireVerifiedMember,
  writeAudit,
  assertOwnerInScope,
} from "./lib/authz.js";
import { awardBadge, getSettings, grantPoints, notifyMember } from "./lib/helpers.js";

const listingKind = v.union(
  v.literal("supply"),
  v.literal("demand"),
  v.literal("enterprise"),
);

export const listCategories = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("industryCategories").withIndex("by_sortOrder").collect();
    return rows.filter((r) => r.active).sort((a, b) => a.sortOrder - b.sortOrder);
  },
});

export const listPublished = query({
  args: {
    kind: v.optional(listingKind),
    q: v.optional(v.string()),
    industryCategoryId: v.optional(v.id("industryCategories")),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.read");

    let rows = args.kind
      ? await ctx.db
          .query("listings")
          .withIndex("by_kind_status", (q) => q.eq("kind", args.kind!).eq("status", "published"))
          .collect()
      : (
          await ctx.db
            .query("listings")
            .withIndex("by_status_updated", (q) => q.eq("status", "published"))
            .collect()
        );

    if (args.industryCategoryId) {
      rows = rows.filter((r) => r.industryCategoryId === args.industryCategoryId);
    }
    if (args.q?.trim()) {
      const q = args.q.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          (r.industryName ?? "").toLowerCase().includes(q),
      );
    }

    rows.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    return rows;
  },
});

export const get = query({
  args: { listingId: v.id("listings") },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.read");
    const row = await ctx.db.get("listings", args.listingId);
    if (!row) throw businessError("供需信息不存在");
    if (row.status !== "published" && row.ownerMemberId !== actor.member._id) {
      const scope = await requirePermission(ctx, actor, "chamber.listing.review");
      if (!scope.all) throw businessError("供需信息不存在");
    }
    return row;
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.read");
    const rows = await ctx.db
      .query("listings")
      .withIndex("by_owner", (q) => q.eq("ownerMemberId", actor.member._id))
      .collect();
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const hotStats = query({
  args: {},
  handler: async (ctx) => {
    await requireVerifiedMember(ctx);
    const published = await ctx.db
      .query("listings")
      .withIndex("by_status_updated", (q) => q.eq("status", "published"))
      .collect();
    const matches = await ctx.db
      .query("listingMatches")
      .withIndex("by_status", (q) => q.eq("status", "completed"))
      .collect();
    const byKind = {
      supply: published.filter((r) => r.kind === "supply").length,
      demand: published.filter((r) => r.kind === "demand").length,
      enterprise: published.filter((r) => r.kind === "enterprise").length,
    };
    return {
      publishedCount: published.length,
      completedMatches: matches.length,
      byKind,
      recent: published
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 5)
        .map((r) => ({
          _id: r._id,
          title: r.title,
          kind: r.kind,
          urgent: r.urgent,
        })),
    };
  },
});

export const create = mutation({
  args: {
    kind: listingKind,
    title: v.string(),
    description: v.string(),
    industryCategoryId: v.optional(v.id("industryCategories")),
    priceText: v.optional(v.string()),
    quantityText: v.optional(v.string()),
    paymentMethod: v.optional(v.string()),
    imageUrls: v.optional(v.array(v.string())),
    urgent: v.optional(v.boolean()),
    submit: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.create");
    const settings = await getSettings(ctx);
    const submit = args.submit !== false;
    const status =
      submit && settings.requireListingReview
        ? ("pending" as const)
        : submit
          ? ("published" as const)
          : ("draft" as const);
    const now = Date.now();
    let industryName: string | undefined;
    if (args.industryCategoryId) {
      const cat = await ctx.db.get("industryCategories", args.industryCategoryId);
      industryName = cat?.name;
    }
    const id = await ctx.db.insert("listings", {
      kind: args.kind,
      title: args.title.trim(),
      description: args.description.trim(),
      industryCategoryId: args.industryCategoryId,
      industryName,
      priceText: args.priceText,
      quantityText: args.quantityText,
      paymentMethod: args.paymentMethod,
      imageUrls: args.imageUrls ?? [],
      status,
      urgent: Boolean(args.urgent),
      pinned: false,
      ownerMemberId: actor.member._id,
      ownerNameSnapshot: profile.realName,
      companyNameSnapshot: profile.companyName,
      publishedAt: status === "published" ? now : undefined,
      createdAt: now,
      updatedAt: now,
    });
    if (status === "published") {
      await grantPoints(ctx, actor.member._id, "publish_listing", "发布供需");
      await awardBadge(ctx, actor.member._id, "first_listing");
    }
    await writeAudit(ctx, actor.member._id, "listing.create", "listing", id, args.title);
    return id;
  },
});

export const review = mutation({
  args: {
    listingId: v.id("listings"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    rejectReason: v.optional(v.string()),
    pinned: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.review");
    const row = await ctx.db.get("listings", args.listingId);
    if (!row || row.status !== "pending") throw businessError("无可审核的供需信息");
    const now = Date.now();
    if (args.decision === "approve") {
      await ctx.db.patch("listings", row._id, {
        status: "published",
        publishedAt: now,
        updatedAt: now,
        pinned: args.pinned ?? row.pinned,
        rejectReason: undefined,
      });
      await grantPoints(ctx, row.ownerMemberId, "publish_listing", "供需审核通过");
      await awardBadge(ctx, row.ownerMemberId, "first_listing");
      await notifyMember(ctx, row.ownerMemberId, "供需已发布", `「${row.title}」已通过审核`, {
        targetType: "listing",
        targetId: row._id,
      });
    } else {
      await ctx.db.patch("listings", row._id, {
        status: "rejected",
        rejectReason: args.rejectReason?.trim() || "未通过审核",
        updatedAt: now,
      });
      await notifyMember(ctx, row.ownerMemberId, "供需未通过审核", args.rejectReason ?? "请修改后重新提交", {
        targetType: "listing",
        targetId: row._id,
      });
    }
    await writeAudit(ctx, actor.member._id, "listing.review", "listing", row._id, args.decision);
  },
});

export const requestMatch = mutation({
  args: {
    listingId: v.id("listings"),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.write");
    const listing = await ctx.db.get("listings", args.listingId);
    if (!listing || listing.status !== "published") throw businessError("供需信息不存在");
    if (listing.ownerMemberId === actor.member._id) {
      throw businessError("不能对接自己的供需信息");
    }
    const now = Date.now();
    const id = await ctx.db.insert("listingMatches", {
      listingId: listing._id,
      initiatorMemberId: actor.member._id,
      counterpartMemberId: listing.ownerMemberId,
      status: "pending",
      note: args.note,
      createdAt: now,
      updatedAt: now,
    });
    await notifyMember(
      ctx,
      listing.ownerMemberId,
      "收到对接申请",
      `${profile.realName} 希望对接「${listing.title}」`,
      { targetType: "listing", targetId: listing._id },
    );
    await writeAudit(ctx, actor.member._id, "listing.match.request", "listingMatch", id);
    return id;
  },
});

export const decideMatch = mutation({
  args: {
    matchId: v.id("listingMatches"),
    decision: v.union(v.literal("accept"), v.literal("complete"), v.literal("cancel")),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.write");
    const match = await ctx.db.get("listingMatches", args.matchId);
    if (!match) throw businessError("对接记录不存在");
    const involved =
      match.initiatorMemberId === actor.member._id ||
      match.counterpartMemberId === actor.member._id;
    if (!involved) {
      const scope = await requirePermission(ctx, actor, "chamber.listing.review");
      assertOwnerInScope(scope, match.counterpartMemberId);
    }
    const now = Date.now();
    if (args.decision === "accept") {
      await ctx.db.patch("listingMatches", match._id, { status: "accepted", updatedAt: now });
    } else if (args.decision === "complete") {
      await ctx.db.patch("listingMatches", match._id, {
        status: "completed",
        updatedAt: now,
        completedAt: now,
      });
      await grantPoints(ctx, match.initiatorMemberId, "complete_match", "供需对接成功");
      await grantPoints(ctx, match.counterpartMemberId, "complete_match", "供需对接成功");
      await awardBadge(ctx, match.initiatorMemberId, "connector");
      await awardBadge(ctx, match.counterpartMemberId, "connector");
    } else {
      await ctx.db.patch("listingMatches", match._id, { status: "cancelled", updatedAt: now });
    }
  },
});

export const listMatches = query({
  args: { status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.read");
    const all = await ctx.db.query("listingMatches").collect();
    return all
      .filter((m) => {
        if (args.status && m.status !== args.status) return false;
        return (
          m.initiatorMemberId === actor.member._id ||
          m.counterpartMemberId === actor.member._id
        );
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const listPendingReview = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.listing.review");
    const rows = await ctx.db
      .query("listings")
      .withIndex("by_status_updated", (q) => q.eq("status", "pending"))
      .collect();
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const toggleFavorite = mutation({
  args: {
    listingId: v.id("listings"),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    const existing = await ctx.db
      .query("favorites")
      .withIndex("by_member_type", (q) => q.eq("memberId", actor.member._id).eq("targetType", "listing"))
      .collect();
    const hit = existing.find((f) => f.targetId === args.listingId);
    if (hit) {
      await ctx.db.delete("favorites", hit._id);
      return { favorited: false };
    }
    await ctx.db.insert("favorites", {
      memberId: actor.member._id,
      targetType: "listing",
      targetId: args.listingId,
      createdAt: Date.now(),
    });
    return { favorited: true };
  },
});
