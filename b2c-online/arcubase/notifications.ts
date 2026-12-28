import { v, type GenericId } from "arcubase/values"
import { components } from "./_generated/api.js"
import { mutation, type MutationCtx, type QueryCtx } from "./_generated/server.js"
import type { Doc } from "./_generated/dataModel.js"
import { check, staff } from "./lib/access.js"

const inbox = components.inbox.api
export async function notifyStaff(
  ctx: MutationCtx,
  targetType: "order" | "ticket",
  targetId: string,
) {
  const ticket = targetType === "ticket"
  const recipients = (await ctx.db.query("staffMembers").collect())
    .filter((person) => person.active && (!ticket || person.role === "manager"))
    .map((person) => String(person._id))
    .sort()
  for (let i = 0; i < recipients.length; i += 500) {
    await ctx.runMutation(inbox.publish, {
      sourceModule: "merchant",
      dedupKey: targetType + "-" + targetId + "-" + i,
      recipients: recipients.slice(i, i + 500),
      title: ticket ? "New support ticket" : "Paid order ready for fulfillment",
      category: ticket ? "support" : "fulfillment",
      target: { targetType, targetId },
    })
  }
}
export async function inboxSnapshot(ctx: QueryCtx, member: Doc<"staffMembers">) {
  const scope = {
    recipientId: member._id,
    ...(member.role === "manager" ? {} : { category: "fulfillment" }),
  }
  const { unreadCount } = await ctx.runQuery(inbox.getUnreadCount, scope)
  const { page } = await ctx.runQuery(inbox.listForRecipient, {
    ...scope,
    limit: 50,
    unreadOnly: unreadCount > 0,
  })
  return {
    unreadCount,
    messages: page.map(({ messageId, title, target, messageVersion, isUnread, createdAt }) => ({
      messageId,
      title,
      target,
      messageVersion,
      isUnread,
      createdAt,
    })),
  }
}
export const read = mutation({
  args: { messageId: v.string(), seenVersion: v.float64() },
  handler: async (ctx, args) => {
    const member = await staff(ctx, true)
    const recipientId = member._id
    const messageId = args.messageId as GenericId<"inbox.messages">
    const row = await ctx.runQuery(inbox.getForRecipient, { recipientId, messageId })
    check(
      row && (member.role === "manager" || row.category === "fulfillment"),
      "Message unavailable",
    )
    return ctx.runMutation(inbox.markRead, {
      recipientId,
      messageId,
      seenVersion: args.seenVersion,
    })
  },
})
