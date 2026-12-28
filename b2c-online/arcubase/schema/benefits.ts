import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
export const program = {
  freeFromMinor: v.int64(),
  expressMinor: v.int64(),
  earnPerUnit: v.int64(),
  pointsPerUnit: v.int64(),
  capPercent: v.int64(),
  tiers: v.array(v.object({ name: v.string(), fromMinor: v.int64() })),
}
export const campaign = {
  name: v.string(),
  minimumMinor: v.int64(),
  audience: v.union(v.literal("first"), v.literal("claim"), v.literal("issued")),
  expiresAt: v.optional(v.float64()),
}
export const benefitsTables = {
  benefitPrograms: defineTable({ key: v.literal("default"), ...program }).index("by_key", ["key"]),
  coupons: defineTable({
    discountId: v.id("discounts"),
    customerId: v.id("customers"),
    orderId: v.optional(v.id("orders")),
    status: v.union(v.literal("available"), v.literal("locked"), v.literal("used")),
  }).index("by_customerId_discountId", ["customerId", "discountId"]),
  memberships: defineTable({
    customerId: v.id("customers"),
    points: v.int64(),
    spendMinor: v.int64(),
  }).index("by_customerId", ["customerId"]),
  pointEntries: defineTable({
    customerId: v.id("customers"),
    orderId: v.id("orders"),
    kind: v.union(
      v.literal("spend"),
      v.literal("reward"),
      v.literal("release"),
      v.literal("refund"),
      v.literal("reverse"),
    ),
    delta: v.int64(),
    after: v.int64(),
  }).index("by_customerId", ["customerId"]),
}
