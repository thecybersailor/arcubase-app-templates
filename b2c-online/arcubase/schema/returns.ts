import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { attachment } from "../lib/attachments.js"
export const returnsTables = {
  returns: defineTable({
    orderId: v.id("orders"),
    requestKey: v.string(),
    evidence: v.optional(attachment),
    status: v.union(
      v.literal("withdrawn"),
      v.literal("requested"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("received"),
    ),
    receivedAt: v.optional(v.float64()),
  })
    .index("by_orderId_requestKey", ["orderId", "requestKey"])
    .index("by_status", ["status"]),

  returnLines: defineTable({
    returnId: v.id("returns"),
    fulfillmentLineId: v.id("fulfillmentLines"),
    reason: v.string(),
    quantity: v.int64(),
    restockedQuantity: v.optional(v.int64()),
  })
    .index("by_returnId_fulfillmentLineId", ["returnId", "fulfillmentLineId"])
    .index("by_fulfillmentLineId", ["fulfillmentLineId"]),

  refunds: defineTable({
    orderId: v.id("orders"),
    requestKey: v.string(),
    reason: v.string(),
    totalMinor: v.int64(),
    status: v.union(v.literal("reserved"), v.literal("settled"), v.literal("void")),
  })
    .index("by_orderId_requestKey", ["orderId", "requestKey"])
    .index("by_status", ["status"]),

  refundLines: defineTable({
    refundId: v.id("refunds"),
    amountItemId: v.id("orderAmountItems"),
    returnLineId: v.optional(v.id("returnLines")),
    quantity: v.optional(v.int64()),
    amountMinor: v.int64(),
  })
    .index("by_refundId_amountItemId", ["refundId", "amountItemId"])
    .index("by_amountItemId", ["amountItemId"])
    .index("by_returnLineId", ["returnLineId"]),

  refundAllocations: defineTable({
    refundId: v.id("refunds"),
    sourceTransactionId: v.id("orderTransactions"),
    amountMinor: v.int64(),
  })
    .index("by_refundId_sourceTransactionId", ["refundId", "sourceTransactionId"])
    .index("by_sourceTransactionId", ["sourceTransactionId"]),
}
