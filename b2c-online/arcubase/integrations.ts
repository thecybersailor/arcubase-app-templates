import { callbacks, sendWebhook } from "./lib/integrationDelivery.js"
import { v, type GenericId, type Infer } from "arcubase/values"
import { components, internal } from "./_generated/api.js"
import {
  action,
  internalAction,
  internalMutation,
  mutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server.js"
import { check, digest, staff } from "./lib/access.js"
import { applyEvents, event } from "./tracking.js"

const keys = components.keys.api
const sender = components.outgoing.api
const ownerId = "store"
const scopes = ["orders:read"]
const topic = v.union(
  v.literal("order.created"),
  v.literal("shipment.created"),
  v.literal("refund.succeeded"),
)

export async function integrationsSnapshot(ctx: QueryCtx) {
  await staff(ctx)
  const credentials = await ctx.runQuery(keys.listKeys, { ownerId })
  const endpoints = await ctx.runQuery(sender.listEndpoints, {})
  // Keep failed events reachable even when earlier deliveries were successful.
  const outbox = await ctx.runQuery(sender.listOutbox, { limit: Number.MAX_SAFE_INTEGER })
  outbox.reverse()
  return {
    keys: credentials.map(({ keyId, name, status, lastUsedAt }) => ({
      keyId,
      name,
      status,
      lastUsedAt,
    })),
    endpoints: endpoints.map(({ _id, url, eventTypes, status }) => ({
      _id,
      url,
      eventTypes,
      status,
    })),
    deliveries: outbox
      .slice(0, 50)
      .concat(outbox.slice(50).filter((row) => row.status === "dead"))
      .map(({ _id, endpointId, eventId, status, attempts, nextAttemptAt, lastErrorClass }) => ({
        _id,
        endpointId,
        eventId,
        status,
        attempts,
        nextAttemptAt,
        lastErrorClass,
      })),
  }
}

export async function enqueueEvent(
  ctx: MutationCtx,
  eventType: Infer<typeof topic>,
  id: string,
): Promise<void> {
  const endpoints = await ctx.runQuery(sender.listSubscribedEndpoints, { eventType })
  const eventId = eventType + ":" + id
  for (const { _id: endpointId } of endpoints) {
    const row = await ctx.runMutation(sender.enqueue, {
      endpointId,
      eventId,
      eventType,
      payload: { eventId, eventType, id },
    })
    if (row.created) await ctx.scheduler.runAfter(0, internal.integrations.deliver, {})
  }
}

export const createKey = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    await staff(ctx)
    check(name.trim(), "Enter a key name")
    return (await ctx.runMutation(keys.createKey, { ownerId, name: name.trim(), scopes })).secret
  },
})

export const rotateKey = mutation({
  args: { keyId: v.string() },
  handler: async (ctx, { keyId }) => {
    await staff(ctx)
    const result = await ctx.runMutation(keys.rotateKey, { keyId, gracePeriodMs: 0 })
    check(!result.replayed, "Secret already issued")
    return result.secret
  },
})

export const revokeKey = mutation({
  args: { keyId: v.string() },
  handler: async (ctx, { keyId }) => {
    await staff(ctx)
    await ctx.runMutation(keys.revokeKey, { keyId })
  },
})

export const orders = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const auth = await ctx.runMutation(keys.verifyAndRecordUsage, { key, requiredScopes: scopes })
    if (!auth.valid || auth.key.ownerId !== ownerId) return null
    const rows = await ctx.db.query("orders").withIndex("by_placedAt").order("desc").take(50)
    return rows.map(({ number, currency, totalMinor, status, placedAt }) => ({
      number,
      currency,
      totalMinor: totalMinor.toString(),
      status,
      placedAt,
    }))
  },
})

export const subscribe = action({
  args: { url: v.string(), topic },
  handler: async (ctx, args): Promise<string> => {
    return ctx.runMutation(internal.integrations.register, {
      ...args,
      approved: callbacks(ctx.env.WEBHOOK_CALLBACK_URLS),
    })
  },
})

export const register = internalMutation({
  args: { url: v.string(), topic, approved: v.array(v.string()) },
  handler: async (ctx, { url, topic, approved }) => {
    await staff(ctx)
    check(approved.includes(url), "Callback URL is not approved")
    const result = await ctx.runMutation(sender.createEndpoint, {
      url,
      eventTypes: [topic],
      status: "disabled",
    })
    return result.signingSecret
  },
})

export const setEnabled = action({
  args: { endpointId: v.string(), enabled: v.boolean() },
  handler: async (ctx, args): Promise<void> => {
    await ctx.runMutation(internal.integrations.changeStatus, {
      ...args,
      approved: callbacks(ctx.env.WEBHOOK_CALLBACK_URLS),
    })
  },
})

