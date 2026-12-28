import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { attachment } from "../lib/attachments.js"

export const banner = {
  title: v.string(),
  caption: v.string(),
  label: v.string(),
  photo: v.string(),
  url: v.string(),
  position: v.int64(),
  enabled: v.boolean(),
  startsAt: v.optional(v.float64()),
  endsAt: v.optional(v.float64()),
}
export const experienceTables = {
  banners: defineTable(banner).index("by_position", ["position"]),
  customerAvatars: defineTable({ customerId: v.id("customers"), file: attachment }).index("by_customerId", [
    "customerId",
  ]),
  productVisits: defineTable({
    customerId: v.id("customers"),
    productId: v.id("products"),
    visitedAt: v.float64(),
  })
    .index("by_customer_product", ["customerId", "productId"])
    .index("by_customer_time", ["customerId", "visitedAt"]),
}
