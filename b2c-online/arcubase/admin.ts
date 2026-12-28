import { inboxSnapshot } from "./notifications.js"
import { trackingSnapshot } from "./tracking.js"
import { tagSnapshot, targetTags } from "./labels.js"
import { setStockHandler } from "./lib/stockAdmin.js"
import { importSnapshot } from "./imports.js"
import { integrationsSnapshot } from "./integrations.js"
import { attachment, checkAttachment } from "./lib/attachments.js"
import { gatewayCodes } from "./extensions/gateways.js"
import { availableFor } from "./lib/offer.js"
import { v } from "arcubase/values"
import { action, internalMutation, type MutationCtx, mutation, query } from "./_generated/server.js"
import { check, staff, shop, digest } from "./lib/access.js"
import { optionKey } from "./lib/commerce/index.js"
import { discountRule, options, selected } from "./schema/values.js"
import type { TableName } from "./_generated/dataModel.js"
import { executeService } from "./lib/funds.js"
import {
  shipArgs,
  shipHandler,
  receiveReturnArgs,
  receiveReturnHandler,
} from "./lib/fulfillment.js"
import { internal, components } from "./_generated/api.js"

import { saveArgs, categoryArgs, sharedContentFields } from "./schema/catalog.js"
import {
  isOnline,
  productDetails,
  saveCategoryHandler,
  saveProductHandler,
  validatePublishedVariant,
  channelListing,
  validateUrl,
} from "./lib/catalog.js"

export const saveContent = mutation({
  args: { contentId: v.optional(v.id("sharedContents")), ...sharedContentFields },
  handler: async (ctx, { contentId, title, content, translations }) => {
    await staff(ctx)
    check(title.trim() && content.trim(), "Missing content title or body")
    const locales = new Set<string>()
    for (const t of translations ?? []) {
      check(
        t.locale.trim() && !locales.has(t.locale) && t.title.trim() && t.content.trim(),
        "Invalid content translation",
      )
      locales.add(t.locale)
    }
    const row = { title: title.trim(), content, translations }
    if (!contentId) return ctx.db.insert("sharedContents", row)
    check(await ctx.db.get("sharedContents", contentId), "Unknown shared content")
    await ctx.db.patch("sharedContents", contentId, row)
    return contentId
  },
})
export const deleteContent = mutation({
  args: { contentId: v.id("sharedContents") },
  handler: async (ctx, { contentId }) => {
    await staff(ctx)
    check(await ctx.db.get("sharedContents", contentId), "Unknown shared content")
    const products = await ctx.db.query("products").collect()
    check(
      !products.some((p) => p.details?.sharedContent?.some((c) => c.contentId === contentId)),
      "Shared content is in use",
    )
    await ctx.db.delete("sharedContents", contentId)
  },
})

export const saveCategory = mutation({ args: categoryArgs, handler: saveCategoryHandler })
export const saveProduct = mutation({ args: saveArgs, handler: saveProductHandler })
export const prepareMedia = mutation({
  args: { contentType: v.string(), size: v.float64() },
  handler: async (ctx, { contentType, size }) => {
    await staff(ctx)
    check(
      /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm))$/.test(contentType) &&
        Number.isSafeInteger(size) &&
        size > 0,
      "Invalid media",
    )
    const path =
      "products/" +
      digest([Date.now(), Math.random(), size, contentType]) +
      "." +
      contentType.split("/")[1]
    return ctx.getPublicStorage("media").createUpload({ contentType, size, path })
  },
})
export const uploadedMedia = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    await staff(ctx)
    const bucket = ctx.getPublicStorage("media")
    const meta = await bucket.getMetadata(storageId)
    check(
      meta?.path.startsWith("products/") && meta.deletionPolicy.type === "reference",
      "Configure reference counting for products/ in media",
    )
    const url = await bucket.getPublicUrl(storageId)
    check(url, "Media unavailable")
    return url
  },
})

