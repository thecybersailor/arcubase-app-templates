import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import {
  assertActiveMember,
  assertOwnerInScope,
  requirePermission,
  resolveActor,
} from "./lib/authz.js";
import { components } from "./_generated/api.js";
import { NOT_FOUND_OR_FORBIDDEN } from "./lib/constants.js";
import { appendNote } from "./lib/helpers.js";

export const list = query({
  args: {
    q: v.optional(v.string()),
    type: v.optional(v.union(v.literal("lead"), v.literal("opportunity"))),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.pool.read");

    const rows = await ctx.db
      .query("leads")
      .withIndex("by_owner_type", (q) => q.eq("ownerMemberId", null))
      .collect();

    const queryText = args.q?.trim().toLowerCase();
    const out = [];
    for (const row of rows) {
      if (args.type && row.type !== args.type) continue;
      if (queryText) {
        const hay = [row.name, row.companyName, row.contactName, row.source]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(queryText)) continue;
      }
      out.push(row);
    }
    out.sort((a, b) => b.createdAt - a.createdAt);
    if (!out.length) return [];
    const tags = await ctx.runQuery(components.tags.api.getMany, {
      system: "leads",
      order: "assigned",
      targetIds: out.map((row) => row._id),
    });
    return out.map((row, index) => ({ ...row, tags: tags[index] }));
  },
});

export const claim = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    await requirePermission(ctx, actor, "crm.lead.claim");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    if (lead.ownerMemberId !== null) {
      throw businessError("该公海记录已被他人领取或分配");
    }

    await ctx.db.patch("leads", args.leadId, {
      ownerMemberId: actor.member._id,
      updatedAt: Date.now(),
    });
    await appendNote(ctx, {
      targetType: "lead",
      targetId: args.leadId,
      kind: "system",
      body: `${actor.member.name} 从公海领取了该记录`,
      author: actor.member,
    });
    return { leadId: args.leadId, ownerMemberId: actor.member._id };
  },
});

export const assign = mutation({
  args: {
    leadId: v.id("leads"),
    toMemberId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const assignScope = await requirePermission(ctx, actor, "crm.lead.assign");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    if (lead.ownerMemberId !== null) {
      throw businessError("该公海记录已被他人领取或分配");
    }

    const toMember = await assertActiveMember(ctx, args.toMemberId, "目标负责人");
    assertOwnerInScope(assignScope, toMember._id);

    await ctx.db.patch("leads", args.leadId, {
      ownerMemberId: toMember._id,
      updatedAt: Date.now(),
    });
    await appendNote(ctx, {
      targetType: "lead",
      targetId: args.leadId,
      kind: "system",
      body: `${actor.member.name} 将公海记录分配给 ${toMember.name}`,
      author: actor.member,
    });
    return { leadId: args.leadId, ownerMemberId: toMember._id };
  },
});
