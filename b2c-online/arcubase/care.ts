import { v } from "arcubase/values"
import { mutation, query, type QueryCtx } from "./_generated/server.js"
import type { Doc, Id } from "./_generated/dataModel.js"
import { check, customer, ownOrder, staff } from "./lib/access.js"
import { attachment, checkAttachment } from "./lib/attachments.js"
import { ownTicket, reviewableLines } from "./lib/care.js"
import { isOnline } from "./lib/catalog.js"
import { invoiceProfile } from "./schema/care.js"

const orderId = v.optional(v.id("orders"))
const guestToken = v.optional(v.string())

async function memberOrders(ctx: QueryCtx, customerId: Id<"customers">, id?: Id<"orders">) {
  if (id) {
    const order = await ownOrder(ctx, id)
    check(order.customerId === customerId, "Order unavailable")
    return [order]
  }
  return ctx.db
    .query("orders")
    .withIndex("by_customerId_placedAt", (q) => q.eq("customerId", customerId))
    .order("desc")
    .collect()
}

export const productReviews = query({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    const product = await ctx.db.get("products", productId)
    check(product && isOnline(product), "Product unavailable")
    const reviews = await ctx.db
      .query("reviews")
      .withIndex("by_productId", (q) => q.eq("productId", productId))
      .order("desc")
      .collect()
    return reviews.map(({ _id, _creationTime, rating, body, photo, reply }) => ({
      _id,
      _creationTime,
      rating,
      body,
      photo,
      reply,
    }))
  },
})

export const myReviews = query({
  args: { orderId },
  handler: async (ctx, { orderId }) => {
    const customerId = (await customer(ctx))._id
    const orders = await memberOrders(ctx, customerId, orderId)
    const reviews = await ctx.db
      .query("reviews")
      .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
      .collect()
    const items = []
    for (const order of orders) {
      if (order.status === "cancelled") continue
      for (const id of await reviewableLines(ctx, order._id)) {
        const line = await ctx.db.get("orderLines", id)
        if (line && line.orderId === order._id)
          items.push({
            orderLineId: id,
            title: line.title,
            sku: line.sku,
            number: order.number,
            review: reviews.find((r) => r.orderLineId === id),
          })
      }
    }
    return items
  },
})

export const review = mutation({
  args: {
    orderLineId: v.id("orderLines"),
    rating: v.float64(),
    body: v.string(),
    photo: v.optional(attachment),
  },
  handler: async (ctx, a) => {
    const line = await ctx.db.get("orderLines", a.orderLineId)
    check(line, "Order line unavailable")
    const order = await ownOrder(ctx, line.orderId)
    check(
      order.customerId &&
        order.status !== "cancelled" &&
        (await reviewableLines(ctx, line.orderId)).has(line._id),
      "Confirm receipt before reviewing",
    )
    check(
      Number.isInteger(a.rating) && a.rating >= 1 && a.rating <= 5 && a.body.trim(),
      "Invalid review",
    )
    if (a.photo) checkAttachment(a.photo, "image")
    const existing = await ctx.db
      .query("reviews")
      .withIndex("by_orderLineId", (q) => q.eq("orderLineId", line._id))
      .first()
    check(!existing, "Already reviewed")
    const variant = await ctx.db.get("productVariants", line.variantId)
    check(variant, "Product unavailable")
    return ctx.db.insert("reviews", {
      ...a,
      title: line.title,
      customerId: order.customerId,
      productId: variant.productId,
      orderId: line.orderId,
    })
  },
})

export const replyReview = mutation({
  args: { reviewId: v.id("reviews"), reply: v.string() },
  handler: async (ctx, { reviewId, reply }) => {
    await staff(ctx)
    check(reply.trim() && (await ctx.db.get("reviews", reviewId)), "Invalid reply")
    await ctx.db.patch("reviews", reviewId, { reply: reply.trim() })
  },
})

