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
import { internal } from "./_generated/api.js"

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
    if (current) await ctx.db.patch("staffMembers", current._id, a)
    else await ctx.db.insert("staffMembers", a)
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
    if (a.locationId) {
      check((await ctx.db.get("locations", a.locationId))?.active, "Invalid location")
      await ctx.db.insert("inventoryLevels", {
        variantId,
        locationId: a.locationId,
        onHand: a.onHand ?? 0n,
        committed: 0n,
      })
    }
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
    check((title === undefined || title.trim()) && (await ctx.db.get("products", productId)), "Invalid product")
    check(new Set(prices.map((p) => p.variantId)).size === prices.length, "Invalid variant")
    for (const { variantId, priceMinor } of prices) {
      const variant = await ctx.db.get("productVariants", variantId)
      check(variant?.productId === productId && priceMinor > 0n, "Invalid variant")
    }
    for (const { variantId, priceMinor } of prices) {
      await ctx.db.patch("productVariants", variantId, { priceMinor })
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
  handler: async (ctx, { variantId, locationId, onHand, expectedOnHand }) => {
    await staff(ctx)
    check(
      (await ctx.db.get("productVariants", variantId)) &&
        (await ctx.db.get("locations", locationId))?.active,
      "Invalid inventory item",
    )
    const row = await ctx.db
      .query("inventoryLevels")
      .withIndex("by_variantId_locationId", (q) =>
        q.eq("variantId", variantId).eq("locationId", locationId),
      )
      .unique()
    check(
      (row?.onHand ?? 0n) === expectedOnHand && onHand >= (row?.committed ?? 0n),
      "Stock changed or below committed quantity",
    )
    if (row) await ctx.db.patch("inventoryLevels", row._id, { onHand })
    else await ctx.db.insert("inventoryLevels", { variantId, locationId, onHand, committed: 0n })
  },
})
export const createCollection = mutation({
  args: { title: v.string(), productIds: v.array(v.id("products")) },
  handler: async (ctx, { title, productIds }) => {
    await staff(ctx)
    const handle = encodeURIComponent(title.trim().toLowerCase())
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
    const { role } = await staff(ctx, true)
    const manager = role === "manager"
    const read = <T extends TableName>(name: T) => ctx.db.query(name).collect()
    const privateRows = <T extends TableName>(name: T) => (manager ? read(name) : [])
    const fulfillmentOrders = (await read("fulfillmentOrders")).filter(
      (t) => manager || t.status === "open" || t.status === "closed",
    )
    const orderIds = new Set(fulfillmentOrders.map((t) => t.orderId))
    const taskIds = new Set(fulfillmentOrders.map((t) => t._id))
    const orders = (await read("orders"))
      .filter((o) => manager || orderIds.has(o._id))
      .map((o) =>
        manager
          ? o
          : {
              ...o,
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
            },
      )
    const products = await read("products")
    const productVariants = (await read("productVariants")).map((v) =>
      manager ? v : { ...v, priceMinor: 0n, compareAtMinor: undefined },
    )
    return {
      role,
      shops: await read("shops"),
      staffMembers: await privateRows("staffMembers"),
      customers: await privateRows("customers"),
      products,
      productVariants,
      locations: await read("locations"),
      inventoryLevels: await read("inventoryLevels"),
      orders,
      orderLines: (await read("orderLines")).filter((l) => manager || orderIds.has(l.orderId)),
      fulfillmentOrders,
      fulfillmentOrderLines: (await read("fulfillmentOrderLines")).filter((l) =>
        taskIds.has(l.fulfillmentOrderId),
      ),
      fulfillments: await read("fulfillments"),
      fulfillmentLines: await read("fulfillmentLines"),
      trackingEvents: await read("trackingEvents"),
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
      supportTickets: await privateRows("supportTickets"),
      ticketReplies: await privateRows("ticketReplies"),
      serviceActions: await privateRows("serviceActions"),
    }
  },
})
const replyAction = v.union(
  v.object({ kind: v.literal("freeze"), reason: v.string(), amountMinor: v.int64() }),
  v.object({ kind: v.literal("release"), reason: v.string(), holdId: v.id("walletHolds") }),
  v.object({ kind: v.literal("cancel"), reason: v.string() }),
  v.object({
    kind: v.literal("refund"),
    reason: v.string(),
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
    requestKey: v.optional(v.string()),
    actions: v.optional(v.array(replyAction)),
  },
  handler: async (ctx, a) => {
    const { _id: staffId } = await staff(ctx)
    const { ticketId, body, visibleToCustomer, actions = [] } = a
    const ticket = await ctx.db.get("supportTickets", ticketId)
    check(ticket && body.trim(), "Invalid reply")
    const requestKey =
      a.requestKey ?? digest({ staffId, ticketId, body, visibleToCustomer, actions })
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
        requestKey,
        staffId,
      }))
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
