import { v } from "arcubase/values"
import { internalAction, internalMutation, internalQuery } from "./_generated/server.js"
import { internal } from "./_generated/api.js"
import { check } from "./lib/access.js"
import { uniqueTrackingEvents } from "./lib/commerce/index.js"
import { requestTracking } from "./extensions/tracking.js"

const shipment = {
  trackingProvider: v.string(),
  carrier: v.string(),
  trackingNumber: v.string(),
}
const event = v.object({
  eventKey: v.string(),
  occurredAt: v.float64(),
  description: v.string(),
  place: v.optional(v.string()),
  status: v.union(
    v.literal("inTransit"),
    v.literal("outForDelivery"),
    v.literal("delivered"),
    v.literal("exception"),
    v.literal("returned"),
  ),
})
const job = { fulfillmentId: v.id("fulfillments") }

export const load = internalQuery({
  args: job,
  handler: async ({ db }, { fulfillmentId }) => {
    const row = await db.get("fulfillments", fulfillmentId)
    check(row, "Unknown fulfillment")
    return row
  },
})

export const record = internalMutation({
  args: { ...shipment, events: v.array(event) },
  handler: async ({ db }, { trackingProvider, carrier, trackingNumber, events }) => {
    const row = await db
      .query("fulfillments")
      .withIndex("by_trackingProvider_carrier_trackingNumber", (q) =>
        q
          .eq("trackingProvider", trackingProvider)
          .eq("carrier", carrier)
          .eq("trackingNumber", trackingNumber),
      )
      .unique()
    check(row, "Unrecognized shipment")
    const fulfillmentId = row._id
    let { latestEventAt, deliveredAt } = row
    for (const entry of uniqueTrackingEvents(events)) {
      check(Number.isFinite(entry.occurredAt), "Invalid tracking timestamp")
      const existing = await db
        .query("trackingEvents")
        .withIndex("by_fulfillmentId_eventKey", (q) =>
          q.eq("fulfillmentId", fulfillmentId).eq("eventKey", entry.eventKey),
        )
        .unique()
      if (existing) continue
      await db.insert("trackingEvents", { ...entry, fulfillmentId })
      if (latestEventAt === undefined || entry.occurredAt > latestEventAt)
        latestEventAt = entry.occurredAt
      if (entry.status === "delivered" && deliveredAt === undefined) deliveredAt = entry.occurredAt
    }
    if (latestEventAt !== row.latestEventAt || deliveredAt !== row.deliveredAt) {
      await db.patch("fulfillments", fulfillmentId, {
        latestEventAt,
        ...(deliveredAt === undefined
          ? {}
          : { deliveredAt, trackingState: "stopped", nextCheckAt: undefined }),
      })
    }
  },
})

export const scheduleNext = internalMutation({
  args: { ...job, failed: v.boolean(), expectedCheckAt: v.float64() },
  handler: async (ctx, { fulfillmentId, failed, expectedCheckAt }): Promise<void> => {
    const current = await ctx.db.get("fulfillments", fulfillmentId)
    if (!current || current.trackingState === "stopped" || expectedCheckAt !== current.nextCheckAt)
      return
    const delay = 30 * 60 * 1000
    const trackingState = failed && current.trackingState !== "active" ? "error" : "active"
    await ctx.db.patch("fulfillments", fulfillmentId, {
      trackingState,
      nextCheckAt: Date.now() + delay,
    })
    await ctx.scheduler.runAfter(delay, internal.tracking.sync, {
      fulfillmentId,
    })
  },
})

export const sync = internalAction({
  args: job,
  handler: async (ctx, { fulfillmentId }): Promise<void> => {
    const row = await ctx.runQuery(internal.tracking.load, { fulfillmentId })
    const { trackingProvider, trackingState, trackingNumber, carrier, nextCheckAt } = row
    if (trackingState === "stopped" || nextCheckAt === undefined || nextCheckAt > Date.now()) return
    let failed = true
    try {
      const events = await requestTracking(row)
      await ctx.runMutation(internal.tracking.record, {
        trackingProvider,
        carrier,
        trackingNumber,
        events,
      })
      failed = false
    } finally {
      await ctx.runMutation(internal.tracking.scheduleNext, {
        fulfillmentId,
        failed,
        expectedCheckAt: nextCheckAt,
      })
    }
  },
})
