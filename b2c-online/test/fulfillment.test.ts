import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

async function fixture() {
  const env = createTestEnv()
  const { db, call } = env
  for (const [identity, role] of [
    ["picker", "fulfillment"],
    ["manager", "manager"],
  ])
    await db.insert("staffMembers", { identity, role, active: true })
  const customerId = await db.insert("customers", { identity: "buyer" })
  const cartId = await db.insert("carts", { customerId, status: "converted" })
  const orderId = await db.insert("orders", {
    customerId,
    cartId,
    revision: 0n,
    status: "open",
    totalMinor: 200n,
  })
  const paymentId = await db.insert("payments", {
    orderId,
    status: "succeeded",
    totalMinor: 200n,
  })
  const locationId = await db.insert("locations", { active: true })
  const variantId = await db.insert("productVariants", {})
  const inventoryLevelId = await db.insert("inventoryLevels", {
    locationId,
    variantId,
    onHand: 3n,
    committed: 2n,
  })
  const orderLineId = await db.insert("orderLines", {
    orderId,
    variantId,
    quantity: 2n,
  })
  const fulfillmentOrderId = await db.insert("fulfillmentOrders", {
    orderId,
    locationId,
    status: "open",
  })
  const fulfillmentOrderLineId = await db.insert("fulfillmentOrderLines", {
    fulfillmentOrderId,
    inventoryLevelId,
    orderLineId,
    quantity: 2n,
    fulfilledQuantity: 0n,
  })
  const args = {
    fulfillmentOrderId,
    carrier: "Post",
    trackingNumber: "A",
    requestKey: "one",
    lines: [{ fulfillmentOrderLineId, quantity: 1n }],
  }
  const ship = (patch = {}) => call("picker", "admin.ship", { ...args, ...patch })
  return { ...env, ship, orderId, paymentId, args }
}

test("partial shipments consume stock exactly once and the final shipment closes the order", async () => {
  const { ship, rows, db, paymentId, args, call } = await fixture()
  await assert.rejects(call("buyer", "admin.ship", args))
  await db.patch("payments", paymentId, { status: "pending" })
  await assert.rejects(ship())
  await db.patch("payments", paymentId, { status: "succeeded" })
  const first = await ship()
  assert.equal(await ship(), first)
  await assert.rejects(ship({ trackingNumber: "changed" }))
  await assert.rejects(ship({ requestKey: "two" }))
  assert.equal(rows("orders")[0].status, "open")
  assert.equal(rows("inventoryLevels")[0].committed, 1n)
  await ship({ requestKey: "two", trackingNumber: "B" })
  assert.equal(await ship(), first)
  assert.equal(rows("orders")[0].status, "closed")
  assert.equal(rows("fulfillmentOrders")[0].status, "closed")
  assert.equal(rows("inventoryLevels")[0].onHand, 1n)
  assert.equal(rows("inventoryLevels")[0].committed, 0n)
  assert.equal(rows("fulfillments").length, 2)
})

test("return quantities are scoped to the shipment and only the manager can restock once", async () => {
  const { ship, rows, call, orderId } = await fixture()
  await ship()
  const lines = [
    {
      fulfillmentLineId: rows("fulfillmentLines")[0]._id,
      quantity: 1n,
      reason: "Wrong size",
    },
  ]
  const args = { orderId, requestKey: "r", lines }
  const request = (patch = {}) => call("buyer", "storefront.requestReturn", { ...args, ...patch })
  await assert.rejects(call("stranger", "storefront.requestReturn", args))
  await assert.rejects(request({ lines: [...lines, ...lines] }))
  const returnId = await request()
  assert.equal(await request(), returnId)
  await assert.rejects(request({ lines: [{ ...lines[0], reason: "changed" }] }))
  await assert.rejects(request({ requestKey: "r2" }))
  const receive = (actor: string, restock = true) =>
    call(actor, "admin.receiveReturn", {
      returnId,
      items: [{ returnLineId: rows("returnLines")[0]._id, restockedQuantity: restock ? 1n : 0n }],
    })
  await assert.rejects(receive("manager"))
  await assert.rejects(call("picker", "admin.reviewReturn", { returnId, approved: true }))
  await call("manager", "admin.reviewReturn", { returnId, approved: true })
  await assert.rejects(receive("picker"))
  await receive("manager")
  await receive("manager")
  await assert.rejects(receive("manager", false))
  assert.equal(rows("inventoryLevels")[0].onHand, 3n)
  assert.equal(rows("inventoryLevels")[0].committed, 1n)
  assert.equal(rows("returns")[0].status, "received")
  assert.equal(rows("refunds").length, 0)
})

