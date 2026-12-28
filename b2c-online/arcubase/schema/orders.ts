import { selection } from "./checkout.js"
import { defineTable } from "arcubase/server"
import { v, serial } from "arcubase/values"
import { address, selected, components, discountRule } from "./values.js"
export const ordersTables = {
  orders: defineTable({
    number: v.serial(serial.literal("SO"), serial.sequence({ digits: 8, reset: "never" })),
    cartId: v.id("carts"),
    cartVersion: v.int64(),
    checkoutKey: v.string(),
    customerId: v.optional(v.id("customers")),
    email: v.string(),
    shippingAddress: address,
    currency: v.string(),
    pricingVersion: v.string(),
    discountId: v.optional(v.id("discounts")),
    discountCode: v.optional(v.string()),
    discountRule: v.optional(discountRule),
    deliveryMode: v.optional(v.union(v.literal("standard"), v.literal("express"))),
    couponId: v.optional(v.id("coupons")),
    earnPerUnit: v.optional(v.int64()),
    pointsSpent: v.optional(v.int64()),
    pointsMinor: v.optional(v.int64()),
    pointsReturned: v.optional(v.int64()),
    pointsEarned: v.optional(v.int64()),
    spendMinor: v.optional(v.int64()),
    itemsMinor: v.int64(),
    discountMinor: v.int64(),
    shippingMinor: v.int64(),
    taxMinor: v.optional(v.int64()),
    totalMinor: v.int64(),
    status: v.union(v.literal("open"), v.literal("cancelled"), v.literal("closed")),
    placedAt: v.float64(),
    expiresAt: v.float64(),
    revision: v.int64(),
  })
    .index("by_number", ["number"])
    .index("by_cartId", ["cartId"])
    .index("by_customerId_placedAt", ["customerId", "placedAt"])
    .index("by_status_expiresAt", ["status", "expiresAt"])
    .index("by_placedAt", ["placedAt"]),

  orderLines: defineTable({
    orderId: v.id("orders"),
    position: v.int64(),
    variantId: v.id("productVariants"),
    sku: v.string(),
    title: v.string(),
    selectedOptions: selected,
    quantity: v.int64(),
    selection,
    requiresShipping: v.optional(v.boolean()),
    weightGrams: v.optional(v.int64()),
    taxBps: v.optional(v.int64()),
    origin: v.optional(v.string()),
    hsCode: v.optional(v.string()),
    days: v.optional(v.string()),
    bundle: v.optional(
      v.array(
        v.object({ variantId: v.id("productVariants"), sku: v.string(), quantity: v.int64() }),
      ),
    ),
  }).index("by_orderId_position", ["orderId", "position"]),

  orderAmountItems: defineTable({
    orderId: v.id("orders"),
    orderLineId: v.optional(v.id("orderLines")),
    key: v.string(),
    kind: v.union(v.literal("merchandise"), v.literal("shipping")),
    unitPriceMinor: v.int64(),
    components: components,
    netMinor: v.int64(),
    reservedMinor: v.int64(),
    refundedMinor: v.int64(),
  })
    .index("by_orderId_key", ["orderId", "key"])
    .index("by_orderLineId", ["orderLineId"]),
}
