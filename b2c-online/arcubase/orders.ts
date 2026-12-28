import { v } from "arcubase/values"
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server.js"
import type { Doc } from "./_generated/dataModel.js"
import { check, digest, ownOrder, ownCart, staff } from "./lib/access.js"
import { claimedUnits, claimsFor, confirmShipment } from "./lib/aftercare.js"
import { attachment, checkAttachment } from "./lib/attachments.js"
import { checkShippedUnits } from "./lib/fulfillment.js"
import { refundForQuantity } from "./lib/commerce/index.js"
import { executeService } from "./lib/funds.js"
import { createCartHandler, quoteHandler, setLineHandler } from "./storefront.js"

const owner = { orderId: v.id("orders"), guestToken: v.optional(v.string()) }
const shipment = { orderId: owner.orderId, fulfillmentId: v.id("fulfillments") }

export const configureReceipt = mutation({
  args: { days: v.int64() },
  async handler(ctx, { days }) {
    await staff(ctx)
    check(days >= 0n && days <= 365n, "Expected 0 to 365 days")
    const config = await ctx.db.query("receiptPolicies").unique()
    if (config) await ctx.db.patch("receiptPolicies", config._id, { days })
    else await ctx.db.insert("receiptPolicies", { days })
  },
})

export const confirmReceipt = mutation({
  args: { ...owner, ...shipment },
  async handler(ctx, { orderId, guestToken, fulfillmentId }) {
    await confirmShipment(ctx, await ownOrder(ctx, orderId, guestToken), fulfillmentId, false)
  },
})

export const autoConfirm = internalMutation({
  args: shipment,
  async handler(ctx, { orderId, fulfillmentId }) {
    const order = await ctx.db.get("orders", orderId)
    if (order && order.status !== "cancelled")
      await confirmShipment(ctx, order, fulfillmentId, true)
  },
})

export const buyAgain = mutation({
  args: { orderId: owner.orderId, cartId: v.optional(v.id("carts")) },
  async handler(ctx, args) {
    const order = await ownOrder(ctx, args.orderId)
    const cartId = args.cartId ?? (await createCartHandler(ctx, {}))
    const cart = await ownCart(ctx, cartId)
    check(cart.status === "open" && cart.customerId === order.customerId, "Cart unavailable")
    const lines = await ctx.db
      .query("orderLines")
      .withIndex("by_orderId_position", (q) => q.eq("orderId", order._id))
      .collect()
    check(lines.length, "No items to buy again")
    for (const { variantId, quantity, selection } of lines) {
      const existing = await ctx.db
        .query("cartLines")
        .withIndex("by_cartId_variantId", (q) => q.eq("cartId", cartId).eq("variantId", variantId))
        .unique()
      check(
        !existing || digest(existing.selection ?? {}) === digest(selection ?? {}),
        "Different delivery choices for this item",
      )
      await setLineHandler(ctx, {
        cartId,
        variantId,
        quantity: quantity + (existing?.quantity ?? 0n),
        selection,
      })
    }
    // Re-price and allocate the entire merged cart in this transaction, without reserving stock.
    await quoteHandler(ctx, { cartId, address: order.shippingAddress })
    return cartId
  },
})

async function refundableItem(ctx: QueryCtx, orderLine: Doc<"orderLines">, quantity: bigint) {
  const { db } = ctx
  const item = await db
    .query("orderAmountItems")
    .withIndex("by_orderLineId", (q) => q.eq("orderLineId", orderLine._id))
    .unique()
  if (
    !item ||
    item.orderId !== orderLine.orderId ||
    item.netMinor <= item.reservedMinor + item.refundedMinor
  )
    return null
  const history = await db
    .query("refundLines")
    .withIndex("by_amountItemId", (q) => q.eq("amountItemId", item._id))
    .collect()
  let usedQuantity = 0n
  for (const row of history) {
    if ((await db.get("refunds", row.refundId))?.status !== "void")
      usedQuantity += row.quantity ?? 0n
  }
  if (quantity + usedQuantity > orderLine.quantity) return null
  return {
    amountItemId: item._id,
    amountMinor: refundForQuantity(
      { ...item, quantity: orderLine.quantity, usedQuantity },
      quantity,
    ),
  }
}

async function validateClaim(
  ctx: MutationCtx,
  order: Doc<"orders">,
  line: Doc<"refundClaims">["line"],
  others: Doc<"refundClaims">[],
) {
  const { db } = ctx
  const paid = (
    await db
      .query("payments")
      .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
      .collect()
  ).some((p) => p.status === "succeeded")
  check(paid && order.status !== "cancelled", "Expected a paid order")
  if (!line) {
    check(
      order.status === "open" && !others.some((c) => c.status === "requested"),
      "Cancellation unavailable",
    )
    const tasks = await db
      .query("fulfillmentOrders")
      .withIndex("by_orderId_locationId", (q) => q.eq("orderId", order._id))
      .collect()
    for (const task of tasks) {
      const sent = await db
        .query("fulfillments")
        .withIndex("by_fulfillmentOrderId_requestKey", (q) => q.eq("fulfillmentOrderId", task._id))
        .first()
      check(!sent, "Order already shipped")
    }
    const amounts = await db
      .query("orderAmountItems")
      .withIndex("by_orderId_key", (q) => q.eq("orderId", order._id))
      .collect()
    check(
      amounts.every((a) => !a.reservedMinor && !a.refundedMinor),
      "Order already refunded",
    )
    return
  }
  const orderLineId = await checkShippedUnits(ctx, order._id, line, await claimedUnits(ctx, others))
  const orderLine = await db.get("orderLines", orderLineId)
  check(orderLine?.orderId === order._id, "Invalid order line")
  const item = await refundableItem(ctx, orderLine, line.quantity)
  check(item?.amountMinor, "No refundable balance")
  return [{ amountItemId: item.amountItemId, quantity: line.quantity }]
}

