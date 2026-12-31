import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { requirePermission, requireVerifiedMember, writeAudit } from "./lib/authz.js";
import { awardBadge, grantPoints, notifyMember } from "./lib/helpers.js";

export const listPublished = query({
  args: {
    q: v.optional(v.string()),
    tag: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.event.read");
    let rows = await ctx.db
      .query("events")
      .withIndex("by_status_starts", (q) => q.eq("status", "published"))
      .collect();
    if (args.tag) rows = rows.filter((r) => r.tags.includes(args.tag!));
    if (args.q?.trim()) {
      const q = args.q.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q),
      );
    }
    return rows.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.startsAt - b.startsAt;
    });
  },
});

export const get = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, args) => {
    await requireVerifiedMember(ctx);
    const row = await ctx.db.get("events", args.eventId);
    if (!row) throw businessError("活动不存在");
    return row;
  },
});

export const create = mutation({
  args: {
    title: v.string(),
    summary: v.string(),
    description: v.string(),
    templateKey: v.optional(v.string()),
    location: v.optional(v.string()),
    startsAt: v.float64(),
    endsAt: v.float64(),
    coverUrl: v.optional(v.string()),
    requireRegistrationReview: v.optional(v.boolean()),
    registrationFields: v.optional(
      v.array(
        v.object({
          key: v.string(),
          label: v.string(),
          required: v.boolean(),
        }),
      ),
    ),
    tags: v.optional(v.array(v.string())),
    sponsors: v.optional(
      v.array(
        v.object({
          name: v.string(),
          note: v.optional(v.string()),
        }),
      ),
    ),
    autoPublish: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.event.create");
    if (args.endsAt < args.startsAt) throw businessError("结束时间不能早于开始时间");
    const now = Date.now();
    const canAuto = Boolean(args.autoPublish);
    const status = canAuto ? ("published" as const) : ("pending" as const);
    const id = await ctx.db.insert("events", {
      title: args.title.trim(),
      summary: args.summary.trim(),
      description: args.description.trim(),
      templateKey: args.templateKey,
      location: args.location,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      coverUrl: args.coverUrl,
      requireRegistrationReview: Boolean(args.requireRegistrationReview),
      registrationFields: args.registrationFields ?? [
        { key: "phone", label: "联系电话", required: true },
      ],
      tags: args.tags ?? [],
      sponsors: args.sponsors ?? [],
      status,
      pinned: false,
      ownerMemberId: actor.member._id,
      ownerNameSnapshot: profile.realName,
      publishedAt: status === "published" ? now : undefined,
      createdAt: now,
      updatedAt: now,
    });
    if (status === "published") {
      await grantPoints(ctx, actor.member._id, "publish_event", "发起活动");
      await awardBadge(ctx, actor.member._id, "host");
    }
    await writeAudit(ctx, actor.member._id, "event.create", "event", id, args.title);
    return id;
  },
});