export const saveProfile = mutation({
  args: { profile: invoiceProfile, profileId: v.optional(v.id("invoiceProfiles")) },
  handler: async (ctx, { profile, profileId }) => {
    const customerId = (await customer(ctx))._id
    check(
      profile.title.trim() && (profile.kind === "personal" || profile.taxId?.trim()),
      "Incomplete invoice profile",
    )
    if (profileId) {
      check(
        (await ctx.db.get("invoiceProfiles", profileId))?.customerId === customerId,
        "Profile unavailable",
      )
      await ctx.db.patch("invoiceProfiles", profileId, { profile })
      return profileId
    }
    return ctx.db.insert("invoiceProfiles", { customerId, profile })
  },
})
export const deleteProfile = mutation({
  args: { profileId: v.id("invoiceProfiles") },
  handler: async (ctx, { profileId }) => {
    const owner = await customer(ctx)
    check(
      (await ctx.db.get("invoiceProfiles", profileId))?.customerId === owner._id,
      "Profile unavailable",
    )
    await ctx.db.delete("invoiceProfiles", profileId)
  },
})

async function billable(ctx: QueryCtx, order: Doc<"orders">) {
  if (order.status === "cancelled") return 0n
  const payments = await ctx.db
    .query("payments")
    .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
    .collect()
  if (!payments.some((p) => p.status === "succeeded")) return 0n
  const refunds = await ctx.db
    .query("refunds")
    .withIndex("by_orderId_requestKey", (q) => q.eq("orderId", order._id))
    .collect()
  if (refunds.some((r) => r.status === "reserved")) return 0n
  return (
    order.totalMinor -
    refunds.reduce((sum, r) => (r.status === "settled" ? sum + r.totalMinor : sum), 0n)
  )
}

export const myInvoices = query({
  args: { orderId },
  handler: async (ctx, { orderId }) => {
    const customerId = (await customer(ctx))._id
    const orders = await memberOrders(ctx, customerId, orderId)
    const profiles = await ctx.db
      .query("invoiceProfiles")
      .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
      .collect()
    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
      .order("desc")
      .collect()
    const items = []
    for (const order of orders) {
      const invoice = invoices.find((i) => i.orderId === order._id)
      const amountMinor = await billable(ctx, order)
      if (invoice || amountMinor > 0n)
        items.push({
          orderId: order._id,
          number: order.number,
          invoice,
          amountMinor,
          currency: order.currency,
        })
    }
    return { profiles, items }
  },
})

export const requestInvoice = mutation({
  args: { orderId: v.id("orders"), profileId: v.id("invoiceProfiles") },
  handler: async (ctx, { orderId, profileId }) => {
    const order = await ownOrder(ctx, orderId)
    const profile = await ctx.db.get("invoiceProfiles", profileId)
    check(order.customerId && profile?.customerId === order.customerId, "Profile unavailable")
    const amountMinor = await billable(ctx, order)
    check(amountMinor > 0n, "Order not billable")
    const existing = await ctx.db
      .query("invoices")
      .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
      .order("desc")
      .first()
    check(!existing || existing.status === "rejected", "Invoice already requested")
    return ctx.db.insert("invoices", {
      customerId: order.customerId,
      orderId,
      profile: profile.profile,
      amountMinor,
      currency: order.currency,
      status: "pending",
    })
  },
})

async function verifyAmount(ctx: QueryCtx, invoice: Doc<"invoices">) {
  const order = await ctx.db.get("orders", invoice.orderId)
  check(order && (await billable(ctx, order)) === invoice.amountMinor, "Order amount changed")
}

export const decideInvoice = mutation({
  args: { invoiceId: v.id("invoices"), approve: v.boolean(), reason: v.optional(v.string()) },
  handler: async (ctx, { invoiceId, approve, reason }) => {
    await staff(ctx)
    const invoice = await ctx.db.get("invoices", invoiceId)
    check(
      invoice && (invoice.status === "pending" || (!approve && invoice.status === "approved")),
      "Invalid invoice state",
    )
    if (approve) await verifyAmount(ctx, invoice)
    else check(reason?.trim(), "Enter a reason")
    await ctx.db.patch("invoices", invoiceId, {
      status: approve ? "approved" : "rejected",
      reason: approve ? undefined : reason?.trim(),
    })
  },
})

export const issueInvoice = mutation({
  args: { invoiceId: v.id("invoices"), number: v.string(), file: attachment },
  handler: async (ctx, { invoiceId, number, file }) => {
    await staff(ctx)
    const invoice = await ctx.db.get("invoices", invoiceId)
    check(invoice?.status === "approved" && number.trim(), "Invalid invoice")
    await verifyAmount(ctx, invoice)
    checkAttachment(file, "invoice")
    await ctx.db.insert("invoiceFiles", { invoiceId, file })
    await ctx.db.patch("invoices", invoiceId, { status: "issued", number: number.trim() })
  },
})

