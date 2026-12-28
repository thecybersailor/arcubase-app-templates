import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import type { Id } from "./_generated/dataModel.js";
import { mutation } from "./_generated/server.js";
import { assertOwnerInScope, requirePermission, resolveActor } from "./lib/authz.js";
import { NOT_FOUND_OR_FORBIDDEN } from "./lib/constants.js";
import { appendNote } from "./lib/helpers.js";

export const add = mutation({
  args: {
    targetType: v.union(v.literal("lead"), v.literal("customer")),
    targetId: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.note.create");

    const body = args.body.trim();
    if (!body) throw businessError("备注内容不能为空");

    if (args.targetType === "lead") {
      const lead = await ctx.db.get("leads", args.targetId as Id<"leads">);
      if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      assertOwnerInScope(scope, lead.ownerMemberId);
    } else {
      const customer = await ctx.db.get("customers", args.targetId as Id<"customers">);
      if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      assertOwnerInScope(scope, customer.ownerMemberId);
    }

    const noteId = await appendNote(ctx, {
      targetType: args.targetType,
      targetId: args.targetId,
      kind: "note",
      body,
      author: actor.member,
    });

    return { noteId };
  },
});
