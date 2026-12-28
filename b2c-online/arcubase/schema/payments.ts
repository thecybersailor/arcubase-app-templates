import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
export const paymentsTables = {
  orderTransactions: defineTable({
    paymentId: v.id("payments"),
    kind: v.union(v.literal("sale"), v.literal("refund")),
    source: v.union(v.literal("wallet"), v.literal("external")),
    refundAllocationId: v.optional(v.id("refundAllocations")),
    requestKey: v.string(),
    provider: v.string(),
    externalId: v.optional(v.string()),
    amountMinor: v.int64(),
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
    resolvedAt: v.optional(v.float64()),
  })
    .index("by_paymentId_kind", ["paymentId", "kind"])
    .index("by_refundAllocationId", ["refundAllocationId"])
    .index("by_requestKey", ["requestKey"])
    .index("by_provider_kind_externalId", ["provider", "kind", "externalId"])
    .index("by_status", ["status"]),

  payments: defineTable({
    orderId: v.id("orders"),
    requestKey: v.string(),
    totalMinor: v.int64(),
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
  })
    .index("by_orderId", ["orderId"])
    .index("by_requestKey", ["requestKey"]),
}