export const invoiceFile = query({
  args: { invoiceId: v.id("invoices"), merchant: v.optional(v.boolean()) },
  handler: async (ctx, { invoiceId, merchant }) => {
    const invoice = await ctx.db.get("invoices", invoiceId)
    if (merchant) await staff(ctx)
    else check(invoice?.customerId === (await customer(ctx))._id, "Invoice unavailable")
    check(invoice?.status === "issued", "Invoice unavailable")
    const row = await ctx.db
      .query("invoiceFiles")
      .withIndex("by_invoiceId", (q) => q.eq("invoiceId", invoiceId))
      .unique()
    check(row, "Invoice unavailable")
    return row.file
  },
})

export const manage = query({
  args: { section: v.union(v.literal("reviews"), v.literal("invoices")) },
  handler: async (ctx, { section }) => {
    await staff(ctx)
    const reviews =
      section === "reviews" ? await ctx.db.query("reviews").order("desc").collect() : []
    const invoices = []
    if (section === "invoices")
      for (const row of await ctx.db.query("invoices").order("desc").collect()) {
        const order = await ctx.db.get("orders", row.orderId)
        invoices.push({ ...row, orderNumber: order?.number })
      }
    return { invoices, reviews }
  },
})

const ticketId = v.id("supportTickets")
export const sendMessage = mutation({
  args: { ticketId, guestToken, body: v.string(), photo: v.optional(attachment) },
  handler: async (ctx, { ticketId, guestToken, body, photo }) => {
    const ticket = await ownTicket(ctx, ticketId, guestToken)
    check(ticket.status === "open" && (body.trim() || photo), "Cannot send message")
    if (photo) checkAttachment(photo, "image")
    const messageVersion = (ticket.messageVersion ?? 1) + 1
    await ctx.db.insert("ticketReplies", {
      ticketId,
      body,
      photo,
      requestKey: "customer:" + ticketId + ":" + messageVersion,
      visibleToCustomer: true,
    })
    await ctx.db.patch("supportTickets", ticketId, { messageVersion, staffUnread: messageVersion })
  },
})
export const markRead = mutation({
  args: { ticketId, guestToken, merchant: v.optional(v.boolean()), version: v.float64() },
  handler: async (ctx, { ticketId, guestToken, merchant, version }) => {
    if (merchant) {
      await staff(ctx)
      if ((await ctx.db.get("supportTickets", ticketId))?.staffUnread === version)
        await ctx.db.patch("supportTickets", ticketId, { staffUnread: undefined })
    } else {
      if ((await ownTicket(ctx, ticketId, guestToken)).customerUnread === version)
        await ctx.db.patch("supportTickets", ticketId, { customerUnread: undefined })
    }
  },
})

async function memberTickets(ctx: QueryCtx) {
  const customerId = (await customer(ctx))._id
  return ctx.db
    .query("supportTickets")
    .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
    .order("desc")
    .collect()
}
export const unread = query({
  args: {},
  handler: async (ctx) => (await memberTickets(ctx)).filter((t) => t.customerUnread).length,
})
export const conversations = query({
  args: { orderId, guestToken },
  handler: async (ctx, { orderId, guestToken }) => {
    if (orderId) await ownOrder(ctx, orderId, guestToken)
    const list = orderId
      ? await ctx.db
          .query("supportTickets")
          .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
          .order("desc")
          .collect()
      : await memberTickets(ctx)
    const tickets = []
    for (const ticket of list) {
      const { _id, status, subject, productId, orderId, customerUnread, returnId, claimId } = ticket
      const context = orderId
        ? (await ctx.db.get("orders", orderId))?.number
        : productId
          ? (await ctx.db.get("products", productId))?.title
          : undefined
      tickets.push({
        _id,
        status,
        subject,
        productId,
        orderId,
        customerUnread,
        context,
        afterSale: !!(returnId || claimId),
      })
    }
    const returns = orderId
      ? await ctx.db
          .query("returns")
          .withIndex("by_orderId_requestKey", (q) => q.eq("orderId", orderId))
          .collect()
      : []
    const claims = orderId
      ? await ctx.db
          .query("refundClaims")
          .withIndex("by_orderId_requestKey", (q) => q.eq("orderId", orderId))
          .collect()
      : []
    return {
      tickets,
      returns: returns.map(({ _id, _creationTime }) => ({ _id, _creationTime })),
      claims: claims.map(({ _id, _creationTime }) => ({ _id, _creationTime })),
    }
  },
})