export const requestRefund = mutation({
  args: {
    ...owner,
    requestKey: v.string(),
    reason: v.string(),
    evidence: v.optional(attachment),
    line: v.optional(
      v.object({ fulfillmentLineId: v.id("fulfillmentLines"), quantity: v.int64() }),
    ),
  },
  async handler(ctx, { guestToken, orderId, reason, requestKey, line, evidence }) {
    const order = await ownOrder(ctx, orderId, guestToken)
    check(reason.trim() && requestKey.trim(), "Missing reason or request key")
    if (evidence) checkAttachment(evidence, "image")
    const claims = await claimsFor(ctx, orderId)
    const previous = claims.find((c) => c.requestKey === requestKey)
    if (previous) {
      check(
        digest([previous.line, previous.reason, previous.evidence]) ===
          digest([line, reason, evidence]),
        "Refund request conflict",
      )
      return previous._id
    }
    await validateClaim(ctx, order, line, claims)
    return ctx.db.insert("refundClaims", {
      orderId,
      reason,
      requestKey,
      line,
      evidence,
      status: "requested",
    })
  },
})

export const withdraw = mutation({
  args: {
    ...owner,
    claimId: v.optional(v.id("refundClaims")),
    returnId: v.optional(v.id("returns")),
  },
  async handler(ctx, { orderId, guestToken, claimId, returnId }) {
    const order = await ownOrder(ctx, orderId, guestToken)
    check(Boolean(claimId) !== Boolean(returnId), "Specify one request")
    if (claimId) {
      const claim = await ctx.db.get("refundClaims", claimId)
      check(
        claim?.orderId === orderId && claim.status === "requested",
        "Refund request unavailable",
      )
      await ctx.db.patch("refundClaims", claimId, { status: "withdrawn" })
    } else if (returnId) {
      const row = await ctx.db.get("returns", returnId)
      check(row?.orderId === orderId && row.status === "requested", "Return request unavailable")
      await ctx.db.patch("returns", returnId, { status: "withdrawn" })
    }
    await ctx.db.patch("orders", orderId, { revision: order.revision + 1n })
  },
})

export const decideClaim = mutation({
  args: { claimId: v.id("refundClaims"), approve: v.boolean() },
  async handler(ctx, { claimId, approve }) {
    await staff(ctx)
    const claim = await ctx.db.get("refundClaims", claimId)
    const status = approve ? "approved" : "rejected"
    check(
      claim && (claim.status === "requested" || claim.status === status),
      "Refund request unavailable",
    )
    if (claim.status === status) return claim.refundId
    const { orderId, line, reason } = claim
    const order = await ctx.db.get("orders", orderId)
    check(order, "Missing order")
    if (!approve) {
      await ctx.db.patch("refundClaims", claimId, { status })
      return
    }
    const others = (await claimsFor(ctx, orderId)).filter((c) => c._id !== claimId)
    const lines = await validateClaim(ctx, order, line, others)
    const result = await executeService(ctx, lines ? "refund" : "cancel", {
      orderId,
      reason,
      lines,
      requestKey: "claim:" + claimId,
    })
    check(result.refundId, "Refund unavailable")
    await ctx.db.patch("refundClaims", claimId, { status, refundId: result.refundId })
    return result.refundId
  },
})

export const aftercare = query({
  args: {},
  async handler(ctx) {
    await staff(ctx)
    const { db } = ctx
    const claims = await db
      .query("refundClaims")
      .withIndex("by_status", (q) => q.eq("status", "requested"))
      .collect()
    const requests = []
    for (const claim of claims) {
      const order = await db.get("orders", claim.orderId)
      if (!order) continue
      const shipped = claim.line && (await db.get("fulfillmentLines", claim.line.fulfillmentLineId))
      const task =
        shipped && (await db.get("fulfillmentOrderLines", shipped.fulfillmentOrderLineId))
      const line = task && (await db.get("orderLines", task.orderLineId))
      const amountMinor = claim.line
        ? line && (await refundableItem(ctx, line, claim.line.quantity))?.amountMinor
        : order.status === "open"
          ? order.totalMinor
          : undefined
      requests.push({
        ...claim,
        number: order.number,
        title: line?.title,
        sku: line?.sku,
        currency: order.currency,
        amountMinor,
      })
    }
    return { days: (await db.query("receiptPolicies").unique())?.days ?? 0n, requests }
  },
})
