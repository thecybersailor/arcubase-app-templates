import { fulfillmentSteps } from "../extensions/registry.js"
import { v, type ObjectType } from "arcubase/values"
import type { MutationCtx } from "../_generated/server.js"
import type { Id, Doc } from "../_generated/dataModel.js"
import { internal } from "../_generated/api.js"
import { check, staff, ownOrder, digest } from "./access.js"
import { assertAmount, assertQuantity, runFulfillment } from "./commerce/index.js"
import { tracker, trackingProvider } from "../extensions/tracking.js"

export const shipArgs = {
  fulfillmentOrderId: v.id("fulfillmentOrders"),
  requestKey: v.string(),
  carrier: v.string(),
  trackingNumber: v.string(),
  lines: v.array(
    v.object({
      fulfillmentOrderLineId: v.id("fulfillmentOrderLines"),
      quantity: v.int64(),
    }),
  ),
}
export const requestReturnArgs = {
  orderId: v.id("orders"),
  guestToken: v.optional(v.string()),
  requestKey: v.string(),
  lines: v.array(
    v.object({
      fulfillmentLineId: v.id("fulfillmentLines"),
      quantity: v.int64(),
      reason: v.string(),
    }),
  ),
}
export const receiveReturnArgs = {
  returnId: v.id("returns"),
  items: v.array(v.object({ returnLineId: v.id("returnLines"), restockedQuantity: v.int64() })),
}

async function inventory(
  ctx: MutationCtx,
  task: Doc<"fulfillmentOrders">,
  line: Doc<"fulfillmentOrderLines">,
) {
  const source = await ctx.db.get("orderLines", line.orderLineId)
  const level = await ctx.db.get("inventoryLevels", line.inventoryLevelId)
  check(
    source?.orderId === task.orderId &&
      level?.locationId === task.locationId &&
      level.variantId === source.variantId,
    "Fulfillment inventory mismatch",
  )
  return level
}

export async function shipHandler(ctx: MutationCtx, args: ObjectType<typeof shipArgs>) {
  await staff(ctx, true)
  const { db } = ctx
  const { fulfillmentOrderId, requestKey, carrier, trackingNumber, lines } = args
  check(
    requestKey.trim() &&
      carrier.trim() &&
      trackingNumber.trim() &&
      carrier === carrier.trim() &&
      trackingNumber === trackingNumber.trim(),
    "Invalid shipment",
  )
  const existing = await db
    .query("fulfillments")
    .withIndex("by_fulfillmentOrderId_requestKey", (q) =>
      q.eq("fulfillmentOrderId", fulfillmentOrderId).eq("requestKey", requestKey),
    )
    .unique()
  if (existing) {
    const saved = await db
      .query("fulfillmentLines")
      .withIndex("by_fulfillmentId_fulfillmentOrderLineId", (q) =>
        q.eq("fulfillmentId", existing._id),
      )
      .collect()
    const canonical = (rows: typeof lines) =>
      digest(rows.map((row) => [row.fulfillmentOrderLineId, row.quantity]).sort())
    check(
      existing.carrier === carrier &&
        existing.trackingNumber === trackingNumber &&
        canonical(saved) === canonical(lines),
      "Shipment request conflict",
    )
    return existing._id
  }
  const task = await db.get("fulfillmentOrders", fulfillmentOrderId)
  check(
    task && (await db.get("locations", task.locationId))?.active,
    "Invalid fulfillment location",
  )
  const order = await db.get("orders", task.orderId)
  check(order?.status === "open", "Order unavailable for shipping")
  const payments = await db
    .query("payments")
    .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
    .collect()
  const successful = payments.filter((p) => p.status === "succeeded")
  const paid =
    successful.length === 1 &&
    successful[0].totalMinor === order.totalMinor &&
    !payments.some((p) => p.status === "pending")
  const tasks = await db
    .query("fulfillmentOrderLines")
    .withIndex("by_fulfillmentOrderId_orderLineId", (q) => q.eq("fulfillmentOrderId", task._id))
    .collect()
  const details = []
  for (const line of tasks) {
    const level = await inventory(ctx, task, line)
    details.push({
      key: line._id,
      quantity: line.quantity,
      fulfilledQuantity: line.fulfilledQuantity,
      locationId: level.locationId,
      onHand: level.onHand,
      committed: level.committed,
    })
  }
  const plan = await runFulfillment(
    {
      paid,
      status: task.status,
      locationId: task.locationId,
      lines: details,
      shipments: lines.map((line) => ({
        key: line.fulfillmentOrderLineId,
        quantity: line.quantity,
      })),
    },
    fulfillmentSteps,
  )
  const automatic = trackingProvider !== "manual"
  if (automatic) tracker(trackingProvider)
  const duplicate = await db
    .query("fulfillments")
    .withIndex("by_trackingProvider_carrier_trackingNumber", (q) =>
      q
        .eq("trackingProvider", trackingProvider)
        .eq("carrier", carrier)
        .eq("trackingNumber", trackingNumber),
    )
    .first()
  check(!duplicate, "Waybill already in use")
  const shippedAt = Date.now()
  const fulfillmentId = await db.insert("fulfillments", {
    fulfillmentOrderId,
    requestKey,
    carrier,
    trackingNumber,
    trackingProvider,
    shippedAt,
    ...(automatic
      ? { trackingState: "pending" as const, nextCheckAt: shippedAt }
      : { trackingState: "stopped" as const }),
  })
  const byId = new Map(tasks.map((t) => [t._id, t]))
  for (const line of lines) {
    const taskLine = byId.get(line.fulfillmentOrderLineId)!
    const level = await inventory(ctx, task, taskLine)
    check(level.committed >= line.quantity, "Stock commitment exceeded")
    await db.insert("fulfillmentLines", { fulfillmentId, ...line })
    await db.patch("fulfillmentOrderLines", taskLine._id, {
      fulfilledQuantity: taskLine.fulfilledQuantity + line.quantity,
    })
    await db.patch("inventoryLevels", level._id, {
      onHand: level.onHand - line.quantity,
      committed: level.committed - line.quantity,
    })
  }
  if (plan.closed) await db.patch("fulfillmentOrders", task._id, { status: "closed" })
  const closed =
    plan.closed &&
    (
      await db
        .query("fulfillmentOrders")
        .withIndex("by_orderId_locationId", (q) => q.eq("orderId", order._id))
        .collect()
    ).every((t) => t.status === "closed")
  await db.patch("orders", order._id, {
    revision: order.revision + 1n,
    status: closed ? "closed" : "open",
  })
  if (automatic) await ctx.scheduler.runAfter(0, internal.tracking.sync, { fulfillmentId })
  return fulfillmentId
}

