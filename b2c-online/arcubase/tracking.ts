import { v, type GenericId, type Infer } from "arcubase/values"
import {
  mutation,
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server.js"
import { components, internal } from "./_generated/api.js"
import type { Doc } from "./_generated/dataModel.js"
import { check, staff } from "./lib/access.js"
import { uniqueTrackingEvents } from "./lib/commerce/index.js"
import { requestTracking, trackingProvider } from "./extensions/tracking.js"

const shipment = {
  trackingProvider: v.string(),
  carrier: v.string(),
  trackingNumber: v.string(),
}
export const event = v.object({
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
    return applyEvents({ db }, row, events)
  },
})

export const recordManual = mutation({
  args: { ...job, event },
  handler: async (ctx, { fulfillmentId, event }) => {
    await staff(ctx, true)
    const row = await ctx.db.get("fulfillments", fulfillmentId)
    check(row?.trackingProvider === "manual", "Expected a manual waybill")
    const task = await ctx.db.get("fulfillmentOrders", row.fulfillmentOrderId)
    check(task && (!task.mode || task.mode === "shipping"), "No waybill for this fulfillment")
    check(
      event.description.trim() &&
        event.occurredAt >= row.shippedAt &&
        event.occurredAt <= Date.now(),
      "Invalid tracking event",
    )
    return applyEvents(ctx, row, [event])
  },
})
export async function applyEvents(
  { db }: Pick<MutationCtx, "db">,
  row: Doc<"fulfillments">,
  events: Infer<typeof event>[],
) {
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
}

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

const workers = components.workers.api
const pool = "tracking"

function automatic(row: Doc<"fulfillments">) {
  return row.trackingProvider !== "manual" && row.trackingState !== "stopped"
}

async function visibleShipments(ctx: QueryCtx) {
  const { role } = await staff(ctx, true)
  const rows = await ctx.db.query("fulfillments").collect()
  if (role === "manager") return rows
  const tasks = await ctx.db.query("fulfillmentOrders").collect()
  const visible = new Set(
    tasks.filter((t) => t.status === "open" || t.status === "closed").map((t) => t._id),
  )
  return rows.filter((row) => visible.has(row.fulfillmentOrderId))
}

async function queueData(ctx: QueryCtx, rows: Doc<"fulfillments">[]) {
  const eligible = rows.filter(automatic)
  const jobs = new Map<
    string,
    { status: "pending" | "leased" | "archived"; attempt: number; dueAt: number }
  >()
  if (eligible.length) {
    for (const status of ["pending", "leased", "archived"] as const) {
      for (const item of await ctx.runQuery(workers.listJobs, { pool, status })) {
        if (item.partitionKey)
          jobs.set(item.partitionKey, { status, attempt: item.attempt, dueAt: item.dueAt })
      }
    }
  }
  const ready = eligible.filter((row) => !jobs.has(row._id))
  const queued = eligible.flatMap((row) => {
    const state = jobs.get(row._id)
    return state ? [{ fulfillmentId: row._id, trackingNumber: row.trackingNumber, ...state }] : []
  })
  return { ready, queued }
}

export async function trackingSnapshot(ctx: QueryCtx, visible?: Doc<"fulfillments">[]) {
  const { ready, queued } = await queueData(ctx, visible ?? (await visibleShipments(ctx)))
  return { manual: trackingProvider === "manual", available: ready.length, queued }
}

export const enqueueBatch = mutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    const { ready } = await queueData(ctx, await visibleShipments(ctx))
    if (!ready.length) return 0
    await ctx.runMutation(workers.definePool, { name: pool })
    const results = await ctx.runMutation(workers.enqueueBatch, {
      jobs: ready.map(({ _id }) => ({
        pool,
        handler: "tracking",
        payload: _id,
        partitionKey: _id,
        dedupKey: _id,
      })),
    })
    await ctx.scheduler.runAfter(0, internal.tracking.work, {})
    return results.filter((item) => !item.deduplicated).length
  },
})

export const retry = mutation({
  args: job,
  handler: async (ctx, { fulfillmentId }): Promise<void> => {
    const row = (await visibleShipments(ctx)).find((row) => row._id === fulfillmentId)
    check(row && automatic(row), "Tracking retry unavailable")
    const [archived] = await ctx.runQuery(workers.listJobs, {
      pool,
      partitionKey: fulfillmentId,
      status: "archived",
    })
    check(archived, "Tracking retry unavailable")
    await ctx.runMutation(workers.requeueArchived, { jobIds: [archived._id] })
    await ctx.scheduler.runAfter(0, internal.tracking.work, {})
  },
})

export const claim = internalMutation({
  args: {},
  handler: async (ctx) => {
    const {
      jobs: [item],
    } = await ctx.runMutation(workers.claimNext, { pool, workerId: "tracking" })
    if (!item) return null
    check(
      item.leaseToken && item.leaseExpiresAt && typeof item.payload === "string",
      "Invalid tracking job",
    )
    // A second wakeup recovers the lease if the provider call never returns.
    await ctx.scheduler.runAfter(
      Math.max(0, item.leaseExpiresAt - Date.now()),
      internal.tracking.work,
      {},
    )
    const id = await ctx.db.normalizeId("fulfillments", item.payload)
    const row = id && (await ctx.db.get("fulfillments", id))
    return { jobId: item._id, leaseToken: item.leaseToken, row: row && automatic(row) ? row : null }
  },
})

export const finish = internalMutation({
  args: { jobId: v.string(), leaseToken: v.string(), events: v.optional(v.array(event)) },
  handler: async (ctx, { jobId, leaseToken, events }): Promise<void> => {
    const lease = { jobId: jobId as GenericId<"workers.workpoolJobs">, leaseToken }
    if (events) {
      const { job } = await ctx.runMutation(workers.completeJob, lease)
      check(job.poolName === pool && typeof job.payload === "string", "Invalid tracking job")
      const id = await ctx.db.normalizeId("fulfillments", job.payload)
      const row = id && (await ctx.db.get("fulfillments", id))
      if (row && automatic(row)) {
        await applyEvents(ctx, row, events)
        if (row.trackingState !== "active" && !events.some((e) => e.status === "delivered"))
          await ctx.db.patch("fulfillments", row._id, { trackingState: "active" })
      }
    } else {
      const { nextDueAt } = await ctx.runMutation(workers.failJob, {
        ...lease,
        error: "Tracking query failed",
      })
      if (nextDueAt !== undefined)
        await ctx.scheduler.runAfter(
          Math.max(0, nextDueAt - Date.now()),
          internal.tracking.work,
          {},
        )
    }
    await ctx.scheduler.runAfter(0, internal.tracking.work, {})
  },
})

export const work = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const claimed = await ctx.runMutation(internal.tracking.claim, {})
    if (!claimed) return
    const { row, ...lease } = claimed
    try {
      const events = row ? await requestTracking(row) : []
      await ctx.runMutation(internal.tracking.finish, { ...lease, events })
    } catch {
      await ctx.runMutation(internal.tracking.finish, lease)
    }
  },
})
