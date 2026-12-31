import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query } from "./_generated/server.js";
import { requirePermission, requireVerifiedMember } from "./lib/authz.js";
import { components } from "./_generated/api.js";

function pairKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export const listConversations = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.message.read");
    const asA = await ctx.db
      .query("conversations")
      .withIndex("by_memberA", (q) => q.eq("memberAId", actor.member._id))
      .collect();
    const asB = await ctx.db
      .query("conversations")
      .withIndex("by_memberB", (q) => q.eq("memberBId", actor.member._id))
      .collect();
    return [...asA, ...asB].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  },
});

export const listMessages = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.message.read");
    const conversation = await ctx.db.get("conversations", args.conversationId);
    if (!conversation) throw businessError("会话不存在");
    if (
      conversation.memberAId !== actor.member._id &&
      conversation.memberBId !== actor.member._id
    ) {
      throw businessError("无权查看该会话");
    }
    return (
      await ctx.db
        .query("directMessages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", args.conversationId))
        .collect()
    ).sort((a, b) => a.createdAt - b.createdAt);
  },
});

export const send = mutation({
  args: {
    toMemberId: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireVerifiedMember(ctx);
    await requirePermission(ctx, actor, "chamber.message.write");
    if (args.toMemberId === actor.member._id) throw businessError("不能给自己发消息");
    const body = args.body.trim();
    if (!body) throw businessError("消息不能为空");
    const [memberAId, memberBId] = pairKey(actor.member._id, args.toMemberId);
    const candidates = await ctx.db
      .query("conversations")
      .withIndex("by_memberA", (q) => q.eq("memberAId", memberAId))
      .collect();
    let conversation = candidates.find((c) => c.memberBId === memberBId);
    const now = Date.now();
    if (!conversation) {
      const id = await ctx.db.insert("conversations", {
        memberAId,
        memberBId,
        lastMessageAt: now,
        lastPreview: body.slice(0, 80),
        createdAt: now,
      });
      conversation = (await ctx.db.get("conversations", id))!;
    } else {
      await ctx.db.patch("conversations", conversation._id, {
        lastMessageAt: now,
        lastPreview: body.slice(0, 80),
      });
    }
    const messageId = await ctx.db.insert("directMessages", {
      conversationId: conversation._id,
      senderMemberId: actor.member._id,
      body,
      createdAt: now,
    });
    await ctx.runMutation(components.inbox.api.publish, {
      sourceModule: "chamber",
      dedupKey: `dm:${messageId}`,
      recipients: [args.toMemberId],
      title: "新的会员消息",
      body: body.slice(0, 120),
      category: "message",
      target: { targetType: "conversation", targetId: conversation._id },
    });
    return { conversationId: conversation._id, messageId };
  },
});

export const inbox = query({
  args: {},
  handler: async (ctx) => {
    const { actor } = await requireVerifiedMember(ctx);
    const recipientId = actor.member._id;
    const { unreadCount } = await ctx.runQuery(components.inbox.api.getUnreadCount, {
      recipientId,
    });
    const { page } = await ctx.runQuery(components.inbox.api.listForRecipient, {
      recipientId,
      limit: 50,
    });
    return { unreadCount, messages: page };
  },
});