export const review = mutation({
  args: {
    eventId: v.id("events"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    rejectReason: v.optional(v.string()),
    pinned: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.event.review");
    const row = await ctx.db.get("events", args.eventId);
    if (!row || row.status !== "pending") throw businessError("无可审核的活动");
    const now = Date.now();
    if (args.decision === "approve") {
      await ctx.db.patch("events", row._id, {
        status: "published",
        publishedAt: now,
        updatedAt: now,
        pinned: args.pinned ?? row.pinned,
      });
      await grantPoints(ctx, row.ownerMemberId, "publish_event", "活动审核通过");
      await awardBadge(ctx, row.ownerMemberId, "host");
      await notifyMember(ctx, row.ownerMemberId, "活动已发布", row.title, {
        targetType: "event",
        targetId: row._id,
      });
    } else {
      await ctx.db.patch("events", row._id, {
        status: "rejected",
        rejectReason: args.rejectReason?.trim() || "未通过审核",
        updatedAt: now,
      });
    }
  },
});

export const register = mutation({
  args: {
    eventId: v.id("events"),
    answers: v.optional(
      v.array(
        v.object({
          key: v.string(),
          value: v.string(),
        }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.event.write");
    const event = await ctx.db.get("events", args.eventId);
    if (!event || event.status !== "published") throw businessError("活动不存在或未发布");
    const existing = await ctx.db
      .query("eventRegistrations")
      .withIndex("by_event_member", (q) =>
        q.eq("eventId", event._id).eq("memberId", actor.member._id),
      )
      .unique();
    if (existing && existing.status !== "cancelled") {
      throw businessError("已经报名过该活动");
    }
    const now = Date.now();
    const status = event.requireRegistrationReview ? ("pending" as const) : ("approved" as const);
    if (existing) {
      await ctx.db.patch("eventRegistrations", existing._id, {
        answers: args.answers ?? [],
        status,
        updatedAt: now,
      });
      return existing._id;
    }
    const id = await ctx.db.insert("eventRegistrations", {
      eventId: event._id,
      memberId: actor.member._id,
      memberNameSnapshot: profile.realName,
      answers: args.answers ?? [],
      status,
      createdAt: now,
      updatedAt: now,
    });
    await notifyMember(ctx, event.ownerMemberId, "新的活动报名", profile.realName, {
      targetType: "event",
      targetId: event._id,
    });
    if (status === "approved") {
      await grantPoints(ctx, actor.member._id, "attend_event", "报名参加活动");
    }
    return id;
  },
});

export const decideRegistration = mutation({
  args: {
    registrationId: v.id("eventRegistrations"),
    decision: v.union(v.literal("approve"), v.literal("reject"), v.literal("attended")),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    const reg = await ctx.db.get("eventRegistrations", args.registrationId);
    if (!reg) throw businessError("报名记录不存在");
    const event = await ctx.db.get("events", reg.eventId);
    if (!event) throw businessError("活动不存在");
    if (event.ownerMemberId !== actor.member._id) {
      await requirePermission(ctx, actor, "chamber.event.review");
    }
    await ctx.db.patch("eventRegistrations", reg._id, {
      status:
        args.decision === "approve"
          ? "approved"
          : args.decision === "reject"
            ? "rejected"
            : "attended",
      updatedAt: Date.now(),
    });
    if (args.decision === "approve") {
      await grantPoints(ctx, reg.memberId, "attend_event", "报名通过");
      await notifyMember(ctx, reg.memberId, "报名已通过", event.title, {
        targetType: "event",
        targetId: event._id,
      });
    }
  },
});

export const listRegistrations = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    const event = await ctx.db.get("events", args.eventId);
    if (!event) throw businessError("活动不存在");
    if (event.ownerMemberId !== actor.member._id) {
      await requirePermission(ctx, actor, "chamber.event.review");
    }
    return ctx.db
      .query("eventRegistrations")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .collect();
  },
});

export const interact = mutation({
  args: {
    eventId: v.id("events"),
    kind: v.union(
      v.literal("like"),
      v.literal("comment"),
      v.literal("share"),
      v.literal("favorite"),
    ),
    body: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    const event = await ctx.db.get("events", args.eventId);
    if (!event || event.status !== "published") throw businessError("活动不存在");
    if (args.kind === "favorite") {
      const existing = await ctx.db
        .query("favorites")
        .withIndex("by_member_type", (q) =>
          q.eq("memberId", actor.member._id).eq("targetType", "event"),
        )
        .collect();
      const hit = existing.find((f) => f.targetId === args.eventId);
      if (hit) {
        await ctx.db.delete("favorites", hit._id);
      } else {
        await ctx.db.insert("favorites", {
          memberId: actor.member._id,
          targetType: "event",
          targetId: args.eventId,
          createdAt: Date.now(),
        });
      }
    }
    return ctx.db.insert("feedInteractions", {
      targetType: "event",
      targetId: args.eventId,
      memberId: actor.member._id,
      memberNameSnapshot: profile.realName,
      kind: args.kind,
      body: args.body,
      createdAt: Date.now(),
    });
  },
});

export const listFeed = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, args) => {
    await requireVerifiedMember(ctx);
    return (
      await ctx.db
        .query("feedInteractions")
        .withIndex("by_target", (q) => q.eq("targetType", "event").eq("targetId", args.eventId))
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const listPendingReview = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.event.review");
    return (
      await ctx.db
        .query("events")
        .withIndex("by_status_starts", (q) => q.eq("status", "pending"))
        .collect()
    ).sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const myEvents = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    const owned = await ctx.db
      .query("events")
      .withIndex("by_owner", (q) => q.eq("ownerMemberId", actor.member._id))
      .collect();
    const regs = await ctx.db
      .query("eventRegistrations")
      .withIndex("by_member", (q) => q.eq("memberId", actor.member._id))
      .collect();
    return { owned, registrations: regs };
  },
});
