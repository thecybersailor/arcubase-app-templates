import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
export const walletTables = {
  wallets: defineTable({
    customerId: v.id("customers"),
    currency: v.string(),
    balanceMinor: v.int64(),
    heldMinor: v.int64(),
    sequence: v.int64(),
  }).index("by_customerId", ["customerId"]),

  walletTopUps: defineTable({
    walletId: v.id("wallets"),
    requestKey: v.string(),
    provider: v.string(),
    externalId: v.optional(v.string()),
    amountMinor: v.int64(),
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
    resolvedAt: v.optional(v.float64()),
  })
    .index("by_walletId", ["walletId"])
    .index("by_requestKey", ["requestKey"])
    .index("by_provider_externalId", ["provider", "externalId"])
    .index("by_status", ["status"]),

  walletHolds: defineTable({
    walletId: v.id("wallets"),
    kind: v.union(v.literal("payment"), v.literal("manual")),
    paymentId: v.optional(v.id("payments")),
    amountMinor: v.int64(),
    status: v.union(v.literal("active"), v.literal("captured"), v.literal("released")),
    resolvedAt: v.optional(v.float64()),
  })
    .index("by_walletId_status", ["walletId", "status"])
    .index("by_paymentId", ["paymentId"]),

  walletEntries: defineTable({
    walletId: v.id("wallets"),
    sequence: v.int64(),
    kind: v.union(v.literal("topUp"), v.literal("purchase"), v.literal("refund")),
    topUpId: v.optional(v.id("walletTopUps")),
    transactionId: v.optional(v.id("orderTransactions")),
    deltaMinor: v.int64(),
    beforeMinor: v.int64(),
    afterMinor: v.int64(),
  })
    .index("by_walletId_sequence", ["walletId", "sequence"])
    .index("by_topUpId", ["topUpId"])
    .index("by_transactionId", ["transactionId"]),
}
