import assert from "node:assert/strict"
import test from "node:test"
import { createTestEnv } from "./harness.js"

const url = "https://hooks.example.com/callback"
async function fixture() {
  const env = createTestEnv({ WEBHOOK_CALLBACK_URLS: url })
  await env.call("admin", "admin.initialize", {
    identity: "manager",
    name: "Shop",
    currency: "USD",
  })
  await env.call("manager", "admin.setStaff", {
    identity: "picker",
    role: "fulfillment",
    active: true,
  })
  const manage = (method: string, args = {}) => env.call("manager", "integrations." + method, args)
  const snapshot = async () => (await env.call("manager", "admin.snapshot")).integrations
  return { ...env, manage, snapshot }
}

test("managers opt in explicitly and never receive stored secrets in snapshots", async () => {
  const { call, manage, snapshot } = await fixture()
  const args = { url, topic: "order.created" }
  await assert.rejects(call("picker", "integrations.subscribe", args), /Staff access denied/)
  await assert.rejects(manage("subscribe", { ...args, url: url + "/other" }), /approved/)
  const secret = await manage("subscribe", args)
  const data = await snapshot()
  assert.equal(data.endpoints[0].status, "disabled")
  assert.equal(JSON.stringify(data).includes(secret), false)
  const endpointId = data.endpoints[0]._id
  await manage("setEnabled", { endpointId, enabled: true })
  assert.equal((await snapshot()).endpoints[0].status, "active")
  assert.notEqual(await manage("rotateEndpoint", { endpointId }), secret)
  await manage("setEnabled", { endpointId, enabled: false })
  assert.equal((await snapshot()).endpoints[0].status, "disabled")
})

test("order API keys are scoped, rotated immediately and permanently revoked", async () => {
  const { call, callInternal, manage, snapshot, db } = await fixture()
  await db.insert("orders", {
    email: "private",
    totalMinor: 42n,
    currency: "USD",
    status: "open",
    placedAt: 1,
  })
  await assert.rejects(
    call("picker", "integrations.createKey", { name: "app" }),
    /Staff access denied/,
  )
  const key = await manage("createKey", { name: "app" })
  const data = await snapshot()
  assert.equal(JSON.stringify(data).includes(key), false)
  const { keyId } = data.keys[0]
  const read = (key: string) => callInternal("integrations.orders", { key })
  assert.deepEqual(await read(key), [
    {
      number: (await db.query("orders").first())?.number,
      totalMinor: "42",
      currency: "USD",
      status: "open",
      placedAt: 1,
    },
  ])
  const next = await manage("rotateKey", { keyId })
  assert.equal(await read(key), null)
  assert.equal((await read(next)).length, 1)
  await manage("revokeKey", { keyId })
  assert.equal(await read(next), null)
})

test("tracking webhooks cannot deliver pickups or shipments with missing tasks", async () => {
  const { db, callInternal, rows } = await fixture()
  const fulfillmentOrderId = await db.insert("fulfillmentOrders", { mode: "pickup" })
  const shipment = { trackingProvider: "manual", trackingNumber: "123", carrier: "Post" }
  await db.insert("fulfillments", { ...shipment, fulfillmentOrderId, shippedAt: 1 })
  const event = { eventKey: "scan", occurredAt: 2, description: "Delivered", status: "delivered" }
  const rejectDelivery = async (eventId: string) => {
    const payload = { ...shipment, eventId, event }
    const status = await callInternal("integrations.receive", {
      payload,
      body: JSON.stringify(payload),
      timestamp: String(Date.now()),
    })
    assert.equal(status, 404)
    assert.equal(rows("trackingEvents").length, 0)
    assert.equal(rows("fulfillments")[0].deliveredAt, undefined)
  }
  await rejectDelivery("pickup")
  await db.delete("fulfillmentOrders", fulfillmentOrderId)
  await rejectDelivery("missing")
})

test("signed tracking events replay safely and mismatched bodies conflict", async () => {
  const { db, callInternal, rows } = await fixture()
  const shipment = { trackingProvider: "manual", trackingNumber: "123", carrier: "Post" }
  const fulfillmentOrderId = await db.insert("fulfillmentOrders", { mode: "shipping" })
  await db.insert("fulfillments", { ...shipment, fulfillmentOrderId, shippedAt: 1 })
  const event = { eventKey: "scan", occurredAt: 2, description: "Delivered", status: "delivered" }
  const receive = (description: string) => {
    const payload = { ...shipment, eventId: "delivery-1", event: { ...event, description } }
    return callInternal("integrations.receive", {
      payload,
      body: JSON.stringify(payload),
      timestamp: String(Date.now()),
    })
  }
  assert.equal(await receive("Delivered"), 204)
  assert.equal(await receive("Delivered"), 204)
  assert.equal(await receive("Edited"), 409)
  assert.equal(rows("trackingEvents").length, 1)
  assert.equal(rows("fulfillments")[0].deliveredAt, 2)
})

