import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
import { options, selected } from "./values.js"
import { sharedContentFields, categoryArgs, details, rules, privateTerms } from "./catalog.js"
export const productsTables = {
  sharedContents: defineTable(sharedContentFields),
  productCategories: defineTable(categoryArgs).index("by_path", ["path"]),
  favorites: defineTable({ customerId: v.id("customers"), productId: v.id("products") }).index(
    "by_customerId_productId",
    ["customerId", "productId"],
  ),
  products: defineTable({
    handle: v.string(),
    title: v.string(),
    description: v.string(),
    imageUrls: v.array(v.string()),
    options: options,
    details,
    status: v.union(v.literal("draft"), v.literal("active"), v.literal("archived")),
  })
    .index("by_handle", ["handle"])
    .index("by_status", ["status"]),

  productVariants: defineTable({
    productId: v.id("products"),
    sku: v.string(),
    barcode: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    selectedOptions: selected,
    optionKey: v.string(),
    priceMinor: v.int64(),
    compareAtMinor: v.optional(v.int64()),
    active: v.boolean(),
    rules,
    privateTerms,
  })
    .index("by_productId_optionKey", ["productId", "optionKey"])
    .index("by_sku", ["sku"]),

  collections: defineTable({
    handle: v.string(),
    title: v.string(),
    published: v.boolean(),
  })
    .index("by_handle", ["handle"])
    .index("by_published", ["published"]),

  collectionProducts: defineTable({
    collectionId: v.id("collections"),
    productId: v.id("products"),
    position: v.int64(),
  })
    .index("by_collectionId_position", ["collectionId", "position"])
    .index("by_collectionId_productId", ["collectionId", "productId"])
    .index("by_productId", ["productId"]),
}
