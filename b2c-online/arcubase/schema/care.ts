import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { attachment } from "../lib/attachments.js"

export const invoiceProfile = v.object({
  kind: v.union(v.literal("personal"), v.literal("company")),
  title: v.string(),
  taxId: v.optional(v.string()),
})
export const careTables = {
  reviews: defineTable({
    customerId: v.id("customers"),
    orderId: v.id("orders"),
    orderLineId: v.id("orderLines"),
    productId: v.id("products"),
    title: v.string(),
    rating: v.float64(),
    body: v.string(),
    photo: v.optional(attachment),
    reply: v.optional(v.string()),
  })
    .index("by_orderLineId", ["orderLineId"])
    .index("by_productId", ["productId"])
    .index("by_customerId", ["customerId"]),
  invoiceProfiles: defineTable({
    customerId: v.id("customers"),
    profile: invoiceProfile,
  }).index("by_customerId", ["customerId"]),
  invoices: defineTable({
    customerId: v.id("customers"),
    orderId: v.id("orders"),
    profile: invoiceProfile,
    amountMinor: v.int64(),
    currency: v.string(),
    number: v.optional(v.string()),
    reason: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("issued"),
    ),
  })
    .index("by_orderId", ["orderId"])
    .index("by_customerId", ["customerId"]),
  invoiceFiles: defineTable({
    invoiceId: v.id("invoices"),
    file: attachment,
  }).index("by_invoiceId", ["invoiceId"]),
}
