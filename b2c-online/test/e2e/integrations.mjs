import assert from "node:assert/strict"
import { createHmac, randomUUID } from "node:crypto"

export async function checkLocalIntegrations(merchant, api, url) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  const snapshot = () => merchant.query(api.admin.snapshot, {})
  const methods = api.integrations
  const name = "Local order reader " + randomUUID()
  const secret = await merchant.mutation(methods.createKey, { name })
  const initial = await snapshot()
  const { keyId } = initial.integrations.keys.find((row) => row.name === name)
  assert.ok(!JSON.stringify(initial.integrations).includes(secret))
  const read = (key) =>
    fetch(url + "/integrations/orders", {
      headers: key ? { "X-Store-Key": key } : {},
      redirect: "error",
    })
  assert.equal((await read()).status, 401)
  const response = await read(secret)
  assert.equal(response.status, 200, "Issued store key must read order summaries")
  const summaries = await response.json()
  assert.equal(summaries.length, initial.orders.length)
  assert.ok(summaries.length > 0)
  for (const row of summaries) {
    const order = initial.orders.find((o) => o.number === row.number)
    assert.deepEqual(row, {
      number: order.number,
      currency: order.currency,
      totalMinor: String(order.totalMinor),
      status: order.status,
      placedAt: order.placedAt,
    })
  }
  const rotated = await merchant.mutation(methods.rotateKey, { keyId })
  assert.equal((await read(secret)).status, 401)
  assert.equal((await read(rotated)).status, 200)
  await merchant.mutation(methods.revokeKey, { keyId })
  assert.equal((await read(rotated)).status, 401)

  await assert.rejects(
    merchant.action(methods.subscribe, {
      url: "https://hooks.example.org/callback",
      topic: "order.created",
    }),
    /Callback URL is not approved/,
  )
  const shipment = initial.fulfillments.find(
    (row) => row.trackingProvider === "manual" && row.trackingNumber,
  )
  assert.ok(shipment, "Expected a shipped manual waybill")
  const { trackingProvider, carrier, trackingNumber } = shipment
  const eventId = randomUUID()
  const event = {
    eventKey: randomUUID(),
    occurredAt: shipment.shippedAt,
    description: "Accepted by carrier",
    status: "inTransit",
  }
  const post = async (entry, secret = "test-only-tracking") => {
    const body = JSON.stringify({
      eventId,
      trackingProvider,
      carrier,
      trackingNumber,
      event: entry,
    })
    const timestamp = String(Math.floor(Date.now() / 1000))
    const signature = createHmac("sha256", secret)
      .update(timestamp + "." + body)
      .digest("hex")
    const result = await fetch(url + "/webhooks/tracking", {
      method: "POST",
      redirect: "error",
      headers: {
        "content-type": "application/json",
        "webhook-timestamp": timestamp,
        "webhook-signature": "v1=" + signature,
      },
      body,
    })
    return result.status
  }
  const matching = (data) => data.trackingEvents.filter((row) => row.eventKey === event.eventKey)
  assert.equal(await post(event, "wrong-secret"), 401)
  assert.equal(matching(await snapshot()).length, 0)
  assert.equal(await post(event), 204)
  assert.equal(await post(event), 204)
  assert.equal(await post({ ...event, description: "Conflicting update" }), 409)
  const after = await snapshot()
  const rows = matching(after)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].fulfillmentId, shipment._id)
  assert.equal(rows[0].description, event.description)
  assert.equal(after.integrations.endpoints.length, initial.integrations.endpoints.length)
  assert.equal(after.integrations.deliveries.length, initial.integrations.deliveries.length)
}
