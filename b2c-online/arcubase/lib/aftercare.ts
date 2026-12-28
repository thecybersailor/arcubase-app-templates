import { reviewableLines } from "./care.js"
import type { Doc, Id } from "../_generated/dataModel.js"
import type { QueryCtx, MutationCtx } from "../_generated/server.js"
import { check } from "./access.js"
import { rewardReceipt } from "./benefits.js"

export const claimsFor = ({ db }: QueryCtx, orderId: Id<"orders">) =>
  db
    .query("refundClaims")
    .withIndex("by_orderId_requestKey", (q) => q.eq("orderId", orderId))
    .collect()

export async function checkDispatch(ctx: QueryCtx, orderId: Id<"orders">) {
  const claims = await claimsFor(ctx, orderId)
  check(
    !claims.some((c) => !c.line && c.status === "requested"),
    "Review the cancellation request first",
  )
}

// A unit cannot simultaneously be returned and claimed without a return.
export async function claimedUnits(ctx: QueryCtx, claims: Doc<"refundClaims">[]) {
  const quantities = new Map<Id<"fulfillmentLines">, bigint>()
  for (const claim of claims) {
    if (!claim.line) continue
    if (claim.status === "approved") {
      if (claim.refundId && (await ctx.db.get("refunds", claim.refundId))?.status === "void")
        continue
    } else if (claim.status !== "requested") continue
    const { fulfillmentLineId: id, quantity } = claim.line
    quantities.set(id, (quantities.get(id) ?? 0n) + quantity)
  }
  return quantities
}

export async function confirmShipment(
  ctx: MutationCtx,
  order: Doc<"orders">,
  fulfillmentId: Id<"fulfillments">,
  automatic: boolean,
) {
  const { db } = ctx
  const batch = await db.get("fulfillments", fulfillmentId)
  const task = batch && (await db.get("fulfillmentOrders", batch.fulfillmentOrderId))
  check(task?.orderId === order._id && order.status !== "cancelled", "Shipment unavailable")
  const receipts = await db
    .query("receipts")
    .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
    .collect()
  const confirmed = new Set(receipts.map((r) => r.fulfillmentId))
  if (confirmed.has(fulfillmentId)) return
  await db.insert("receipts", {
    orderId: order._id,
    fulfillmentId,
    automatic,
    confirmedAt: Date.now(),
  })
  if (order.status !== "closed") return
  confirmed.add(fulfillmentId)
  const tasks = await db
    .query("fulfillmentOrders")
    .withIndex("by_orderId_locationId", (q) => q.eq("orderId", order._id))
    .collect()
  for (const job of tasks) {
    const batches = await db
      .query("fulfillments")
      .withIndex("by_fulfillmentOrderId_requestKey", (q) => q.eq("fulfillmentOrderId", job._id))
      .collect()
    if (batches.some((b) => !confirmed.has(b._id))) return
  }
  await rewardReceipt(ctx, order)
}

export async function orderCard(
  ctx: QueryCtx,
  order: Doc<"orders">,
  reviewed: Set<Id<"orderLines">>,
) {
  const { db } = ctx
  const { _id, number, placedAt, status, totalMinor, currency } = order
  const lines = await db
    .query("orderLines")
    .withIndex("by_orderId_position", (q) => q.eq("orderId", _id))
    .collect()
  const payments = await db
    .query("payments")
    .withIndex("by_orderId", (q) => q.eq("orderId", _id))
    .collect()
  const paid = payments.some((p) => p.status === "succeeded")
  const pending = payments.some((p) => p.status === "pending")
  const queues: string[] = []
  let pickup = false
  if (status === "cancelled") queues.push("cancelled")
  else if (!paid) queues.push("payment")
  else {
    const tasks = await db
      .query("fulfillmentOrders")
      .withIndex("by_orderId_locationId", (q) => q.eq("orderId", _id))
      .collect()
    if (tasks.some((t) => t.status === "open")) queues.push("dispatch")
    pickup = tasks.some((t) => t.status === "open" && t.mode === "pickup")
    const receipts = await db
      .query("receipts")
      .withIndex("by_orderId", (q) => q.eq("orderId", _id))
      .collect()
    const confirmed = new Set(receipts.map((r) => r.fulfillmentId))
    for (const task of tasks) {
      const batches = await db
        .query("fulfillments")
        .withIndex("by_fulfillmentOrderId_requestKey", (q) => q.eq("fulfillmentOrderId", task._id))
        .collect()
      if (batches.some((b) => !confirmed.has(b._id))) {
        queues.push("receipt")
        break
      }
    }
    if (confirmed.size && [...(await reviewableLines(ctx, _id))].some((id) => !reviewed.has(id)))
      queues.push("review")
    if (!queues.length && status === "closed") queues.push("completed")
  }
  return {
    _id,
    number,
    placedAt,
    status,
    totalMinor,
    currency,
    queues,
    pickup,
    pending,
    payable: !paid && !pending && status === "open" && order.expiresAt > Date.now(),
    lines: lines.map(({ _id, title, sku, quantity, selectedOptions, variantId }) => ({
      _id,
      title,
      sku,
      quantity,
      selectedOptions,
      variantId,
    })),
  }
}
