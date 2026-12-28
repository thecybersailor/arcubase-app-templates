import { enqueueEvent } from "../integrations.js"
import { claimedUnits, claimsFor, checkDispatch, confirmShipment } from "./aftercare.js"
import { attachment, checkAttachment } from "./attachments.js"
import { fulfillmentSteps } from "../extensions/registry.js"
import { v, type ObjectType } from "arcubase/values"
import type { MutationCtx } from "../_generated/server.js"
import type { Id, Doc } from "../_generated/dataModel.js"
import { components, internal } from "../_generated/api.js"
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
  evidence: v.optional(attachment),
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

export function stockClaims(line: Doc<"fulfillmentOrderLines">) {
  if (line.untracked) return []
  return line.parts ?? [{ inventoryLevelId: line.inventoryLevelId, quantity: 1n }]
}

async function inventory(
  ctx: MutationCtx,
  task: Doc<"fulfillmentOrders">,
  line: Doc<"fulfillmentOrderLines">,
) {
  const source = await ctx.db.get("orderLines", line.orderLineId)
  check(source?.orderId === task.orderId, "Unknown order line")
  const claims = stockClaims(line)
  check((source.bundle?.length ?? 0) === (line.parts?.length ?? 0), "Incomplete set")
  const stocks = []
  const pending = line.backordered ?? 0n
  const reserved = assertAmount(line.quantity - line.fulfilledQuantity - pending)
  let ready = line.quantity - line.fulfilledQuantity
  for (const [i, claim] of claims.entries()) {
    const level = await ctx.db.get("inventoryLevels", claim.inventoryLevelId)
    const part = source.bundle?.[i]
    check(
      level?.locationId === task.locationId &&
        level.variantId === (part?.variantId ?? source.variantId) &&
        claim.quantity === (part?.quantity ?? 1n),
      "Fulfillment inventory mismatch",
    )
    const extra = assertAmount(level.onHand - level.committed)
    check(
      level.committed >= reserved * claim.quantity && (level.backordered ?? 0n) >= pending,
      "Stock commitment exceeded",
    )
    if (pending > extra) ready = reserved + extra
    stocks.push({ level, units: claim.quantity })
  }
  return { stocks, ready, reserved }
}

