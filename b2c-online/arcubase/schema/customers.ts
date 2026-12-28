import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { address } from "./values.js"
export const customersTables = {
  customers: defineTable({
    identity: v.string(),
    displayName: v.string(),
    email: v.string(),
  }).index("by_identity", ["identity"]),

  customerAddresses: defineTable({
    customerId: v.id("customers"),
    address: address,
    preferred: v.optional(v.boolean()),
  }).index("by_customerId", ["customerId"]),
}
