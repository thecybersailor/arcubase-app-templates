import test from "node:test"
import assert from "node:assert/strict"
import * as retail from "../arcubase/lib/commerce/index.js"

const line = {
  key: "a",
  variantId: "blue",
  quantity: 2n,
  unitPriceMinor: 5000n,
  currentMinor: 0n,
}
const quote: retail.Quote = {
  currency: "CNY",
  lines: [line],
  destination: { countryCode: "CN" },
  shippingMinor: 0n,
  discount: { kind: "fixed", code: "SAVE", amountMinor: 1n },
}
const calculators = () => [retail.flatShipping, retail.orderDiscount, retail.catalogPrice]
const price = (q = quote) => retail.runPricing(q, calculators())
const inventory = [2n, 1n].map((priority) => ({
  priority,
  code: String(priority),
  active: true,
  onHand: 2n,
  committed: 1n,
  variantId: "blue",
  locationId: String(priority),
  inventoryLevelId: "stock" + priority,
}))

test("pricing preserves the calculation basis and free shipping", async () => {
  const result = await price()
  assert.equal(result.totalMinor, 9999n)
  assert.deepEqual(
    result.items.map((i) => i.netMinor),
    [9999n, 0n],
  )
  assert.deepEqual(
    result.items[0].components.map((c) => c.deltaMinor),
    [10000n, -1n],
  )
  assert.equal(
    (
      await price({
        ...quote,
        discount: { kind: "percentage", code: "P", basisPoints: 1500n },
        shippingMinor: 50n,
      })
    ).totalMinor,
    8550n,
  )
  assert.equal(
    (await price({ ...quote, discount: undefined, shippingMinor: 5n })).totalMinor,
    10005n,
  )
})

test("largest remainders use line position to break ties", async () => {
  const lines = [1n, 2n, 2n].map((unitPriceMinor, i) => ({
    ...line,
    key: String(i),
    variantId: String(i),
    quantity: 1n,
    unitPriceMinor,
  }))
  assert.deepEqual(
    (await price({ ...quote, lines })).items.map((i) => i.netMinor),
    [1n, 1n, 2n, 0n],
  )
})

test("invalid pricing stops before checkout", async () => {
  for (const patch of [
    { quantity: 0n },
    { unitPriceMinor: 2n ** 62n },
    { key: "shipping" },
    { currentMinor: 1n },
  ])
    await assert.rejects(price({ ...quote, lines: [{ ...line, ...patch }] }))
  const delta = {
    key: "a",
    basisMinor: 10000n,
    basisJson: "{}",
    deltaMinor: -1n,
  }
  for (const changes of [
    [delta, delta],
    [{ ...delta, key: "x" }],
    [{ ...delta, deltaMinor: 1n }],
    [{ ...delta, deltaMinor: -10001n }],
  ])
    await assert.rejects(
      retail.runPricing(quote, [
        retail.catalogPrice,
        { ...retail.orderDiscount, calculate: () => changes },
        retail.flatShipping,
      ]),
    )
})

test("partial refund closes residual amounts against each original payment", () => {
  const item = {
    quantity: 2n,
    netMinor: 9999n,
    usedQuantity: 0n,
    reservedMinor: 0n,
    refundedMinor: 0n,
  }
  assert.equal(retail.refundForQuantity(item, 1n), 4999n)
  const second = { ...item, usedQuantity: 1n, reservedMinor: 4999n }
  assert.equal(retail.refundForQuantity(second, 1n), 5000n)
  assert.throws(() => retail.refundForQuantity(second, 2n))
  assert.deepEqual(retail.allocateRefund(4999n, 4000n, 5999n), {
    walletMinor: 1999n,
    externalMinor: 3000n,
  })
  assert.deepEqual(retail.allocateRefund(5000n, 2001n, 2999n), {
    walletMinor: 2001n,
    externalMinor: 2999n,
  })
  assert.throws(() => retail.allocateRefund(5001n, 2001n, 2999n))
})

test("checkout checks version and per-line confirmation before splitting stock", async () => {
  const { confirmation } = await price()
  const input = {
    quote,
    calculators: calculators(),
    cartVersion: 1n,
    expectedVersion: 1n,
    inventory,
    confirmation,
  }
  assert.deepEqual(
    (await retail.runCheckout(input)).allocations.map((a) => a.locationId),
    ["1", "2"],
  )
  for (const patch of [
    { expectedVersion: 2n },
    { confirmation: "wrong" },
    { inventory: inventory.slice(1) },
    { inventory: [inventory[0], inventory[0]] },
  ])
    await assert.rejects(retail.runCheckout({ ...input, ...patch }))
  await assert.rejects(retail.runCheckout(input, [{ name: "block", async handle() {} }]))
})