export async function shipHandler(ctx: MutationCtx, args: ObjectType<typeof shipArgs>) {
  await staff(ctx, true)
  const { db } = ctx
  const { fulfillmentOrderId, requestKey, lines } = args
  const task = await db.get("fulfillmentOrders", fulfillmentOrderId)
  const local = task?.mode === "pickup" || task?.mode === "none"
  const carrier = local ? (task.mode === "pickup" ? "Pickup" : "No shipping") : args.carrier
  const key = digest([fulfillmentOrderId, requestKey])
  const trackingNumber = local ? key.slice(0, 16) : args.trackingNumber
  check(
    requestKey.trim() &&
      carrier.trim() &&
      trackingNumber.trim() &&
      carrier === carrier.trim() &&
      trackingNumber === trackingNumber.trim(),
    "Invalid shipment",
  )
  const requestDigest = digest([
    carrier,
    trackingNumber,
    lines.map((row) => [row.fulfillmentOrderLineId, row.quantity]).sort(),
  ])
  const receipt = await ctx.runMutation(components.idempotency.api.begin, {
    scope: "fulfillment",
    operation: "ship",
    key,
  })
  if (receipt.status === "replayed") {
    const result: unknown = receipt.result
    check(
      result &&
        typeof result === "object" &&
        "requestDigest" in result &&
        result.requestDigest === requestDigest &&
        "fulfillmentId" in result &&
        typeof result.fulfillmentId === "string",
      "Shipment request conflict",
    )
    const id = await db.normalizeId("fulfillments", result.fulfillmentId)
    check(id, "Shipment request conflict")
    return id
  }
  check(
    task && (await db.get("locations", task.locationId))?.active,
    "Invalid fulfillment location",
  )
  const order = await db.get("orders", task.orderId)
  check(order?.status === "open", "Order unavailable for shipping")
  await checkDispatch(ctx, order._id)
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
    const { ready } = await inventory(ctx, task, line)
    details.push({
      key: line._id,
      quantity: line.quantity,
      fulfilledQuantity: line.fulfilledQuantity,
      locationId: task.locationId,
      onHand: ready,
      committed: ready,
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
  const provider = local ? "manual" : trackingProvider
  const automatic = provider !== "manual"
  if (automatic) tracker(trackingProvider)
  const duplicate = await db
    .query("fulfillments")
    .withIndex("by_trackingProvider_carrier_trackingNumber", (q) =>
      q
        .eq("trackingProvider", provider)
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
    trackingProvider: provider,
    shippedAt,
    ...(automatic
      ? { trackingState: "pending" as const, nextCheckAt: shippedAt }
      : { trackingState: "stopped" as const }),
  })
  const byId = new Map(tasks.map((t) => [t._id, t]))
  for (const line of lines) {
    const taskLine = byId.get(line.fulfillmentOrderLineId)!
    const { stocks, ready, reserved } = await inventory(ctx, task, taskLine)
    check(ready >= line.quantity, "Stock commitment exceeded")
    const pending = line.quantity > reserved ? line.quantity - reserved : 0n
    await db.insert("fulfillmentLines", { fulfillmentId, ...line })
    await db.patch("fulfillmentOrderLines", taskLine._id, {
      fulfilledQuantity: taskLine.fulfilledQuantity + line.quantity,
      backordered: (taskLine.backordered ?? 0n) - pending,
    })
    for (const { level, units } of stocks)
      await db.patch("inventoryLevels", level._id, {
        onHand: assertAmount(level.onHand - line.quantity * units),
        committed: assertAmount(level.committed - (line.quantity - pending) * units),
        backordered: assertAmount((level.backordered ?? 0n) - pending),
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
  if (local) {
    await confirmShipment(
      ctx,
      { ...order, status: closed ? "closed" : "open" },
      fulfillmentId,
      true,
    )
  } else {
    const days = (await db.query("receiptPolicies").unique())?.days ?? 0n
    if (days > 0n)
      await ctx.scheduler.runAfter(Number(days) * 86_400_000, internal.orders.autoConfirm, {
        orderId: order._id,
        fulfillmentId,
      })
  }
  if (automatic) await ctx.scheduler.runAfter(0, internal.tracking.sync, { fulfillmentId })
  await enqueueEvent(ctx, "shipment.created", fulfillmentId)
  await ctx.runMutation(components.idempotency.api.complete, {
    recordId: receipt.recordId,
    attemptCount: receipt.attemptCount,
    result: { fulfillmentId, requestDigest },
    ttlMs: null,
  })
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

export async function checkShippedUnits(
  ctx: MutationCtx,
  orderId: Id<"orders">,
  line: { fulfillmentLineId: Id<"fulfillmentLines">; quantity: bigint },
  claimed: Map<Id<"fulfillmentLines">, bigint>,
) {
  const { db } = ctx
  const { shipped, line: taskLine } = await shippedLine(ctx, orderId, line.fulfillmentLineId)
  const previous = await db
    .query("returnLines")
    .withIndex("by_fulfillmentLineId", (q) => q.eq("fulfillmentLineId", line.fulfillmentLineId))
    .collect()
  let remaining = shipped.quantity - (claimed.get(line.fulfillmentLineId) ?? 0n)
  for (const prev of previous) {
    const prior = await db.get("returns", prev.returnId)
    check(prior?.orderId === orderId, "Invalid return history")
    if (prior.status !== "rejected" && prior.status !== "withdrawn") remaining -= prev.quantity
  }
  assertQuantity(line.quantity, remaining)
  return taskLine.orderLineId
}

export async function requestReturnHandler(
  ctx: MutationCtx,
  { orderId, guestToken, requestKey, lines, evidence }: ObjectType<typeof requestReturnArgs>,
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
    check(
      canonical(saved) === canonical(lines) && digest([existing.evidence]) === digest([evidence]),
      "Return request conflict",
    )
    return existing._id
  }
  if (evidence) checkAttachment(evidence, "image")
  const claimed = await claimedUnits(ctx, await claimsFor(ctx, orderId))
  for (const line of lines) {
    check(line.reason.trim(), "Missing return reason")
    await checkShippedUnits(ctx, orderId, line, claimed)
  }
  const returnId = await db.insert("returns", {
    orderId,
    requestKey,
    status: "requested",
    evidence,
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
      check(!source.line.untracked, "Cannot restock untracked items")
      const { stocks } = await inventory(ctx, source.task, source.line)
      for (const { level, units } of stocks)
        await db.patch("inventoryLevels", level._id, {
          onHand: assertAmount(level.onHand + restockedQuantity * units),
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
