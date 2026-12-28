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
  await assert.rejects(call("buyer", "admin.ship", args), /Staff access denied/)
  await assert.rejects(ship({ trackingNumber: "changed" }), /Shipment request conflict/)
  await assert.rejects(ship({ carrier: "Other" }), /Shipment request conflict/)
  await assert.rejects(
    ship({ lines: [{ ...args.lines[0], quantity: 2n }] }),
    /Shipment request conflict/,
  )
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

test("long Unicode shipment keys keep the original value and replay a compact receipt", async () => {
  const { ship, rows, component } = await fixture()
  const requestKey = "📦".repeat(150)
  const fulfillmentId = await ship({ requestKey })
  assert.equal(await ship({ requestKey }), fulfillmentId)
  assert.equal(rows("fulfillments")[0].requestKey, requestKey)
  const receipts = component("idempotency", "idempotencyRecords")
  assert.equal(receipts.length, 1)
  const [receipt] = receipts
  assert.equal(receipt.scope, "fulfillment")
  assert.equal(receipt.operation, "ship")
  assert.match(String(receipt.key), /^[a-f0-9]{64}$/)
  assert.equal(receipt.status, "succeeded")
  assert.equal(receipt.expiresAt, undefined)
  const result = JSON.parse(String(receipt.resultSnapshot))
  assert.deepEqual(result, { fulfillmentId, requestDigest: result.requestDigest })
  assert.match(result.requestDigest, /^[a-f0-9]{64}$/)
})

test("a closed order replays reordered lines without loading shipment details", async () => {
  const { db, ship, rows, args, orderId } = await fixture()
  const [line] = rows("fulfillmentOrderLines")
  await db.patch("fulfillmentOrderLines", line._id, { quantity: 1n })
  const [{ variantId }] = rows("orderLines")
  await db.patch("orderLines", line.orderLineId, { quantity: 1n })
  const orderLineId = await db.insert("orderLines", { orderId, variantId, quantity: 1n })
  const fulfillmentOrderLineId = await db.insert("fulfillmentOrderLines", {
    fulfillmentOrderId: args.fulfillmentOrderId,
    orderLineId,
    inventoryLevelId: line.inventoryLevelId,
    quantity: 1n,
    fulfilledQuantity: 0n,
  })
  const lines = [...args.lines, { fulfillmentOrderLineId, quantity: 1n }]
  const first = await ship({ lines })
  assert.equal(rows("orders")[0].status, "closed")
  const query = db.query
  db.query = (table) => {
    assert.notEqual(table, "fulfillmentLines")
    return query(table)
  }
  assert.equal(await ship({ lines: lines.reverse() }), first)
  await assert.rejects(ship({ lines: [lines[0], lines[0]] }), /Shipment request conflict/)
  assert.equal(rows("inventoryLevels")[0].onHand, 1n)
})

test("a request key is scoped to one fulfillment order", async () => {
  const { db, ship, rows, orderId } = await fixture()
  const first = await ship()
  const locationId = await db.insert("locations", { active: true })
  const fulfillmentOrderId = await db.insert("fulfillmentOrders", {
    orderId,
    locationId,
    status: "open",
    mode: "pickup",
  })
  const variantId = await db.insert("productVariants", {})
  const inventoryLevelId = await db.insert("inventoryLevels", {
    variantId,
    locationId,
    onHand: 1n,
    committed: 1n,
  })
  const orderLineId = await db.insert("orderLines", { orderId, variantId, quantity: 1n })
  const fulfillmentOrderLineId = await db.insert("fulfillmentOrderLines", {
    fulfillmentOrderId,
    inventoryLevelId,
    orderLineId,
    quantity: 1n,
    fulfilledQuantity: 0n,
  })
  const patch = { fulfillmentOrderId, lines: [{ fulfillmentOrderLineId, quantity: 1n }] }
  const second = await ship(patch)
  assert.notEqual(second, first)
  assert.equal(await ship({ ...patch, trackingNumber: "", carrier: "" }), second)
  assert.equal(rows("fulfillments").length, 2)
})

test("a failed receipt rolls back shipment writes and allows the same key to retry", async () => {
  const { ship, rows, component, failNext, args } = await fixture()
  const shipment = { lines: [{ ...args.lines[0], quantity: 2n }] }
  failNext("idempotency", "idempotencyRecords", "replace")
  await assert.rejects(ship(shipment), /Injected failure: idempotency.idempotencyRecords/)
  assert.equal(component("idempotency", "idempotencyRecords").length, 0)
  assert.equal(rows("fulfillments").length, 0)
  assert.equal(rows("fulfillmentLines").length, 0)
  assert.equal(rows("fulfillmentOrderLines")[0].fulfilledQuantity, 0n)
  assert.equal(rows("inventoryLevels")[0].onHand, 3n)
  assert.equal(rows("inventoryLevels")[0].committed, 2n)
  assert.equal(rows("orders")[0].revision, 0n)
  assert.equal(rows("orders")[0].status, "open")
  assert.equal(rows("fulfillmentOrders")[0].status, "open")
  const first = await ship(shipment)
  assert.equal(await ship(shipment), first)
  assert.equal(rows("inventoryLevels")[0].onHand, 1n)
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

test("staff snapshots expose shipment details only for visible fulfillment tasks", async () => {
  const { db, call, ship, args, orderId } = await fixture()
  const fulfillmentId = await ship()
  await db.insert("trackingEvents", { fulfillmentId, description: "In transit" })
  await db.patch("orders", orderId, { email: "buyer@example.org", checkoutKey: "private" })
  const picker = () => call("picker", "admin.snapshot")
  const visible = await picker()
  assert.equal(visible.orders[0].email, "")
  assert.equal(visible.orders[0].checkoutKey, "")
  assert.equal(visible.orders[0].totalMinor, 0n)
  assert.equal(visible.payments.length, 0)
  assert.equal(visible.fulfillments.length, 1)
  assert.equal(visible.fulfillmentLines.length, 1)
  assert.equal(visible.trackingEvents.length, 1)

  await db.patch("fulfillmentOrders", args.fulfillmentOrderId, { status: "cancelled" })
  const hidden = await picker()
  for (const table of [
    "orders",
    "orderLines",
    "fulfillmentOrders",
    "fulfillmentOrderLines",
    "fulfillments",
    "fulfillmentLines",
    "trackingEvents",
  ]) {
    assert.deepEqual(hidden[table], [], table)
  }
  assert.equal((await call("manager", "admin.snapshot")).trackingEvents.length, 1)
})

test("manual waybill events require staff, validate the shipment and tolerate a retry", async () => {
  const { call, ship, rows } = await fixture()
  const fulfillmentId = await ship()
  const event = {
    status: "delivered",
    occurredAt: Date.now(),
    description: "Handed over",
    eventKey: "proof",
  }
  await assert.rejects(
    call("buyer", "tracking.recordManual", { fulfillmentId, event }),
    /Staff access denied/,
  )
  await call("picker", "tracking.recordManual", { fulfillmentId, event })
  await call("picker", "tracking.recordManual", { fulfillmentId, event })
  assert.equal(rows("fulfillments")[0].deliveredAt, event.occurredAt)
  assert.equal(rows("trackingEvents").length, 1)
})
