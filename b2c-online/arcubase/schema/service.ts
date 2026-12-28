import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { attachment } from "../lib/attachments.js"
export const serviceTables = {
  supportTickets: defineTable({
    customerId: v.optional(v.id("customers")),
    orderId: v.optional(v.id("orders")),
    subject: v.string(),
    productId: v.optional(v.id("products")),
    returnId: v.optional(v.id("returns")),
    claimId: v.optional(v.id("refundClaims")),
    photo: v.optional(attachment),
    staffUnread: v.optional(v.float64()),
    customerUnread: v.optional(v.float64()),
    messageVersion: v.optional(v.float64()),
    body: v.string(),
    status: v.union(v.literal("open"), v.literal("closed")),
  })
    .index("by_customerId", ["customerId"])
    .index("by_orderId", ["orderId"])
    .index("by_status", ["status"]),

  ticketReplies: defineTable({
    ticketId: v.id("supportTickets"),
    staffId: v.optional(v.id("staffMembers")),
    photo: v.optional(attachment),
    requestKey: v.string(),
    body: v.string(),
    visibleToCustomer: v.boolean(),
  })
    .index("by_ticketId", ["ticketId"])
    .index("by_requestKey", ["requestKey"]),

  serviceActions: defineTable({
    staffId: v.id("staffMembers"),
    customerId: v.optional(v.id("customers")),
    orderId: v.optional(v.id("orders")),
    replyId: v.optional(v.id("ticketReplies")),
    kind: v.string(),
    actionVersion: v.string(),
    argsJson: v.string(),
    reason: v.string(),
    publicNote: v.optional(v.string()),
    requestKey: v.string(),
    requestDigest: v.string(),
    holdId: v.optional(v.id("walletHolds")),
    refundId: v.optional(v.id("refunds")),
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
    errorCode: v.optional(v.string()),
    finishedAt: v.optional(v.float64()),
  })
    .index("by_staffId", ["staffId"])
    .index("by_customerId", ["customerId"])
    .index("by_orderId", ["orderId"])
    .index("by_replyId", ["replyId"])
    .index("by_holdId", ["holdId"])
    .index("by_refundId", ["refundId"])
    .index("by_requestKey", ["requestKey"]),
}
