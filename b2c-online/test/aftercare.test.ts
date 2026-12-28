import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

const address = {
  recipient: "Buyer",
  phone: "55555555",
  countryCode: "US",
  city: "Seattle",
  line1: "1 Pine St",
}
const evidence = {
  name: "damage.png",
  data: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
}

async function fixture(pickup = false) {
  const env = createTestEnv()
  const { call, rows } = env
  const buyer = (method: string, args = {}) => call("buyer", method, args)
  const manager = (method: string, args = {}) => call("manager", method, args)
  await call("admin", "admin.initialize", { identity: "manager", name: "Store", currency: "USD" })
  const locationId = await manager("admin.createLocation", { code: "SEA", name: "Seattle" })
  const { variantId } = await manager("admin.createProduct", {
    title: "Tea",
    sku: "TEA",
    priceMinor: 500n,
    onHand: 5n,
    locationId,
  })
  if (pickup)
    await env.db.patch("productVariants", variantId, {
      rules: { offers: [{ locationId, priceMinor: 500n, pickup: "Today" }] },
    })
  const email = "buyer@example.org"
  await buyer("storefront.register", { displayName: "Buyer", email })
  const cartId = await buyer("storefront.createCart")
  await buyer("storefront.setLine", {
    cartId,
    variantId,
    quantity: 2n,
    selection: pickup ? { pickup, locationId } : undefined,
  })
  const { confirmation, cartVersion } = await buyer("storefront.quote", { cartId, address })
  const orderId = await buyer("storefront.checkout", {
    cartId,
    address,
    confirmation,
    cartVersion,
    email,
    checkoutKey: "checkout",
  })
  async function resolve(kind: "sale" | "refund") {
    const tx = rows("orderTransactions").find((t) => t.kind === kind && t.status === "pending")!
    await manager("payments.resolve", {
      provider: "manual",
      kind,
      amountMinor: tx.amountMinor,
      operationKey: tx.requestKey,
      externalId: tx.requestKey,
      currency: "USD",
      status: "succeeded",
    })
  }
  const queues = async () => (await buyer("storefront.account")).orders[0].queues
  assert.deepEqual(await queues(), ["payment"])
  await buyer("payments.pay", { orderId, walletMinor: 0n, requestKey: "pay" })
  await resolve("sale")
  assert.deepEqual(await queues(), ["dispatch"])
  const task = rows("fulfillmentOrderLines")[0]
  const ship = (requestKey: string, quantity = 1n) =>
    manager("admin.ship", {
      fulfillmentOrderId: task.fulfillmentOrderId,
      carrier: "Post",
      trackingNumber: requestKey,
      requestKey,
      lines: [{ fulfillmentOrderLineId: task._id, quantity }],
    })
  return { ...env, buyer, manager, resolve, queues, ship, orderId, variantId, locationId }
}

test("partial dispatch, receipt, review and completed queues reflect individual shipments", async () => {
  const { buyer, manager, queues, call, callInternal, rows, ship, orderId } = await fixture()
  await assert.rejects(buyer("orders.configureReceipt", { days: 1n }))
  await manager("orders.configureReceipt", { days: 3n })
  assert.equal((await manager("orders.aftercare")).days, 3n)
  const first = { orderId, fulfillmentId: await ship("first") }
  assert.deepEqual(await queues(), ["dispatch", "receipt"])
  await assert.rejects(call("stranger", "orders.confirmReceipt", first))
  await buyer("orders.confirmReceipt", first)
  await callInternal("orders.autoConfirm", first)
  assert.equal(rows("receipts").length, 1)
  assert.equal(rows("receipts")[0].automatic, false)
  assert.deepEqual(await queues(), ["dispatch", "review"])
  const second = { orderId, fulfillmentId: await ship("second") }
  assert.deepEqual(await queues(), ["receipt", "review"])
  await callInternal("orders.autoConfirm", second)
  assert.equal(rows("receipts")[1].automatic, true)
  assert.deepEqual(await queues(), ["review"])
  await buyer("care.review", {
    orderLineId: rows("orderLines")[0]._id,
    rating: 5,
    body: "Great tea",
  })
  assert.deepEqual(await queues(), ["completed"])
})