const storeSettings = { name: v.string(), currency: v.string() }
const initialStore = { identity: v.string(), ...storeSettings }
async function provisionStore(
  ctx: MutationCtx,
  a: { identity: string; name: string; currency: string },
) {
  check(
    !(await ctx.db.query("shops").first()) && !(await ctx.db.query("staffMembers").first()),
    "Already initialized",
  )
  check(
    a.identity.trim() && a.name.trim() && /^[A-Z]{3}$/.test(a.currency),
    "Invalid store settings",
  )
  await ctx.db.insert("shops", {
    name: a.name.trim(),
    currency: a.currency,
    key: "default",
    shippingMinor: 0n,
  })
  return ctx.db.insert("staffMembers", {
    identity: a.identity.trim(),
    active: true,
    role: "manager",
  })
}
export const provision = internalMutation({ args: initialStore, handler: provisionStore })
export const initialize = mutation({
  args: initialStore,
  handler: async (ctx, a) => {
    check(
      ctx.auth.identity.mode === "anonymous" && ctx.auth.identity.actor === "admin",
      "Only the Arcubase operator can initialize",
    )
    return provisionStore(ctx, a)
  },
})
export const setStaff = mutation({
  args: {
    identity: v.string(),
    role: v.union(v.literal("manager"), v.literal("fulfillment")),
    active: v.boolean(),
  },
  handler: async (ctx, a) => {
    const manager = await staff(ctx)
    check(
      a.identity.trim() && manager.identity !== a.identity && a.identity.trim() === a.identity,
      "Invalid staff change",
    )
    const current = await ctx.db
      .query("staffMembers")
      .withIndex("by_identity", (q) => q.eq("identity", a.identity))
      .unique()
    if (current?.role === a.role && current.active === a.active) return
    const id = current?._id ?? (await ctx.db.insert("staffMembers", a))
    if (current) await ctx.db.patch("staffMembers", current._id, a)
    await ctx.runMutation(components.auditlog.api.record, {
      actor: { type: "user", id: manager._id },
      source: "admin",
      result: "success",
      subjectId: id,
      action: "staff.changed",
      summary: a.identity,
      targets: [{ type: "staff", id }],
      details: {
        before: current ? (current.active ? current.role : "disabled") : "new",
        after: a.active ? a.role : "disabled",
        role: a.role,
      },
    })
  },
})
export const settings = mutation({
  args: { name: v.string(), shippingMinor: v.int64() },
  handler: async (ctx, a) => {
    await staff(ctx)
    check(a.name.trim() && a.shippingMinor >= 0n, "Invalid settings")
    await ctx.db.patch("shops", (await shop(ctx))._id, a)
  },
})
export const createLocation = mutation({
  args: { code: v.string(), name: v.string() },
  handler: async (ctx, a) => {
    await staff(ctx)
    const code = a.code.trim().toUpperCase()
    check(
      code &&
        a.name.trim() &&
        !(await ctx.db
          .query("locations")
          .withIndex("by_code", (q) => q.eq("code", code))
          .first()),
      "Invalid or duplicate location",
    )
    return ctx.db.insert("locations", {
      code,
      name: a.name.trim(),
      priority: BigInt((await ctx.db.query("locations").collect()).length),
      active: true,
    })
  },
})
export const createProduct = mutation({
  args: {
    title: v.string(),
    sku: v.string(),
    priceMinor: v.int64(),
    options: v.optional(options),
    selectedOptions: v.optional(selected),
    description: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    locationId: v.optional(v.id("locations")),
    onHand: v.optional(v.int64()),
  },
  handler: async (ctx, a) => {
    await staff(ctx)
    const sku = a.sku.trim().toUpperCase(),
      handle = encodeURIComponent(sku.toLowerCase())
    check(
      a.title.trim() &&
        sku &&
        a.priceMinor > 0n &&
        (a.onHand ?? 0n) >= 0n &&
        (!a.onHand || a.locationId),
      "Invalid product",
    )
    check(
      !(await ctx.db
        .query("productVariants")
        .withIndex("by_sku", (q) => q.eq("sku", sku))
        .first()) &&
        !(await ctx.db
          .query("products")
          .withIndex("by_handle", (q) => q.eq("handle", handle))
          .first()),
      "Duplicate SKU",
    )
    if (a.imageUrl) validateUrl(a.imageUrl)
    const productId = await ctx.db.insert("products", {
      title: a.title.trim(),
      handle,
      description: a.description ?? "",
      options: a.options ?? [],
      imageUrls: a.imageUrl ? [a.imageUrl] : [],
      status: "active",
    })
    const variantId = await ctx.db.insert("productVariants", {
      productId,
      sku,
      selectedOptions: a.selectedOptions ?? [],
      optionKey: optionKey(a.options ?? [], a.selectedOptions ?? []),
      priceMinor: a.priceMinor,
      active: true,
    })
    if (a.locationId)
      await setStockHandler(ctx, {
        variantId,
        locationId: a.locationId,
        onHand: a.onHand ?? 0n,
        expectedOnHand: 0n,
      })
    return { productId, variantId }
  },
})
export const updateProduct = mutation({
  args: {
    productId: v.id("products"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    imageUrls: v.optional(v.array(v.string())),
    status: v.optional(v.union(v.literal("active"), v.literal("archived"), v.literal("draft"))),
    prices: v.array(v.object({ variantId: v.id("productVariants"), priceMinor: v.int64() })),
  },
  handler: async (ctx, { productId, title, description, imageUrls, status, prices }) => {
    await staff(ctx)
    const product = await ctx.db.get("products", productId)
    check(product && (title === undefined || title.trim()), "Invalid product")
    if (imageUrls !== undefined) {
      check(product.details?.media === undefined, "Update structured media through saveProduct")
      for (const url of imageUrls) validateUrl(url)
    }
    check(new Set(prices.map((p) => p.variantId)).size === prices.length, "Invalid variant")
    for (const { variantId, priceMinor } of prices) {
      const variant = await ctx.db.get("productVariants", variantId)
      check(variant?.productId === productId, "Invalid variant")
      check(
        priceMinor > 0n &&
          (variant.compareAtMinor === undefined || priceMinor < variant.compareAtMinor),
        "Invalid variant price",
      )
    }
    for (const { variantId, priceMinor } of prices) {
      await ctx.db.patch("productVariants", variantId, { priceMinor })
    }
    if (status === "active") {
      const variants = await ctx.db
        .query("productVariants")
        .withIndex("by_productId_optionKey", (q) => q.eq("productId", productId))
        .collect()
      const locations = new Set(
        (await ctx.db.query("locations").collect()).filter((l) => l.active).map((l) => l._id),
      )
      for (const variant of variants) validatePublishedVariant(variant, locations)
    }
    const changes = {
      ...(title !== undefined ? { title: title.trim() } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(imageUrls !== undefined ? { imageUrls } : {}),
      ...(status !== undefined ? { status } : {}),
    }
    if (Object.keys(changes).length) await ctx.db.patch("products", productId, changes)
  },
})
export const setProductStatus = mutation({
  args: {
    productId: v.id("products"),
    status: v.union(v.literal("active"), v.literal("archived"), v.literal("draft")),
  },
  handler: async (ctx, a) => {
    await staff(ctx)
    if (a.status === "active") {
      const variants = await ctx.db
        .query("productVariants")
        .withIndex("by_productId_optionKey", (q) => q.eq("productId", a.productId))
        .collect()
      const locations = new Set(
        (await ctx.db.query("locations").collect()).filter((l) => l.active).map((l) => l._id),
      )
      for (const variant of variants) validatePublishedVariant(variant, locations)
    }
    await ctx.db.patch("products", a.productId, { status: a.status })
  },
})
export const setStock = mutation({
  args: {
    variantId: v.id("productVariants"),
    locationId: v.id("locations"),
    onHand: v.int64(),
    expectedOnHand: v.int64(),
  },
  handler: setStockHandler,
})
export const createCollection = mutation({
  args: { title: v.string(), productIds: v.array(v.id("products")) },
  handler: async (ctx, { title, productIds }) => {
    await staff(ctx)
    const slug = encodeURIComponent(title.trim().toLowerCase())
    const handle = ["all", ".", ".."].includes(slug) ? "collection-" + slug : slug
    check(
      handle &&
        new Set(productIds).size === productIds.length &&
        !(await ctx.db
          .query("collections")
          .withIndex("by_handle", (q) => q.eq("handle", handle))
          .first()),
      "Invalid or duplicate collection",
    )
    const collectionId = await ctx.db.insert("collections", { title, handle, published: true })
    for (const [i, productId] of productIds.entries()) {
      check(await ctx.db.get("products", productId), "Unknown product")
      await ctx.db.insert("collectionProducts", { productId, collectionId, position: BigInt(i) })
    }
    return collectionId
  },
})
export const createDiscount = mutation({
  args: { code: v.string(), rule: discountRule },
  handler: async (ctx, { code, rule }) => {
    await staff(ctx)
    code = code.trim().toUpperCase()
    check(
      code &&
        (rule.kind === "fixed"
          ? rule.amountMinor > 0n
          : rule.basisPoints > 0n && rule.basisPoints <= 10000n),
      "Invalid discount",
    )
    check(
      !(await ctx.db
        .query("discounts")
        .withIndex("by_code", (q) => q.eq("code", code))
        .first()),
      "Discount already exists",
    )
    return ctx.db.insert("discounts", { code, rule, active: true })
  },
})

export const snapshot = query({
  args: {},
  handler: async (ctx) => {
    const member = await staff(ctx, true)
    const { role, _id: currentStaffId } = member
    const manager = role === "manager"
    const read = <T extends TableName>(name: T) => ctx.db.query(name).collect()
    const privateRows = <T extends TableName>(name: T) => (manager ? read(name) : [])
    const fulfillmentOrders = (await read("fulfillmentOrders")).filter(
      (t) => manager || t.status === "open" || t.status === "closed",
    )
    const orderIds = new Set(fulfillmentOrders.map((t) => t.orderId))
    const taskIds = new Set(fulfillmentOrders.map((t) => t._id))
    const fulfillments = (await read("fulfillments")).filter(
      (shipment) => manager || taskIds.has(shipment.fulfillmentOrderId),
    )
    const shipmentIds = new Set(fulfillments.map((shipment) => shipment._id))
    const orders = (await read("orders"))
      .filter((o) => manager || orderIds.has(o._id))
      .map((o) =>
        manager
          ? o
          : {
              _id: o._id,
              _creationTime: o._creationTime,
              number: o.number,
              cartId: o.cartId,
              cartVersion: o.cartVersion,
              shippingAddress: o.shippingAddress,
              currency: o.currency,
              pricingVersion: o.pricingVersion,
              deliveryMode: o.deliveryMode,
              status: o.status,
              placedAt: o.placedAt,
              expiresAt: o.expiresAt,
              revision: o.revision,
              email: "",
              checkoutKey: "",
              customerId: undefined,
              discountId: undefined,
              discountCode: undefined,
              discountRule: undefined,
              totalMinor: 0n,
              itemsMinor: 0n,
              discountMinor: 0n,
              shippingMinor: 0n,
              taxMinor: 0n,
            },
      )
    const catalog = await read("products")
    const online = new Set(catalog.filter(isOnline).map((p) => p._id))
    const products = manager
      ? await productDetails(ctx, catalog)
      : catalog.map((p) => ({ ...p, details: undefined }))
    const tagged = async <T extends { _id: string }>(
      system: "orders" | "customers" | "tickets",
      records: T[],
    ) => {
      const tags = await targetTags(
        ctx,
        system,
        records.map((r) => r._id),
      )
      return records.map((row, i) => ({ ...row, tags: tags[i] }))
    }
    const variants = await read("productVariants")
    const locations = await read("locations")
    const active = new Set(locations.filter((l) => l.active).map((l) => l._id))
    const inventoryLevels = await read("inventoryLevels")
    const stock = inventoryLevels.map(
      ({ variantId, locationId, onHand, committed, backordered }) => {
        const n = onHand - committed - (backordered ?? 0n)
        return { variantId, locationId, available: n > 0n ? n : 0n }
      },
    )
    const byVariant = new Map(
      variants.filter((v) => v.active && online.has(v.productId)).map((v) => [v._id, v]),
    )
    const levels = new Map(stock.map((s) => [JSON.stringify([s.variantId, s.locationId]), s]))
    const availability = variants.flatMap((v) => {
      const parts = v.rules?.bundle?.length
        ? v.rules.bundle.flatMap(({ variantId }) => byVariant.get(variantId) ?? [])
        : [v]
      return [...active].map((locationId) => {
        const rows = parts.flatMap(
          (part) => levels.get(JSON.stringify([part._id, locationId])) ?? [],
        )
        return {
          variantId: v._id,
          locationId,
          available: availableFor(v, parts, rows, active, locationId),
        }
      })
    })
    const productVariants = variants.map((v) =>
      manager
        ? v
        : {
            ...v,
            priceMinor: 0n,
            compareAtMinor: undefined,
            privateTerms: undefined,
            rules: undefined,
          },
    )
    return {
      role,
      currentStaffId,
      inbox: await inboxSnapshot(ctx, member),
      trackingQueue: await trackingSnapshot(ctx, fulfillments),
      audit: manager ? await ctx.runQuery(components.auditlog.api.listRecent, { limit: 100 }) : [],
      ...(manager ? await importSnapshot(ctx) : {}),
      integrations: manager ? await integrationsSnapshot(ctx) : undefined,
      shops: await read("shops"),
      staffMembers: await privateRows("staffMembers"),
      customers: await tagged("customers", await privateRows("customers")),
      tagSystems: manager ? await tagSnapshot(ctx) : undefined,
      products,
      productCategories: await privateRows("productCategories"),
      sharedContents: await privateRows("sharedContents"),
      productVariants,
      locations,
      inventoryLevels,
      availability,
      gatewayCodes: manager ? gatewayCodes : [],
      orders: await tagged("orders", orders),
      orderLines: (await read("orderLines"))
        .filter((l) => manager || orderIds.has(l.orderId))
        .map((line) => (manager ? line : { ...line, taxBps: undefined })),
      fulfillmentOrders,
      fulfillmentOrderLines: (await read("fulfillmentOrderLines")).filter((l) =>
        taskIds.has(l.fulfillmentOrderId),
      ),
      fulfillments,
      fulfillmentLines: (await read("fulfillmentLines")).filter(
        (line) => manager || shipmentIds.has(line.fulfillmentId),
      ),
      trackingEvents: (await read("trackingEvents")).filter(
        (event) => manager || shipmentIds.has(event.fulfillmentId),
      ),
      collections: await privateRows("collections"),
      collectionProducts: await privateRows("collectionProducts"),
      discounts: await privateRows("discounts"),
      orderAmountItems: await privateRows("orderAmountItems"),
      payments: await privateRows("payments"),
      orderTransactions: await privateRows("orderTransactions"),
      refunds: await privateRows("refunds"),
      refundLines: await privateRows("refundLines"),
      refundAllocations: await privateRows("refundAllocations"),
      returns: await privateRows("returns"),
      returnLines: await privateRows("returnLines"),
      wallets: await privateRows("wallets"),
      walletTopUps: await privateRows("walletTopUps"),
      walletEntries: await privateRows("walletEntries"),
      walletHolds: await privateRows("walletHolds"),
      supportTickets: await tagged("tickets", await privateRows("supportTickets")),
      ticketReplies: await privateRows("ticketReplies"),
      serviceActions: await privateRows("serviceActions"),
    }
  },
})
const actionNotes = { reason: v.string(), publicNote: v.optional(v.string()) }
const replyAction = v.union(
  v.object({ kind: v.literal("freeze"), ...actionNotes, amountMinor: v.int64() }),
  v.object({ kind: v.literal("release"), ...actionNotes, holdId: v.id("walletHolds") }),
  v.object({ kind: v.literal("cancel"), ...actionNotes }),
  v.object({
    kind: v.literal("refund"),
    ...actionNotes,
    lines: v.array(
      v.object({
        amountItemId: v.id("orderAmountItems"),
        returnLineId: v.optional(v.id("returnLines")),
        quantity: v.optional(v.int64()),
        amountMinor: v.optional(v.int64()),
      }),
    ),
  }),
)
export const reply = mutation({
  args: {
    ticketId: v.id("supportTickets"),
    body: v.string(),
    visibleToCustomer: v.boolean(),
    photo: v.optional(attachment),
    requestKey: v.optional(v.string()),
    actions: v.optional(v.array(replyAction)),
  },
  handler: async (ctx, a) => {
    const { _id: staffId } = await staff(ctx)
    const { ticketId, body, visibleToCustomer, actions = [] } = a
    const ticket = await ctx.db.get("supportTickets", ticketId)
    check(ticket && (body.trim() || a.photo), "Invalid reply")
    if (a.photo) checkAttachment(a.photo, "image")
    const requestKey =
      a.requestKey ??
      digest({ staffId, ticketId, body, photo: a.photo, visibleToCustomer, actions })
    const existing = await ctx.db
      .query("ticketReplies")
      .withIndex("by_requestKey", (q) => q.eq("requestKey", requestKey))
      .unique()
    if (existing) {
      const linked = await ctx.db
        .query("serviceActions")
        .withIndex("by_replyId", (q) => q.eq("replyId", existing._id))
        .collect()
      check(
        existing.staffId === staffId &&
          existing.ticketId === ticketId &&
          existing.body === body &&
          existing.photo?.name === a.photo?.name &&
          existing.photo?.data === a.photo?.data &&
          existing.visibleToCustomer === visibleToCustomer &&
          linked.length === actions.length,
        "Reply key conflict",
      )
    } else check(ticket.status === "open", "Ticket closed")
    const replyId =
      existing?._id ??
      (await ctx.db.insert("ticketReplies", {
        ticketId,
        body,
        visibleToCustomer,
        photo: a.photo,
        requestKey,
        staffId,
      }))
    if (!existing && visibleToCustomer) {
      const messageVersion = (ticket.messageVersion ?? 1) + 1
      await ctx.db.patch("supportTickets", ticketId, {
        messageVersion,
        customerUnread: messageVersion,
      })
    }
    for (const [index, action] of actions.entries()) {
      const target =
        action.kind === "cancel" || action.kind === "refund"
          ? { orderId: ticket.orderId }
          : { customerId: ticket.customerId }
      await executeService(
        ctx,
        action.kind,
        { ...action, ...target, requestKey: digest(["reply", replyId, index]) },
        replyId,
      )
    }
    return replyId
  },
})
export const ship = mutation({ args: shipArgs, handler: shipHandler })
export const receiveReturn = mutation({ args: receiveReturnArgs, handler: receiveReturnHandler })

export const addVariant = mutation({
  args: {
    productId: v.id("products"),
    sku: v.string(),
    priceMinor: v.int64(),
    selectedOptions: selected,
  },
  handler: async (ctx, a) => {
    await staff(ctx)
    const product = await ctx.db.get("products", a.productId)
    const sku = a.sku.trim().toUpperCase()
    check(product && sku && a.priceMinor > 0n, "Invalid variant")
    const key = optionKey(product.options, a.selectedOptions)
    check(
      !(await ctx.db
        .query("productVariants")
        .withIndex("by_productId_optionKey", (q) =>
          q.eq("productId", a.productId).eq("optionKey", key),
        )
        .first()),
      "Option combination exists",
    )
    check(
      !(await ctx.db
        .query("productVariants")
        .withIndex("by_sku", (q) => q.eq("sku", sku))
        .first()),
      "Duplicate SKU",
    )
    return ctx.db.insert("productVariants", { ...a, sku, optionKey: key, active: true })
  },
})
export const reviewReturn = mutation({
  args: { returnId: v.id("returns"), approved: v.boolean() },
  handler: async (ctx, { returnId, approved }) => {
    await staff(ctx)
    const row = await ctx.db.get("returns", returnId)
    const status = approved ? "approved" : "rejected"
    check(row && (row.status === "requested" || row.status === status), "Return already reviewed")
    if (row.status === status) return
    const order = await ctx.db.get("orders", row.orderId)
    check(order, "Invalid order")
    await ctx.db.patch("returns", returnId, { status })
    await ctx.db.patch("orders", order._id, { revision: order.revision + 1n })
  },
})
export const initializeHosted = action({
  args: storeSettings,
  async handler(ctx, a): Promise<void> {
    const identity = (await ctx.auth.getUserIdentity())?.tokenIdentifier
    check(identity && identity === ctx.env.INITIAL_MANAGER_ID, "Initial manager access denied")
    await ctx.runMutation(internal.admin.provision, { ...a, identity })
  },
})

export const channelListings = query({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    await staff(ctx)
    const variants = await ctx.db.query("productVariants").collect()
    const contents = await ctx.db.query("sharedContents").collect()
    return (await productDetails(ctx, await ctx.db.query("products").collect())).flatMap(
      (product) => channelListing(product, variants, name, contents) ?? [],
    )
  },
})
export const recordChannelSync = mutation({
  args: {
    name: v.string(),
    productId: v.id("products"),
    revision: v.string(),
    externalId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { name, productId, revision, externalId, error }) => {
    await staff(ctx)
    const product = await ctx.db.get("products", productId)
    check(product?.details?.channels, "Unknown channel")
    const variants = await ctx.db
      .query("productVariants")
      .withIndex("by_productId_optionKey", (q) => q.eq("productId", productId))
      .collect()
    const current = channelListing(
      (await productDetails(ctx, [product]))[0],
      variants,
      name,
      await ctx.db.query("sharedContents").collect(),
    )
    check(current && current.revision === revision, "Listing changed")
    check(error?.trim() || externalId?.trim() || current.externalId, "Missing channel reference")
    const channels = product.details.channels.map((c) =>
      c.name === current.name
        ? {
            ...c,
            externalId: externalId?.trim() || c.externalId,
            error: error?.trim() || undefined,
          }
        : c,
    )
    await ctx.db.patch("products", productId, { details: { ...product.details, channels } })
    return productId
  },
})

export const updateLocation = mutation({
  args: {
    locationId: v.id("locations"),
    name: v.string(),
    active: v.boolean(),
    priority: v.int64(),
  },
  handler: async (ctx, { locationId, name, active, priority }) => {
    await staff(ctx)
    const location = await ctx.db.get("locations", locationId)
    check(location && name.trim() && priority >= 0n, "Invalid location")
    if (location.active && !active) {
      for (const status of ["held", "open"] as const) {
        const pending = await ctx.db
          .query("fulfillmentOrders")
          .withIndex("by_locationId_status", (q) =>
            q.eq("locationId", locationId).eq("status", status),
          )
          .first()
        check(!pending, "Location has pending fulfillment orders")
      }
      const levels = await ctx.db
        .query("inventoryLevels")
        .withIndex("by_locationId_variantId", (q) => q.eq("locationId", locationId))
        .collect()
      check(
        levels.every((level) => level.committed === 0n && (level.backordered ?? 0n) === 0n),
        "Location has committed or backordered inventory",
      )
      const referencesLocation = (term: { locationId?: string }) => term.locationId === locationId
      for (const variant of await ctx.db.query("productVariants").collect()) {
        check(
          !variant.rules?.offers?.some(referencesLocation) &&
            !variant.rules?.routes?.some(referencesLocation) &&
            !variant.privateTerms?.customerPrices?.some(referencesLocation),
          "Location is referenced by a variant offer, route or customer price",
        )
      }
    }
    await ctx.db.patch("locations", locationId, { name: name.trim(), active, priority })
  },
})

export const updateCollection = mutation({
  args: {
    collectionId: v.id("collections"),
    title: v.string(),
    published: v.boolean(),
    productIds: v.array(v.id("products")),
  },
  handler: async (ctx, { collectionId, title, published, productIds }) => {
    await staff(ctx)
    check(
      title.trim() &&
        new Set(productIds).size === productIds.length &&
        (await ctx.db.get("collections", collectionId)),
      "Invalid collection",
    )
    const members = await ctx.db
      .query("collectionProducts")
      .withIndex("by_collectionId_position", (q) => q.eq("collectionId", collectionId))
      .collect()
    const remaining = new Map(members.map((m) => [m.productId, m]))
    for (const [index, productId] of productIds.entries()) {
      check(await ctx.db.get("products", productId), "Unknown product")
      const member = remaining.get(productId)
      const position = BigInt(index)
      if (!member) await ctx.db.insert("collectionProducts", { collectionId, productId, position })
      else if (member.position !== position)
        await ctx.db.patch("collectionProducts", member._id, { position })
      remaining.delete(productId)
    }
    for (const member of remaining.values()) await ctx.db.delete("collectionProducts", member._id)
    await ctx.db.patch("collections", collectionId, { title: title.trim(), published })
  },
})

export const updateDiscount = mutation({
  args: { discountId: v.id("discounts"), active: v.boolean(), rule: discountRule },
  handler: async (ctx, { discountId, active, rule }) => {
    await staff(ctx)
    check(
      (await ctx.db.get("discounts", discountId)) &&
        (rule.kind === "fixed"
          ? rule.amountMinor > 0n
          : rule.basisPoints > 0n && rule.basisPoints <= 10000n),
      "Invalid discount",
    )
    await ctx.db.patch("discounts", discountId, { active, rule })
  },
})

export const setTicketStatus = mutation({
  args: {
    ticketId: v.id("supportTickets"),
    status: v.union(v.literal("open"), v.literal("closed")),
  },
  handler: async (ctx, { ticketId, status }) => {
    await staff(ctx)
    const ticket = await ctx.db.get("supportTickets", ticketId)
    check(ticket, "Unknown ticket")
    if (ticket.status !== status) await ctx.db.patch("supportTickets", ticketId, { status })
  },
})
