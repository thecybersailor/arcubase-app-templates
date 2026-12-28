import { v } from "arcubase/values"
import { mutation, query, type QueryCtx } from "./_generated/server.js"
import { check, customer, staff } from "./lib/access.js"
import { attachment, checkAttachment } from "./lib/attachments.js"
import { isOnline, validateUrl } from "./lib/catalog.js"
import { banner } from "./schema/experience.js"

export const banners = query({
  args: {},
  handler: async (ctx) => {
    await staff(ctx)
    return ctx.db.query("banners").withIndex("by_position").collect()
  },
})
export async function activeBanners(ctx: QueryCtx) {
  const now = Date.now()
  const rows = await ctx.db.query("banners").withIndex("by_position").collect()
  return rows
    .filter(
      (row) =>
        row.enabled &&
        (row.startsAt === undefined || row.startsAt <= now) &&
        (row.endsAt === undefined || now < row.endsAt),
    )
    .map(({ _id, title, caption, label, photo, url }) => ({ _id, title, caption, label, photo, url }))
}
export const saveBanner = mutation({
  args: { id: v.optional(v.id("banners")), ...banner },
  handler: async (ctx, { id, ...data }) => {
    await staff(ctx)
    check(
      data.title.trim() && data.label.trim() && data.position >= 0n,
      "Enter a title, link label and position",
    )
    check(
      [data.startsAt, data.endsAt].every((t) => t === undefined || Number.isFinite(t)) &&
        (data.startsAt === undefined || data.endsAt === undefined || data.startsAt < data.endsAt),
      "Invalid banner schedule",
    )
    validateUrl(data.photo)
    check(/^\/(?:collections|products)\/[^/?#\\\s]+$/.test(data.url), "Choose a store collection or product")
    const [, area, handle] = data.url.split("/")
    if (area === "products") {
      const p = await ctx.db
        .query("products")
        .withIndex("by_handle", (q) => q.eq("handle", decodeURIComponent(handle)))
        .unique()
      check(p && isOnline(p), "Product unavailable")
    } else if (handle !== "all") {
      const c = await ctx.db
        .query("collections")
        .withIndex("by_handle", (q) => q.eq("handle", decodeURIComponent(handle)))
        .unique()
      check(c?.published, "Collection unavailable")
    }
    if (!id) return ctx.db.insert("banners", data)
    check(await ctx.db.get("banners", id), "Unknown banner")
    await ctx.db.replace("banners", id, data)
    return id
  },
})
export const removeBanner = mutation({
  args: { id: v.id("banners") },
  handler: async (ctx, { id }) => {
    await staff(ctx)
    await ctx.db.delete("banners", id)
  },
})
export const setAvatar = mutation({
  args: { file: v.optional(attachment) },
  handler: async (ctx, { file }) => {
    const { _id: customerId } = await customer(ctx)
    const old = await ctx.db
      .query("customerAvatars")
      .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
      .unique()
    if (!file) {
      if (old) await ctx.db.delete("customerAvatars", old._id)
      return
    }
    checkAttachment(file, "image")
    if (old) await ctx.db.patch("customerAvatars", old._id, { file })
    else await ctx.db.insert("customerAvatars", { customerId, file })
  },
})
export const visit = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    const { _id: customerId } = await customer(ctx)
    const product = await ctx.db.get("products", productId)
    check(product && isOnline(product), "Product unavailable")
    const old = await ctx.db
      .query("productVisits")
      .withIndex("by_customer_product", (q) => q.eq("customerId", customerId).eq("productId", productId))
      .unique()
    const visitedAt = Date.now()
    if (old) await ctx.db.patch("productVisits", old._id, { visitedAt })
    else await ctx.db.insert("productVisits", { customerId, productId, visitedAt })
  },
})
export const history = query({
  args: {},
  handler: async (ctx) => {
    const { _id } = await customer(ctx)
    return (
      await ctx.db
        .query("productVisits")
        .withIndex("by_customer_time", (q) => q.eq("customerId", _id))
        .order("desc")
        .collect()
    ).map(({ productId, visitedAt }) => ({ productId, visitedAt }))
  },
})
export const forget = mutation({
  args: { productId: v.optional(v.id("products")) },
  handler: async (ctx, { productId }) => {
    const { _id } = await customer(ctx)
    const rows = await ctx.db
      .query("productVisits")
      .withIndex("by_customer_product", (q) =>
        productId ? q.eq("customerId", _id).eq("productId", productId) : q.eq("customerId", _id),
      )
      .collect()
    for (const row of rows) await ctx.db.delete("productVisits", row._id)
  },
})