test("paid cancellation freezes dispatch until withdrawal or manager review, then refunds once", async () => {
  const { buyer, manager, ship, rows, orderId, resolve, queues } = await fixture()
  const args = { orderId, reason: "Changed plans", requestKey: "a", evidence }
  const claimId = await buyer("orders.requestRefund", args)
  assert.equal(await buyer("orders.requestRefund", args), claimId)
  await assert.rejects(buyer("orders.requestRefund", { ...args, reason: "Changed reason" }))
  await assert.rejects(ship("ship"))
  await assert.rejects(buyer("payments.cancel", { orderId, requestKey: "cancel" }))
  await assert.rejects(buyer("orders.decideClaim", { claimId, approve: true }))
  assert.deepEqual((await manager("orders.aftercare")).requests[0].evidence, evidence)
  const approve = () => manager("orders.decideClaim", { claimId, approve: true })
  const refundId = await approve()
  assert.equal(await approve(), refundId)
  assert.equal(rows("refunds").length, 1)
  assert.equal(rows("refunds")[0].totalMinor, 1000n)
  assert.equal(rows("inventoryLevels")[0].committed, 0n)
  await assert.rejects(ship("ship"))
  await resolve("refund")
  assert.equal(rows("refunds")[0].status, "settled")
  assert.deepEqual(await queues(), ["cancelled"])
})

test("withdrawals release units, invalid evidence fails, refund-only and return cannot overlap", async () => {
  const { buyer, manager, ship, rows, orderId, resolve } = await fixture()
  const args = { orderId, reason: "Damage", requestKey: "one", evidence }
  const first = await buyer("orders.requestRefund", args)
  await buyer("orders.withdraw", { orderId, claimId: first })
  await ship("ship")
  const line = { fulfillmentLineId: rows("fulfillmentLines")[0]._id, quantity: 1n }
  const returned = { orderId, requestKey: "ret", lines: [{ ...line, reason: "Damage" }], evidence }
  await assert.rejects(
    buyer("storefront.requestReturn", { ...returned, evidence: { name: "fake.png", data: "bad" } }),
  )
  const returnId = await buyer("storefront.requestReturn", returned)
  await assert.rejects(buyer("orders.requestRefund", { ...args, line, requestKey: "two" }))
  await buyer("orders.withdraw", { orderId, returnId })
  const claimId = await buyer("orders.requestRefund", { ...args, line, requestKey: "two" })
  await assert.rejects(buyer("storefront.requestReturn", { ...returned, requestKey: "again" }))
  assert.equal((await manager("orders.aftercare")).requests[0].amountMinor, 500n)
  await manager("orders.decideClaim", { claimId, approve: true })
  await assert.rejects(buyer("orders.withdraw", { orderId, claimId }))
  await resolve("refund")
  assert.equal(rows("refunds")[0].totalMinor, 500n)
  await assert.rejects(buyer("orders.requestRefund", { ...args, line, requestKey: "three" }))
  await ship("remaining")
  const detail = await buyer("storefront.order", { orderId })
  assert.equal(
    detail.shipments
      .flatMap((s: any) => s.lines)
      .find((l: any) => l.fulfillmentLineId === line.fulfillmentLineId).returnableQuantity,
    0n,
  )
})

test("buy again uses live prices and rolls back merged quantities on shortage", async () => {
  const { buyer, orderId, variantId, db, rows } = await fixture()
  await db.patch("productVariants", variantId, { priceMinor: 800n })
  const cartId = await buyer("orders.buyAgain", { orderId })
  const quote = await buyer("storefront.quote", { cartId, address })
  assert.equal(quote.totalMinor, 1600n)
  await assert.rejects(buyer("orders.buyAgain", { orderId, cartId }), /Insufficient inventory/)
  assert.deepEqual(
    rows("cartLines")
      .filter((l) => l.cartId === cartId)
      .map((l) => l.quantity),
    [2n],
  )
  await db.patch("productVariants", variantId, { active: false })
  await assert.rejects(buyer("orders.buyAgain", { orderId }))
  assert.equal(rows("carts").length, 2)
})

test("pickup handover confirms once without a pending carrier receipt", async () => {
  const { buyer, ship, rows, queues, orderId } = await fixture(true)
  assert.equal((await buyer("storefront.account")).orders[0].pickup, true)
  const fulfillmentId = await ship("handover", 2n)
  assert.deepEqual(await queues(), ["review"])
  await buyer("orders.confirmReceipt", { orderId, fulfillmentId })
  assert.equal(rows("receipts").length, 1)
  assert.equal(rows("receipts")[0].automatic, true)
})
