import { internal } from "./_generated/api.js"
import { v } from "arcubase/values"
import type { Quote } from "@arcubase-packages/ecommerce-shared"
import { mutation, query, type QueryCtx } from "./_generated/server.js"
import type { Doc, Id } from "./_generated/dataModel.js"
import { address } from "./schema/values.js"
import {
  check,
  identity,
  credential,
  customer,
  ownCart,
  ownOrder,
  shop,
  digest,
} from "./lib/access.js"
import { runPricing, runCheckout } from "./lib/commerce/index.js"
import { calculators, checkoutSteps, pricingVersion } from "./extensions/registry.js"
import { requestReturnArgs, requestReturnHandler } from "./lib/fulfillment.js"

const guestToken = v.optional(v.string())
const cart = { cartId: v.id("carts"), guestToken }
const contact = { displayName: v.string(), email: v.string() }
export const register = mutation({
  args: contact,
  handler: async (ctx, a) => {
    const key = await identity(ctx)
    const existing = await ctx.db
      .query("customers")
      .withIndex("by_identity", (q) => q.eq("identity", key))
      .unique()
    if (existing) return existing._id
    check(a.displayName.trim() && a.email.includes("@"), "Invalid contact")
    const customerId = await ctx.db.insert("customers", { ...a, identity: key })
    await ctx.db.insert("wallets", {
      customerId,
      currency: (await shop(ctx)).currency,
      balanceMinor: 0n,
      heldMinor: 0n,
      sequence: 0n,
    })
    return customerId
  },
})
export const saveAddress = mutation({
  args: { address },
  handler: async (ctx, a) =>
    ctx.db.insert("customerAddresses", {
      customerId: (await customer(ctx))._id,
      address: a.address,
    }),
})
export const account = query({
  args: {},
  handler: async (ctx) => {
    const { _id, displayName, email } = await customer(ctx)
    const addresses = await ctx.db
      .query("customerAddresses")
      .withIndex("by_customerId", (q) => q.eq("customerId", _id))
      .collect()
    const orders = await ctx.db
      .query("orders")
      .withIndex("by_customerId_placedAt", (q) => q.eq("customerId", _id))
      .order("desc")
      .collect()
    const wallet = await ctx.db
      .query("wallets")
      .withIndex("by_customerId", (q) => q.eq("customerId", _id))
      .unique()
    return {
      displayName,
      email,
      addresses,
      orders: orders.map(({ _id, number, placedAt, status, totalMinor, currency }) => ({
        _id,
        number,
        placedAt,
        status,
        totalMinor,
        currency,
      })),
      wallet,
    }
  },
})
export const catalog = query({
  args: {},
  handler: async (ctx) => {
    const products = await ctx.db
      .query("products")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect()
    const collections = await ctx.db
      .query("collections")
      .withIndex("by_published", (q) => q.eq("published", true))
      .collect()
    const variants = (await ctx.db.query("productVariants").collect()).filter(
      (v) => v.active && products.some((p) => p._id === v.productId),
    )
    const members = (await ctx.db.query("collectionProducts").collect()).filter(
      (m) =>
        collections.some((c) => c._id === m.collectionId) &&
        products.some((p) => p._id === m.productId),
    )
    return { shop: await shop(ctx), products, variants, collections, members }
  },
})
export const createCart = mutation({
  args: { guestToken, discountCode: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const guestDigest = a.guestToken === undefined ? undefined : credential(a.guestToken)
    if (guestDigest)
      check(
        !(await ctx.db
          .query("carts")
          .withIndex("by_guestDigest", (q) => q.eq("guestDigest", guestDigest))
          .first()),
        "Guest token already used",
      )
    return ctx.db.insert("carts", {
      guestDigest,
      customerId: guestDigest ? undefined : (await customer(ctx))._id,
      version: 0n,
      status: "open",
      discountCode: a.discountCode?.trim().toUpperCase(),
    })
  },
})
export const setLine = mutation({
  args: { ...cart, variantId: v.id("productVariants"), quantity: v.int64() },
  handler: async (ctx, { cartId, guestToken, variantId, quantity }) => {
    const row = await ownCart(ctx, cartId, guestToken)
    check(row.status === "open" && quantity >= 0n, "Invalid cart change")
    const current = await ctx.db
      .query("cartLines")
      .withIndex("by_cartId_variantId", (q) => q.eq("cartId", cartId).eq("variantId", variantId))
      .unique()
    if (quantity) {
      const variant = await ctx.db.get("productVariants", variantId)
      check(
        variant?.active && (await ctx.db.get("products", variant.productId))?.status === "active",
        "Unavailable variant",
      )
      if (current) await ctx.db.patch("cartLines", current._id, { quantity })
      else await ctx.db.insert("cartLines", { cartId, variantId, quantity })
    } else if (current) await ctx.db.delete("cartLines", current._id)
    await ctx.db.patch("carts", cartId, { version: row.version + 1n })
    return row.version + 1n
  },
})
async function prepare(
  ctx: QueryCtx,
  row: Doc<"carts">,
  destination: Doc<"orders">["shippingAddress"],
) {
  check(row.status === "open", "Cart converted")
  const settings = await shop(ctx)
  const lines = await ctx.db
    .query("cartLines")
    .withIndex("by_cartId_variantId", (q) => q.eq("cartId", row._id))
    .collect()
  check(lines.length, "Empty cart")
  const entries = await Promise.all(
    lines.map(async (l) => {
      const variant = await ctx.db.get("productVariants", l.variantId)
      check(variant?.active, "Variant inactive")
      const product = await ctx.db.get("products", variant.productId)
      check(product?.status === "active", "Product no longer available")
      return {
        key: l._id,
        variantId: l.variantId,
        quantity: l.quantity,
        unitPriceMinor: variant.priceMinor,
        currentMinor: 0n,
        sku: variant.sku,
        title: product.title,
        selectedOptions: variant.selectedOptions,
      }
    }),
  )
  const discount = row.discountCode
    ? await ctx.db
        .query("discounts")
        .withIndex("by_code", (q) => q.eq("code", row.discountCode!))
        .unique()
    : null
  check(!row.discountCode || discount?.active, "Invalid discount")
  const quote: Quote = {
    currency: settings.currency,
    shippingMinor: settings.shippingMinor,
    lines: entries,
    destination: {
      countryCode: destination.countryCode,
      region: destination.region,
      postalCode: destination.postalCode,
    },
    discount: discount ? { code: discount.code, ...discount.rule } : undefined,
  }
  return { entries, quote, discount }
}
export const quote = query({
  args: { ...cart, address },
  handler: async (ctx, a) => {
    const row = await ownCart(ctx, a.cartId, a.guestToken)
    const { quote } = await prepare(ctx, row, a.address)
    const { items, ...result } = await runPricing(quote, calculators)
    return {
      ...result,
      cartVersion: row.version,
      items: items.map(({ kind, key, unitPriceMinor, netMinor }) => ({
        kind,
        key,
        unitPriceMinor,
        netMinor,
      })),
    }
  },
})
export const checkout = mutation({
  args: {
    ...cart,
    address,
    cartVersion: v.int64(),
    email: v.string(),
    confirmation: v.string(),
    checkoutKey: v.string(),
  },
  handler: async (ctx, a) => {
    const row = await ownCart(ctx, a.cartId, a.guestToken)
    check(
      a.checkoutKey.trim() &&
        a.email.includes("@") &&
        a.address.recipient.trim() &&
        a.address.city.trim() &&
        a.address.countryCode.trim() &&
        a.address.line1.trim() &&
        a.address.phone.trim(),
      "Invalid checkout details",
    )
    const checkoutKey = digest({ ...a, guestToken: undefined })
    const prior = await ctx.db
      .query("orders")
      .withIndex("by_cartId", (q) => q.eq("cartId", a.cartId))
      .unique()
    if (prior) {
      check(prior.checkoutKey === checkoutKey, "Checkout conflict")
      return prior._id
    }
    const { entries, quote, discount } = await prepare(ctx, row, a.address)
    const levels = (
      await Promise.all(
        entries.map((e) =>
          ctx.db
            .query("inventoryLevels")
            .withIndex("by_variantId_locationId", (q) => q.eq("variantId", e.variantId))
            .collect(),
        ),
      )
    ).flat()
    const inventory = await Promise.all(
      levels.map(async (level) => {
        const location = await ctx.db.get("locations", level.locationId)
        check(location, "Location unavailable")
        return {
          ...level,
          inventoryLevelId: level._id,
          priority: location.priority,
          code: location.code,
          active: location.active,
        }
      }),
    )
    const { pricing, allocations } = await runCheckout(
      {
        quote,
        calculators,
        confirmation: a.confirmation,
        cartVersion: row.version,
        expectedVersion: a.cartVersion,
        inventory,
      },
      checkoutSteps,
    )
    const { items, confirmation, ...totals } = pricing
    const placedAt = Date.now()
    const orderId = await ctx.db.insert("orders", {
      ...totals,
      cartId: a.cartId,
      customerId: row.customerId,
      checkoutKey,
      cartVersion: row.version,
      email: a.email,
      shippingAddress: a.address,
      pricingVersion,
      discountId: discount?._id,
      discountCode: discount?.code,
      discountRule: discount?.rule,
      placedAt,
      expiresAt: placedAt + 30 * 60 * 1000,
      status: "open",
      revision: 0n,
    })
    const lineIds = new Map<string, Id<"orderLines">>()
    for (const [
      pos,
      { key, sku, title, quantity, selectedOptions, variantId },
    ] of entries.entries()) {
      lineIds.set(
        key,
        await ctx.db.insert("orderLines", {
          orderId,
          position: BigInt(pos),
          sku,
          title,
          quantity,
          selectedOptions,
          variantId,
        }),
      )
    }
    for (const item of items)
      await ctx.db.insert("orderAmountItems", {
        ...item,
        orderId,
        orderLineId: lineIds.get(item.key),
        reservedMinor: 0n,
        refundedMinor: 0n,
      })
    const tasks = new Map<string, Id<"fulfillmentOrders">>()
    for (const { inventoryLevelId, quantity, key, locationId } of allocations) {
      const level = levels.find((l) => l._id === inventoryLevelId)
      const orderLineId = lineIds.get(key)
      check(
        level &&
          level.locationId === locationId &&
          orderLineId &&
          level.committed + quantity <= level.onHand,
        "Invalid allocation",
      )
      let fulfillmentOrderId = tasks.get(locationId)
      if (!fulfillmentOrderId) {
        fulfillmentOrderId = await ctx.db.insert("fulfillmentOrders", {
          orderId,
          locationId: level.locationId,
          status: "held",
        })
        tasks.set(locationId, fulfillmentOrderId)
      }
      await ctx.db.insert("fulfillmentOrderLines", {
        fulfillmentOrderId,
        orderLineId,
        inventoryLevelId: level._id,
        quantity,
        fulfilledQuantity: 0n,
      })
      await ctx.db.patch("inventoryLevels", level._id, { committed: level.committed + quantity })
    }
    await ctx.db.patch("carts", row._id, { status: "converted" })
    await ctx.scheduler.runAfter(30 * 60 * 1000, internal.payments.expire, { orderId })
    return orderId
  },
})
export const requestReturn = mutation({ args: requestReturnArgs, handler: requestReturnHandler })

