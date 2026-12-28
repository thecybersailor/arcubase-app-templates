import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { campaign } from "./benefits.js"
import { discountRule } from "./values.js"
export const selection = v.optional(
  v.object({
    locationId: v.optional(v.id("locations")),
    country: v.optional(v.string()),
    service: v.optional(v.string()),
    pickup: v.optional(v.boolean()),
  }),
)
export const checkoutTables = {
  carts: defineTable({
    customerId: v.optional(v.id("customers")),
    guestDigest: v.optional(v.string()),
    version: v.int64(),
    status: v.union(v.literal("open"), v.literal("converted")),
    discountCode: v.optional(v.string()),
  })
    .index("by_customerId_status", ["customerId", "status"])
    .index("by_guestDigest", ["guestDigest"]),

  cartLines: defineTable({
    cartId: v.id("carts"),
    variantId: v.id("productVariants"),
    quantity: v.int64(),
    selection,
  }).index("by_cartId_variantId", ["cartId", "variantId"]),

  discounts: defineTable({
    code: v.string(),
    rule: discountRule,
    campaign: v.optional(v.object(campaign)),
    active: v.boolean(),
  }).index("by_code", ["code"]),
}