async function shippedLine(ctx: MutationCtx, orderId: Id<"orders">, id: Id<"fulfillmentLines">) {
  const shipped = await ctx.db.get("fulfillmentLines", id)
  check(shipped, "Unknown shipment line")
  const line = await ctx.db.get("fulfillmentOrderLines", shipped.fulfillmentOrderLineId)
  const batch = await ctx.db.get("fulfillments", shipped.fulfillmentId)
  check(
    batch && line && line.fulfillmentOrderId === batch.fulfillmentOrderId,
    "Shipment line mismatch",
  )
  const task = await ctx.db.get("fulfillmentOrders", line.fulfillmentOrderId)
  check(task?.orderId === orderId, "Shipment does not belong to this order")
  return { shipped, line, task }
}

export async function requestReturnHandler(
  ctx: MutationCtx,
  { orderId, guestToken, requestKey, lines }: ObjectType<typeof requestReturnArgs>,
) {
  const order = await ownOrder(ctx, orderId, guestToken)
  const { db } = ctx
  check(
    requestKey.trim() &&
      lines.length &&
      new Set(lines.map((l) => l.fulfillmentLineId)).size === lines.length,
    "Invalid return request",
  )
  const existing = await db
    .query("returns")
    .withIndex("by_orderId_requestKey", (q) =>
      q.eq("orderId", orderId).eq("requestKey", requestKey),
    )
    .unique()
  if (existing) {
    const saved = await db
      .query("returnLines")
      .withIndex("by_returnId_fulfillmentLineId", (q) => q.eq("returnId", existing._id))
      .collect()
    const canonical = (rows: typeof lines) =>
      digest(rows.map((l) => [l.fulfillmentLineId, l.quantity, l.reason]).sort())
    check(canonical(saved) === canonical(lines), "Return request conflict")
    return existing._id
  }
  for (const line of lines) {
    check(line.reason.trim(), "Missing return reason")
    const { shipped } = await shippedLine(ctx, orderId, line.fulfillmentLineId)
    const previous = await db
      .query("returnLines")
      .withIndex("by_fulfillmentLineId", (q) => q.eq("fulfillmentLineId", line.fulfillmentLineId))
      .collect()
    let remaining = shipped.quantity
    for (const prev of previous) {
      const prior = await db.get("returns", prev.returnId)
      check(prior?.orderId === orderId, "Invalid return history")
      if (prior.status !== "rejected") remaining -= prev.quantity
    }
    assertQuantity(line.quantity, remaining)
  }
  const returnId = await db.insert("returns", {
    orderId,
    requestKey,
    status: "requested",
  })
  for (const line of lines) await db.insert("returnLines", { ...line, returnId })
  await db.patch("orders", orderId, { revision: order.revision + 1n })
  return returnId
}

export async function receiveReturnHandler(
  ctx: MutationCtx,
  { returnId, items }: ObjectType<typeof receiveReturnArgs>,
) {
  await staff(ctx)
  const { db } = ctx
  const request = await db.get("returns", returnId)
  check(
    request && (request.status === "approved" || request.status === "received"),
    "Return unavailable",
  )
  const lines = await db
    .query("returnLines")
    .withIndex("by_returnId_fulfillmentLineId", (q) => q.eq("returnId", returnId))
    .collect()
  const quantities = new Map(items.map((i) => [i.returnLineId, i.restockedQuantity]))
  check(
    lines.length && items.length === lines.length && quantities.size === lines.length,
    "Provide one restock quantity per return line",
  )
  for (const line of lines) {
    const quantity = quantities.get(line._id)
    check(
      quantity !== undefined && quantity >= 0n && quantity <= line.quantity,
      "Invalid restock quantity",
    )
  }
  if (request.status === "received") {
    check(
      lines.every((line) => line.restockedQuantity === quantities.get(line._id)),
      "Return already processed with different restocking",
    )
    return returnId
  }
  const order = await db.get("orders", request.orderId)
  check(order, "Unknown order")
  for (const line of lines) {
    const source = await shippedLine(ctx, request.orderId, line.fulfillmentLineId)
    assertQuantity(line.quantity, source.shipped.quantity)
    const restockedQuantity = quantities.get(line._id)!
    if (restockedQuantity) {
      const level = await inventory(ctx, source.task, source.line)
      await db.patch("inventoryLevels", level._id, {
        onHand: assertAmount(level.onHand + restockedQuantity),
      })
    }
    await db.patch("returnLines", line._id, {
      restockedQuantity,
    })
  }
  await db.patch("returns", returnId, {
    status: "received",
    receivedAt: Date.now(),
  })
  await db.patch("orders", order._id, { revision: order.revision + 1n })
  return returnId
}