test("delivery worker enforces the deployment allowlist and signs the original body", async () => {
  const { sendWebhook } = await import("../arcubase/lib/integrationDelivery.js")
  const job = { url, eventId: "e1", signingSecret: "test-secret", payloadJson: '{"id":"a"}' }
  let count = 0
  const send: typeof fetch = async (target, init) => {
    count++
    assert.equal(target, url)
    assert.equal(init?.body, job.payloadJson)
    const headers = new Headers(init.headers)
    assert.match(headers.get("webhook-signature")!, /^v1=[a-f0-9]{64}$/)
    return new Response(null, { status: 503 })
  }
  assert.deepEqual(await sendWebhook(job, undefined, send), {
    errorClass: "invalid_target",
    retryable: false,
  })
  assert.deepEqual(await sendWebhook(job, url, send), { statusCode: 503 })
  assert.equal(count, 1)
})

test("claims recover expired leases and manager redelivery starts a fresh cycle", async () => {
  const { manage, snapshot, callInternal, invokeComponent } = await fixture()
  const { components } = await import("../arcubase/_generated/api.js")
  const sender = components.outgoing.api
  await manage("subscribe", { url, topic: "order.created" })
  const endpointId = (await snapshot()).endpoints[0]._id
  await manage("setEnabled", { endpointId, enabled: true })
  const { outboxId } = await invokeComponent(sender.enqueue, {
    endpointId,
    eventId: "order.created:1",
    eventType: "order.created",
    payload: { id: "1" },
    now: 1,
  })
  const [abandoned] = await invokeComponent(sender.claimDue, { now: 2, leaseDurationMs: 1000 })
  const job = await callInternal("integrations.claim")
  assert.notEqual(job.leaseToken, abandoned.leaseToken)
  assert.equal(await callInternal("integrations.claim"), null)
  const finish = (leaseToken: string) =>
    callInternal("integrations.finish", {
      outboxId,
      leaseToken,
      attempt: job.attempts,
      statusCode: 400,
    })
  await assert.rejects(finish(abandoned.leaseToken))
  await finish(job.leaseToken)
  assert.equal((await snapshot()).deliveries[0].status, "dead")
  await manage("retry", { outboxId, requestId: "first-cycle" })
  const next = await callInternal("integrations.claim")
  assert.equal(next.deliveryCycle, job.deliveryCycle + 1)
  await callInternal("integrations.finish", {
    outboxId,
    leaseToken: next.leaseToken,
    attempt: next.attempts,
    statusCode: 503,
  })
  const row = (await snapshot()).deliveries[0]
  assert.equal(row.status, "pending")
  assert.ok(row.nextAttemptAt > Date.now())
})

test("the tracking HTTP route rejects invalid signatures before invoking the retail mutation", async () => {
  const { default: router } = await import("../arcubase/http.js")
  const { signWebhookPayload } = await import("@arcubase-packages/webhook-sender")
  const { createRequire } = await import("node:module")
  const { pathToFileURL } = await import("node:url")
  const config = createRequire(import.meta.url).resolve(
    "@arcubase-packages/webhook-receiver/arcubase.config.js",
  )
  const { verify } = await import(new URL("./api.js", pathToFileURL(config)).href)
  const secret = "test-tracking"
  const body = JSON.stringify({ eventId: "1" })
  const { headers } = await signWebhookPayload({
    secret,
    timestamp: Math.floor(Date.now() / 1000),
    body,
  })
  const handler = router.lookup("/webhooks/tracking", "POST")?.[0]
  assert.equal(typeof handler, "function")
  let writes = 0
  const ctx = {
    env: { TRACKING_WEBHOOK_SECRET: secret },
    runAction: (_: unknown, args: unknown) =>
      verify.invokeAction(() => ({ env: { WEBHOOK_SECRET: secret } }), args),
    runMutation: async () => {
      writes++
      return 204
    },
  }
  const post = (body: string) =>
    (handler as unknown as (context: typeof ctx, req: Request) => Promise<Response>)(
      ctx,
      new Request("https://shop.example.com/webhooks/tracking", { method: "POST", body, headers }),
    )
  assert.equal((await post(body + " ")).status, 401)
  assert.equal(writes, 0)
  assert.equal((await post(body)).status, 204)
  assert.equal(writes, 1)
})
