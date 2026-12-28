import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
export const shopTables = {
  shops: defineTable({
    key: v.literal("default"),
    name: v.string(),
    currency: v.string(),
    shippingMinor: v.int64(),
  }).index("by_key", ["key"]),

  staffMembers: defineTable({
    identity: v.string(),
    role: v.union(v.literal("manager"), v.literal("fulfillment")),
    active: v.boolean(),
  }).index("by_identity", ["identity"]),
}