test("internal updates deduplicate events and late history cannot regress a delivery", async () => {
  const { ship, rows, db, call } = await fixture()
  await ship()
  const fulfillment = rows("fulfillments")[0]
  const { record } = await import("../arcubase/tracking.js")
  assert.ok(record.isInternal)
  const { trackingProvider, trackingNumber, carrier } = fulfillment
  const delivered = {
    eventKey: "d",
    status: "delivered" as const,
    occurredAt: 20,
    description: "Delivered",
  }
  const update = {
    trackingProvider,
    trackingNumber,
    carrier,
    events: [delivered],
  }
  await assert.rejects(call("manager", "tracking.record", update))
  const apply = (patch = {}) => record.invokeMutation(() => ({ db }), { ...update, ...patch })
  await assert.rejects(apply({ carrier: "wrong" }))
  await apply()
  await apply()
  await apply({
    events: [{ ...delivered, eventKey: "a", status: "inTransit", occurredAt: 10 }],
  })
  assert.equal(rows("trackingEvents").length, 2)
  assert.equal(rows("fulfillments")[0].latestEventAt, 20)
  assert.equal(rows("fulfillments")[0].deliveredAt, 20)
  assert.equal(rows("fulfillments")[0].trackingState, "stopped")
})

test("tracking registers only pending shipments and rejects a mismatched waybill", async () => {
  const { requestTracking } = await import("../arcubase/extensions/tracking.js")
  const shipment = {
    trackingProvider: "parcel",
    carrier: "Post",
    trackingNumber: "A",
    trackingState: "pending" as const,
  }
  let registrations = 0
  const adapter = {
    code: "parcel",
    async register() {
      registrations++
      return "alreadyRegistered" as const
    },
    async query() {
      return { carrier: "Post", trackingNumber: "A", events: [] }
    },
    async verifyAndParse() {
      throw Error("Unexpected notice")
    },
  }
  await requestTracking(shipment, adapter)
  await requestTracking({ ...shipment, trackingState: "active" }, adapter)
  assert.equal(registrations, 1)
  await assert.rejects(requestTracking({ ...shipment, trackingNumber: "B" }, adapter))
})

test("a failed tracking attempt schedules one retry without changing inventory", async () => {
  const { ship, rows, db } = await fixture()
  await ship()
  const fulfillmentId = rows("fulfillments")[0]._id
  await db.patch("fulfillments", fulfillmentId, {
    trackingState: "pending",
    trackingProvider: "parcel",
    nextCheckAt: 1,
  })
  const { scheduleNext, load } = await import("../arcubase/tracking.js")
  const jobs: unknown[] = []
  const scheduler = {
    async runAfter(...args: unknown[]) {
      jobs.push(args)
    },
  }
  const retry = () =>
    scheduleNext.invokeMutation(() => ({ db, scheduler }), {
      fulfillmentId,
      failed: true,
      expectedCheckAt: 1,
    })
  await retry()
  await retry()
  assert.equal(jobs.length, 1)
  assert.equal(rows("fulfillments")[0].trackingState, "error")
  assert.deepEqual(
    await load.invokeQuery(() => ({ db }), { fulfillmentId }),
    rows("fulfillments")[0],
  )
  assert.equal(rows("inventoryLevels")[0].onHand, 2n)
})