test("dispatch checks payment, stock, quantities, location and merchant policy", async () => {
  const row = {
    key: "line",
    quantity: 2n,
    fulfilledQuantity: 1n,
    onHand: 2n,
    committed: 1n,
    locationId: "L",
  }
  const shipments = [{ key: "line", quantity: 1n }]
  const input: retail.FulfillmentContext = {
    paid: true,
    status: "open",
    locationId: "L",
    lines: [row],
    shipments,
  }
  assert.deepEqual(await retail.runFulfillment(input), {
    closed: true,
    shipments,
  })
  for (const patch of [
    { paid: false },
    { status: "held" as const },
    { locationId: "X" },
    { lines: [{ ...row, committed: 0n }] },
    { shipments: [...shipments, ...shipments] },
    { shipments: [{ key: "line", quantity: 2n }] },
  ])
    await assert.rejects(retail.runFulfillment({ ...input, ...patch }))
  await assert.rejects(
    retail.runFulfillment(input, [
      {
        name: "pause",
        async handle() {
          throw Error("paused")
        },
      },
    ]),
    /paused/,
  )
})

test("cancellation excludes shipped and unresolved orders", async () => {
  const lines = [{ key: "stock", quantity: 2n }]
  const input = {
    fulfilledQuantity: 0n,
    paymentPending: false,
    paidMinor: 9999n,
    allocatedMinor: 4999n,
    lines,
  }
  assert.deepEqual(await retail.runCancellation(input), {
    refundMinor: 5000n,
    releases: lines,
  })
  for (const patch of [
    { fulfilledQuantity: 1n },
    { paymentPending: true },
    { allocatedMinor: 10000n },
  ])
    await assert.rejects(retail.runCancellation({ ...input, ...patch }))
})

test("registrations resolve within each domain and bind checked arguments", async () => {
  const unused = async (): Promise<never> => {
    throw Error("Unexpected operation")
  }
  const gateway = {
    code: "demo",
    charge: unused,
    refund: unused,
    lookup: unused,
    verifyAndParse: unused,
  }
  const tracker = {
    code: "demo",
    query: unused,
    register: unused,
    verifyAndParse: unused,
  }
  const actor = { staffId: "staff", requestKey: "req", reason: "support" }
  const ports: retail.Operations = {
    freezeFunds: async (amount) => ({
      status: "succeeded",
      holdId: String(amount),
    }),
    cancelOrder: async () => ({ status: "pending", refundId: "refund" }),
    releaseFunds: unused,
    refundOrder: unused,
  }

  const input = {
    calculators: calculators(),
    gateways: [gateway],
    tracking: [tracker],
    actions: [retail.freezeFunds, retail.cancelOrder],
  }
  const registry = retail.defineRetailExtensions<retail.Operations>(input)
  assert.equal(registry.gateway("demo"), gateway)
  assert.equal(registry.tracker("demo"), tracker)
  assert.throws(() => registry.gateway("absent"))
  assert.throws(() =>
    retail.defineRetailExtensions<retail.Operations>({
      ...input,
      tracking: [tracker, tracker],
    }),
  )
  assert.throws(() =>
    retail.defineRetailExtensions<retail.Operations>({
      ...input,
      calculators: [retail.catalogPrice, { ...retail.catalogPrice, code: "x" }],
    }),
  )
  const freeze = registry.serviceAction("freezeFunds")
  assert.throws(() => freeze.prepare({ amountMinor: "-1" }))
  assert.equal(
    (await freeze.prepare({ amountMinor: "5" }).run({ ...actor, customerId: "c" }, ports)).holdId,
    "5",
  )
  assert.equal(
    (
      await registry
        .serviceAction("cancelOrder")
        .prepare({})
        .run({ ...actor, orderId: "o" }, ports)
    ).refundId,
    "refund",
  )
})

test("product option keys follow product order and tracking is idempotent", () => {
  const options = [
    { name: "color", values: ["blue"] },
    { name: "size", values: ["M"] },
  ]
  const selected = [
    { name: "color", value: "blue" },
    { name: "size", value: "M" },
  ]
  assert.equal(retail.optionKey(options, selected), retail.optionKey(options, selected.reverse()))
  assert.throws(() => retail.optionKey(options, []))
  const events: retail.TrackingEvent[] = ["1", "2", "2"].map((eventKey) => ({
    eventKey,
    occurredAt: 1,
    status: "delivered",
    description: "Delivered",
  }))
  assert.deepEqual(retail.uniqueTrackingEvents(events, ["1"]), [events[1]])
})

test("post-discount tax is classified separately from the catalog subtotal", async () => {
  const result = await retail.runPricing(
    { ...quote, lines: [{ ...line, taxBps: 500n }] },
    calculators(),
  )
  const parts = result.items[0].components
  assert.equal(parts.find((c) => c.step === "marketTax")?.stage, "tax")
  assert.equal(
    parts.filter((c) => c.stage === "base").reduce((n, c) => n + c.deltaMinor, 0n),
    result.itemsMinor,
  )
})