export const order = query({
  args: { orderId: v.id("orders"), guestToken },
  handler: async (ctx, { orderId, guestToken }) => {
    const o = await ownOrder(ctx, orderId, guestToken)
    const lines = await ctx.db
      .query("orderLines")
      .withIndex("by_orderId_position", (q) => q.eq("orderId", orderId))
      .collect()
    const amounts = await ctx.db
      .query("orderAmountItems")
      .withIndex("by_orderId_key", (q) => q.eq("orderId", orderId))
      .collect()
    const tasks = await ctx.db
      .query("fulfillmentOrders")
      .withIndex("by_orderId_locationId", (q) => q.eq("orderId", orderId))
      .collect()
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
      .collect()
    const shipments = []
    for (const task of tasks) {
      const batches = await ctx.db
        .query("fulfillments")
        .withIndex("by_fulfillmentOrderId_requestKey", (q) => q.eq("fulfillmentOrderId", task._id))
        .collect()
      for (const batch of batches) {
        const events = await ctx.db
          .query("trackingEvents")
          .withIndex("by_fulfillmentId_occurredAt", (q) => q.eq("fulfillmentId", batch._id))
          .collect()
        const items = await ctx.db
          .query("fulfillmentLines")
          .withIndex("by_fulfillmentId_fulfillmentOrderLineId", (q) =>
            q.eq("fulfillmentId", batch._id),
          )
          .collect()
        const details = await Promise.all(
          items.map(async (item) => ({
            fulfillmentLineId: item._id,
            quantity: item.quantity,
            orderLineId: (await ctx.db.get("fulfillmentOrderLines", item.fulfillmentOrderLineId))
              ?.orderLineId,
          })),
        )
        shipments.push({
          carrier: batch.carrier,
          trackingNumber: batch.trackingNumber,
          shippedAt: batch.shippedAt,
          lines: details,
          events: events.map(({ occurredAt, status, description, place }) => ({
            occurredAt,
            status,
            description,
            place,
          })),
        })
      }
    }
    return {
      number: o.number,
      status: o.status,
      totalMinor: o.totalMinor,
      currency: o.currency,
      shippingMinor: o.shippingMinor,
      discountMinor: o.discountMinor,
      refundedMinor: amounts.reduce((n, a) => n + a.refundedMinor, 0n),
      payments: payments.map((p) => p.status),
      shipments,
      lines: lines.map((l) => ({
        ...l,
        netMinor: amounts.find((i) => i.orderLineId === l._id)?.netMinor,
      })),
    }
  },
})
export const openTicket = mutation({
  args: { orderId: v.id("orders"), guestToken, subject: v.string(), body: v.string() },
  handler: async (ctx, { orderId, guestToken, subject, body }) => {
    const { customerId } = await ownOrder(ctx, orderId, guestToken)
    check(subject.trim() && body.trim(), "Describe the issue")
    return ctx.db.insert("supportTickets", { orderId, customerId, subject, body, status: "open" })
  },
})
export const ticket = query({
  args: { ticketId: v.id("supportTickets"), guestToken },
  handler: async (ctx, { ticketId, guestToken }) => {
    const ticket = await ctx.db.get("supportTickets", ticketId)
    check(ticket?.orderId, "Ticket not found")
    await ownOrder(ctx, ticket.orderId, guestToken)
    const replies = await ctx.db
      .query("ticketReplies")
      .withIndex("by_ticketId", (q) => q.eq("ticketId", ticketId))
      .collect()
    return {
      subject: ticket.subject,
      body: ticket.body,
      status: ticket.status,
      replies: replies
        .filter((r) => r.visibleToCustomer)
        .map(({ body, _creationTime }) => ({ body, at: _creationTime })),
    }
  },
})