export const changeStatus = internalMutation({
  args: { endpointId: v.string(), enabled: v.boolean(), approved: v.array(v.string()) },
  handler: async (ctx, args) => {
    await staff(ctx)
    const endpointId = args.endpointId as GenericId<"outgoing.webhookEndpoints">
    if (args.enabled) {
      const row = await ctx.runQuery(sender.getEndpoint, { endpointId })
      check(row && args.approved.includes(row.url), "Callback URL is not approved")
    }
    await ctx.runMutation(sender.setEndpointStatus, {
      endpointId,
      status: args.enabled ? "active" : "disabled",
    })
  },
})

export const rotateEndpoint = mutation({
  args: { endpointId: v.string() },
  handler: async (ctx, args) => {
    await staff(ctx)
    const endpointId = args.endpointId as GenericId<"outgoing.webhookEndpoints">
    return (await ctx.runMutation(sender.rotateSecret, { endpointId, gracePeriodMs: 0 }))
      .signingSecret
  },
})

export const retry = mutation({
  args: { outboxId: v.string(), requestId: v.string() },
  handler: async (ctx, { outboxId, requestId }) => {
    const manager = await staff(ctx)
    const result = await ctx.runMutation(sender.redeliverDead, {
      outboxIds: [outboxId as GenericId<"outgoing.webhookOutbox">],
      actor: manager.identity,
      requestId,
    })
    if (!result.replayed) await ctx.scheduler.runAfter(0, internal.integrations.deliver, {})
  },
})

export const claim = internalMutation({
  args: {},
  handler: async (ctx) => {
    const [job] = await ctx.runMutation(sender.claimDue, { limit: 1, leaseDurationMs: 60000 })
    // The recovery wakeup commits with the lease even if the HTTP worker crashes.
    if (job) await ctx.scheduler.runAfter(61000, internal.integrations.deliver, {})
    return job ?? null
  },
})

export const finish = internalMutation({
  args: {
    outboxId: v.string(),
    attempt: v.float64(),
    leaseToken: v.string(),
    statusCode: v.optional(v.float64()),
    errorClass: v.optional(v.union(v.literal("network"), v.literal("invalid_target"))),
    retryable: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const result = await ctx.runMutation(sender.recordDeliveryResult, {
      ...args,
      outboxId: args.outboxId as GenericId<"outgoing.webhookOutbox">,
    })
    if (result.status === "pending" && result.nextAttemptAt !== undefined)
      await ctx.scheduler.runAfter(
        Math.max(0, result.nextAttemptAt - Date.now()),
        internal.integrations.deliver,
        {},
      )
  },
})

export const deliver = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const job = await ctx.runMutation(internal.integrations.claim, {})
    if (!job) return
    const result = await sendWebhook(job, ctx.env.WEBHOOK_CALLBACK_URLS)
    await ctx.runMutation(internal.integrations.finish, {
      outboxId: job.outboxId,
      attempt: job.attempts,
      leaseToken: job.leaseToken,
      ...result,
    })
  },
})

export const receive = internalMutation({
  args: {
    timestamp: v.string(),
    body: v.string(),
    payload: v.object({
      eventId: v.string(),
      trackingProvider: v.string(),
      carrier: v.string(),
      trackingNumber: v.string(),
      event,
    }),
  },
  handler: async (ctx, { payload, timestamp, body }) => {
    const { eventId, trackingProvider, carrier, trackingNumber, event } = payload
    if (
      !eventId.trim() ||
      !event.eventKey.trim() ||
      !event.description.trim() ||
      !trackingNumber.trim()
    )
      return 400
    const shipment = await ctx.db
      .query("fulfillments")
      .withIndex("by_trackingProvider_carrier_trackingNumber", (q) =>
        q
          .eq("trackingProvider", trackingProvider)
          .eq("carrier", carrier)
          .eq("trackingNumber", trackingNumber),
      )
      .unique()
    if (!shipment) return 404
    const task = await ctx.db.get("fulfillmentOrders", shipment.fulfillmentOrderId)
    if (!task || (task.mode && task.mode !== "shipping")) return 404
    if (
      !Number.isFinite(event.occurredAt) ||
      event.occurredAt < shipment.shippedAt ||
      event.occurredAt > Date.now()
    )
      return 400
    const requestDigest = digest(payload)
    const receipt = await ctx.runMutation(components.idempotency.api.begin, {
      scope: "tracking",
      operation: "webhook",
      key: eventId,
    })
    if (receipt.status === "replayed") return receipt.result === requestDigest ? 204 : 409
    check(receipt.status === "started", "Tracking receipt unavailable")
    await ctx.runMutation(components.incoming.api.record, { timestamp, eventId, body })
    await applyEvents(ctx, shipment, [event])
    await ctx.runMutation(components.idempotency.api.complete, {
      recordId: receipt.recordId,
      attemptCount: receipt.attemptCount,
      result: requestDigest,
      ttlMs: null,
    })
    return 204
  },
})
