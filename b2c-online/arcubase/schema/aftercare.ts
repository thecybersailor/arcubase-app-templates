import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { attachment } from "../lib/attachments.js"

export const aftercareTables = {
  receiptPolicies: defineTable({ days: v.int64() }),
  receipts: defineTable({
    orderId: v.id("orders"),
    fulfillmentId: v.id("fulfillments"),
    confirmedAt: v.float64(),
    automatic: v.boolean(),
  })
    .index("by_orderId", ["orderId"])
    .index("by_fulfillmentId", ["fulfillmentId"]),
  refundClaims: defineTable({
    orderId: v.id("orders"),
    requestKey: v.string(),
    line: v.optional(
      v.object({
        fulfillmentLineId: v.id("fulfillmentLines"),
        quantity: v.int64(),
      }),
    ),
    reason: v.string(),
    evidence: v.optional(attachment),
    status: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("withdrawn"),
      v.literal("rejected"),
    ),
    refundId: v.optional(v.id("refunds")),
  })
    .index("by_orderId_requestKey", ["orderId", "requestKey"])
    .index("by_status", ["status"]),
}
