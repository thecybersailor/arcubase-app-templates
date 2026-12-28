import assert from "node:assert/strict"
import test from "node:test"
import { createTestEnv } from "./harness.js"

const address = {
  recipient: "Buyer",
  phone: "555",
  countryCode: "US",
  city: "Tacoma",
  line1: "1 Pine St",
}
async function fixture() {
  const env = createTestEnv()
  const { call, db, rows } = env
  const manager = (name: string, args = {}) => call("manager", "admin." + name, args)
  const buyer = (name: string, args = {}) => call("buyer", "storefront." + name, args)
  await call("admin", "admin.initialize", { identity: "manager", name: "Store", currency: "USD" })
  await manager("settings", { name: "Store", shippingMinor: 499n })
  const locationId = await manager("createLocation", { code: "SEA", name: "Seattle" })
  const variant = async (sku: string, onHand = 12n) =>
    (await manager("createProduct", { title: sku, sku, priceMinor: 100n, locationId, onHand }))
      .variantId
  const variantId = await variant("A")
  const customerId = await buyer("register", { displayName: "Buyer", email: "a@example.com" })
  const cartId = await buyer("createCart")
  const line = (quantity: bigint, selection?: object, id = variantId) =>
    buyer("setLine", { cartId, variantId: id, quantity, selection })
  const quote = (countryCode = "US") =>
    buyer("quote", { cartId, address: { ...address, countryCode } })
  const checkout = async (q: Awaited<ReturnType<typeof quote>>, countryCode = "US") =>
    buyer("checkout", {
      cartId,
      address: { ...address, countryCode },
      cartVersion: q.cartVersion,
      confirmation: q.confirmation,
      email: "a@example.com",
      checkoutKey: "submit",
    })
  const pay = async (orderId: string) => {
    await call("buyer", "payments.pay", { orderId, walletMinor: 0n, requestKey: "pay" })
    const tx = rows("orderTransactions")[0]
    await call("manager", "payments.resolve", {
      kind: "sale",
      provider: "manual",
      operationKey: tx.requestKey,
      amountMinor: tx.amountMinor,
      currency: rows("orders")[0].currency,
      status: "succeeded",
      externalId: "ext",
    })
  }
  const ship = () => {
    const task = rows("fulfillmentOrderLines")[0]
    return manager("ship", {
      fulfillmentOrderId: task.fulfillmentOrderId,
      requestKey: "ship",
      carrier: "Post",
      trackingNumber: "123",
      lines: [{ fulfillmentOrderLineId: task._id, quantity: task.quantity }],
    })
  }
  return {
    ...env,
    variant,
    locationId,
    customerId,
    variantId,
    cartId,
    line,
    quote,
    checkout,
    manager,
    buyer,
    pay,
    ship,
    configure: (rules: object, privateTerms?: object) =>
      db.patch("productVariants", variantId, { rules, privateTerms }),
  }
}
test("quantity limits and tier prices are revalidated after a cart edit", async () => {
  const { line, quote, configure, checkout } = await fixture()
  const rules = {
    minimum: 6n,
    increment: 3n,
    maximum: 9n,
    tiers: [{ minimum: 9n, priceMinor: 70n }],
  }
  await configure(rules)
  for (const q of [3n, 7n, 12n]) await assert.rejects(line(q))
  await line(9n)
  const q = await quote()
  assert.equal(q.itemsMinor, 630n)
  await configure({ ...rules, maximum: 6n })
  await assert.rejects(checkout(q))
})
test("source offers bind customer pricing, pickup, shipping and market tax to checkout", async () => {
  const { line, quote, configure, checkout, customerId, locationId, rows } = await fixture()
  const rules = {
    offers: [{ locationId, priceMinor: 90n, pickup: "Tomorrow" }],
    routes: [
      {
        locationId,
        country: "CA",
        service: "Post",
        firstMinor: 50n,
        additionalMinor: 10n,
        days: "2",
      },
    ],
    markets: [{ country: "CA", currency: "CAD", priceMinor: 120n, taxBps: 500n }],
    origin: "US",
    hsCode: "123456",
  }
  await configure(rules, { customerPrices: [{ locationId, customerId, priceMinor: 80n }] })
  await assert.rejects(line(2n))
  await line(2n, { locationId, pickup: true })
  assert.equal((await quote()).totalMinor, 160n)
  await line(2n, { locationId, country: "CA", service: "Post" })
  await assert.rejects(quote())
  const q = await quote("CA")
  assert.equal(q.totalMinor, 312n)
  assert.equal(q.currency, "CAD")
  assert.equal(q.taxMinor, 12n)
  await checkout(q, "CA")
  assert.equal(rows("orderAmountItems")[0].netMinor, 252n)
  assert.deepEqual(JSON.parse(rows("orderAmountItems")[0].components[0].basisJson), {
    quantity: "2",
    source: "market",
    country: "CA",
    currency: "CAD",
  })
  assert.equal(rows("orders")[0].currency, "CAD")
})
test("bundles share stock with direct sales and restock complete sets from the order snapshot", async () => {
  const { line, variant, quote, configure, checkout, rows, pay, ship, manager, buyer } =
    await fixture()
  const part = await variant("Part", 4n)
  await configure({ bundle: [{ variantId: part, quantity: 2n }] })
  await line(2n)
  await line(1n, undefined, part)
  await assert.rejects(quote(), /Insufficient inventory/)
  await line(0n, undefined, part)
  const orderId = await checkout(await quote())
  assert.deepEqual(
    rows("inventoryLevels").map((s) => s.committed),
    [0n, 4n],
  )
  await configure({})
  await pay(orderId)
  await ship()
  assert.equal(rows("inventoryLevels")[1].onHand, 0n)
  const returnId = await buyer("requestReturn", {
    orderId,
    requestKey: "r",
    lines: [{ fulfillmentLineId: rows("fulfillmentLines")[0]._id, quantity: 1n, reason: "Size" }],
  })
  await manager("reviewReturn", { returnId, approved: true })
  await manager("receiveReturn", {
    returnId,
    items: [{ returnLineId: rows("returnLines")[0]._id, restockedQuantity: 1n }],
  })
  assert.equal(rows("inventoryLevels")[1].onHand, 2n)
})
test("backorders cannot ship until replenishment and do not reserve nonexistent stock", async () => {
  const { line, quote, configure, checkout, pay, ship, rows, manager, variantId, locationId } =
    await fixture()
  await configure({ allowBackorder: true })
  await line(15n)
  await pay(await checkout(await quote()))
  await assert.rejects(ship())
  await manager("setStock", { variantId, locationId, expectedOnHand: 12n, onHand: 15n })
  await ship()
  assert.equal(rows("inventoryLevels")[0].onHand, 0n)
})
test("untracked goods have no stock movement and non-shipping goods carry no freight", async () => {
  const { line, quote, configure, checkout, pay, ship, rows } = await fixture()
  await configure({ tracked: false, requiresShipping: false })
  await line(30n)
  const q = await quote()
  assert.equal(q.shippingMinor, 0n)
  await pay(await checkout(q))
  await ship()
  assert.equal(rows("inventoryLevels")[0].onHand, 12n)
})
test("a pickup cannot borrow remote stock, expose a private request key, or reserve a backorder", async () => {
  const { line, quote, configure, checkout, manager, variantId, locationId, pay, rows, buyer } =
    await fixture()
  const second = await manager("createLocation", { code: "NY", name: "New York" })
  await manager("setStock", { variantId, locationId: second, onHand: 20n, expectedOnHand: 0n })
  await configure({
    allowBackorder: true,
    offers: [{ locationId, priceMinor: 80n, pickup: "Today" }],
  })
  await line(13n, { locationId, pickup: true })
  await assert.rejects(quote(), /Insufficient inventory/)
  await line(1n, { locationId, pickup: true })
  const orderId = await checkout(await quote())
  await pay(orderId)
  const job = rows("fulfillmentOrderLines")[0]
  const args = {
    fulfillmentOrderId: job.fulfillmentOrderId,
    lines: [{ fulfillmentOrderLineId: job._id, quantity: 1n }],
    trackingNumber: "",
    carrier: "",
    requestKey: "private-operator-key",
  }
  const id = await manager("ship", args)
  assert.equal(await manager("ship", args), id)
  const order = await buyer("order", { orderId })
  assert.equal(order.shipments[0].trackingNumber.includes(args.requestKey), false)
  assert.equal(rows("fulfillments")[0].trackingState, "stopped")
})
test("cancellation releases commitments shared between a bundle and an individual sale", async () => {
  const { line, variant, quote, configure, checkout, rows, call } = await fixture()
  const part = await variant("B", 7n)
  await configure({ bundle: [{ variantId: part, quantity: 2n }] })
  await line(2n)
  await line(3n, undefined, part)
  const orderId = await checkout(await quote())
  assert.equal(rows("inventoryLevels")[1].committed, 7n)
  await call("buyer", "payments.cancel", { orderId, requestKey: "cancel" })
  assert.equal(rows("inventoryLevels")[1].committed, 0n)
})
test("backorder replenishment remains reserved until cancellation", async () => {
  const { line, variantId, locationId, quote, configure, checkout, rows, manager, call, buyer } =
    await fixture()
  await configure({ allowBackorder: true })
  await line(15n)
  const orderId = await checkout(await quote())
  assert.equal(rows("inventoryLevels")[0].backordered, 3n)
  await manager("setStock", { variantId, locationId, onHand: 16n, expectedOnHand: 12n })
  assert.equal((await buyer("catalog")).variants[0].available, 1n)
  await call("buyer", "payments.cancel", { orderId, requestKey: "cancel" })
  assert.equal((await buyer("catalog")).variants[0].available, 16n)
})
test("shipping estimates and discounted taxes are bound to the confirmed quote", async () => {
  const { line, quote, checkout, configure, manager, cartId, buyer, locationId, rows } =
    await fixture()
  const rules = {
    markets: [{ country: "US", currency: "USD", priceMinor: 101n, taxBps: 1000n }],
    routes: [
      {
        locationId,
        country: "US",
        service: "Post",
        firstMinor: 100n,
        additionalMinor: 20n,
        days: "2",
      },
    ],
  }
  await configure(rules)
  await manager("createDiscount", { code: "ONE", rule: { kind: "fixed", amountMinor: 1n } })
  await buyer("setDiscount", { cartId, discountCode: "ONE" })
  await line(3n, { country: "US", service: "Post", locationId })
  const q = await quote()
  assert.equal(q.taxMinor, 30n)
  assert.equal(q.totalMinor, 472n)
  await configure({ ...rules, routes: [{ ...rules.routes[0], days: "7" }] })
  await assert.rejects(checkout(q))
  assert.equal(rows("orders").length, 0)
  await configure({ ...rules, taxable: false })
  assert.equal((await quote()).taxMinor, 0n)
})
test("fulfillment access omits financial fields for market orders", async () => {
  const { line, quote, checkout, configure, manager, pay, call } = await fixture()
  await configure({
    markets: [{ country: "US", currency: "USD", priceMinor: 150n, taxBps: 500n }],
  })
  await line(1n, { country: "US" })
  await pay(await checkout(await quote()))
  await manager("setStaff", { identity: "picker", role: "fulfillment", active: true })
  const view = await call("picker", "admin.snapshot")
  assert.equal(view.orders[0].taxMinor, 0n)
  assert.equal(view.orderLines[0].taxBps, undefined)
})
test("mixed service modes get distinct fulfillment tasks and charge flat freight once", async () => {
  const { line, variant, configure, locationId, quote, checkout, pay, ship, buyer, rows } =
    await fixture()
  const first = await variant("B")
  const second = await variant("C")
  await configure({ offers: [{ locationId, priceMinor: 100n, pickup: "Today" }] })
  await line(1n, { pickup: true, locationId })
  await line(1n, undefined, first)
  await line(1n, undefined, second)
  const q = await quote()
  assert.equal(q.shippingMinor, 499n)
  const orderId = await checkout(q)
  const amounts = rows("orderAmountItems")
  const shipping = amounts.find((a) => a.kind === "shipping")!
  const basis = JSON.parse(shipping.components[0].basisJson)
  assert.equal(basis.flatMinor, "499")
  assert.deepEqual(basis.lines.map((l: { source: string }) => l.source).sort(), [
    "flat",
    "flat",
    "pickup",
  ])
  assert.deepEqual(
    rows("fulfillmentOrders").map((t) => t.mode),
    ["pickup", "shipping"],
  )
  await pay(orderId)
  await ship()
  const order = await buyer("order", { orderId })
  assert.equal(order.shipments[0].mode, "pickup")
  assert.equal(order.status, "open")
})
test("a foreign market requires matching funds, discounts and shipping currency", async () => {
  const { line, configure, quote, checkout, pay, manager, cartId, buyer, call, rows } =
    await fixture()
  const markets = [{ country: "CA", priceMinor: 200n, currency: "CAD", taxBps: 500n }]
  await configure({ markets })
  await assert.rejects(line(1n, { country: "CA" }))
  await configure({ markets, requiresShipping: false })
  await line(1n, { country: "CA" })
  await manager("createDiscount", { code: "USD", rule: { kind: "fixed", amountMinor: 1n } })
  await buyer("setDiscount", { cartId, discountCode: "USD" })
  await assert.rejects(quote("CA"))
  await buyer("setDiscount", { cartId, discountCode: "" })
  const orderId = await checkout(await quote("CA"), "CA")
  await assert.rejects(
    call("buyer", "payments.pay", { orderId, walletMinor: 1n, requestKey: "fund" }),
    /Currency mismatch/,
  )
  await pay(orderId)
  assert.equal(rows("payments")[0].status, "succeeded")
})
test("catalog availability excludes stock outside configured selling locations", async () => {
  const { configure, manager, variantId, locationId, buyer } = await fixture()
  const second = await manager("createLocation", { code: "NY", name: "New York" })
  await manager("setStock", { variantId, locationId: second, onHand: 20n, expectedOnHand: 0n })
  await configure({ offers: [{ locationId, priceMinor: 80n }] })
  const row = (await buyer("catalog")).variants[0]
  assert.equal(row.available, 12n)
  assert.equal(
    row.stocks.find((s: { locationId: string }) => s.locationId === second).available,
    0n,
  )
})
test("the fulfillment quantity available to staff excludes other orders' commitments", async () => {
  const { line, configure, quote, checkout, rows, manager, locationId, variantId } = await fixture()
  await configure({ allowBackorder: true })
  await line(15n)
  await checkout(await quote())
  const { readyFor } = await import("../arcubase/lib/offer.js")
  const ready = () => readyFor(rows("fulfillmentOrderLines")[0], rows("inventoryLevels")[0])
  assert.equal(ready(), 12n)
  await manager("setStock", { variantId, locationId, onHand: 16n, expectedOnHand: 12n })
  assert.equal(ready(), 15n)
})

test("checkout records only winning prices and each route's freight basis", async () => {
  const { line, variant, configure, locationId, customerId, quote, checkout, db, rows } =
    await fixture()
  const other = await variant("B")
  const route = {
    country: "US",
    locationId,
    service: "Post",
    days: "2",
    firstMinor: 50n,
    additionalMinor: 7n,
  }
  await configure(
    { routes: [route], tiers: [{ minimum: 2n, priceMinor: 80n }] },
    {
      costMinor: 4321n,
      customerPrices: [
        { customerId: "another-buyer", priceMinor: 1234n },
        { customerId, locationId, priceMinor: 80n },
      ],
    },
  )
  await db.patch("productVariants", other, {
    rules: {
      routes: [{ ...route, service: "Air", firstMinor: 75n, additionalMinor: 5n }],
      tiers: [{ minimum: 3n, priceMinor: 80n }],
    },
  })
  await line(2n, { locationId, country: "US", service: "Post" })
  await line(3n, { locationId, country: "US", service: "Air" }, other)
  const q = await quote()
  assert.doesNotMatch(q.confirmation, /another-buyer|1234|4321/)
  await checkout(q)
  const amounts = rows("orderAmountItems")
  const first = amounts.find((item) => item.netMinor === 160n)!
  const second = amounts.find((item) => item.netMinor === 240n)!
  const freight = amounts.find((item) => item.kind === "shipping")!
  assert.deepEqual(JSON.parse(first.components[0].basisJson), {
    quantity: "2",
    source: "customer",
    locationId,
  })
  assert.deepEqual(JSON.parse(second.components[0].basisJson), {
    quantity: "3",
    source: "tier",
    minimum: "3",
  })
  assert.equal(freight.netMinor, 142n)
  const basis = JSON.parse(freight.components[0].basisJson)
  basis.lines.sort((a: { service: string }, b: { service: string }) =>
    a.service.localeCompare(b.service),
  )
  assert.deepEqual(basis, {
    lines: [
      {
        key: second.key,
        quantity: "3",
        source: "route",
        locationId,
        country: "US",
        service: "Air",
        firstMinor: "75",
        additionalMinor: "5",
        shippingMinor: "85",
      },
      {
        key: first.key,
        quantity: "2",
        source: "route",
        locationId,
        country: "US",
        service: "Post",
        firstMinor: "50",
        additionalMinor: "7",
        shippingMinor: "57",
      },
    ],
  })
})

test("untracked goods require an active fulfillment location for availability and quotes", async () => {
  const { buyer, configure, db, line, quote, locationId } = await fixture()
  await configure({ tracked: false, requiresShipping: false })
  await line(1n)
  await db.patch("locations", locationId, { active: false })
  const variant = (await buyer("catalog")).variants[0]
  assert.deepEqual(variant.stocks, [])
  assert.equal(variant.available, 0n)
  await assert.rejects(quote(), /No active fulfillment location/)
})

test("publishing requires a route or pickup at a selling location", async () => {
  const { manager, locationId } = await fixture()
  const other = await manager("createLocation", { code: "NY", name: "New York" })
  const offer = { locationId, priceMinor: 100n }
  const route = {
    locationId: other,
    country: "US",
    service: "Post",
    firstMinor: 50n,
    additionalMinor: 10n,
    days: "2",
  }
  const product = {
    title: "Book",
    description: "",
    options: [],
    collectionIds: [],
    status: "active",
    variants: [
      {
        sku: "BOOK",
        priceMinor: 100n,
        active: true,
        selectedOptions: [],
        rules: { offers: [offer], routes: [route] },
      },
    ],
  }
  await assert.rejects(manager("saveProduct", product), /No available shipping route or pickup/)
  const { productId } = await manager("saveProduct", { ...product, status: "draft" })
  await assert.rejects(
    manager("setProductStatus", { productId, status: "active" }),
    /No available shipping route or pickup/,
  )
  await manager("saveProduct", {
    ...product,
    variants: [
      {
        ...product.variants[0],
        sku: "PICKUP",
        rules: { offers: [{ ...offer, pickup: "Today" }], routes: [route] },
      },
    ],
  })
})

test("a fully discounted cart needs a positive total to receive confirmation", async () => {
  const { buyer, manager, cartId, line, quote, configure } = await fixture()
  await manager("createDiscount", {
    code: "ALL",
    rule: { kind: "percentage", basisPoints: 10000n },
  })
  await buyer("setDiscount", { cartId, discountCode: "ALL" })
  await line(1n)
  assert.equal((await quote()).totalMinor, 499n)
  await configure({ requiresShipping: false })
  await assert.rejects(quote(), /Expected a positive order total/)
})

test("untracked returns can be received only without restocking", async () => {
  const { line, quote, configure, checkout, pay, ship, rows, manager, buyer } = await fixture()
  await configure({ tracked: false })
  await line(1n)
  const orderId = await checkout(await quote())
  await pay(orderId)
  await ship()
  await configure({ tracked: true })
  const returnId = await buyer("requestReturn", {
    orderId,
    requestKey: "r",
    lines: [{ fulfillmentLineId: rows("fulfillmentLines")[0]._id, quantity: 1n, reason: "Size" }],
  })
  await manager("reviewReturn", { returnId, approved: true })
  const receive = (restockedQuantity: bigint) =>
    manager("receiveReturn", {
      returnId,
      items: [{ returnLineId: rows("returnLines")[0]._id, restockedQuantity }],
    })
  await assert.rejects(receive(1n), /Cannot restock untracked items/)
  await receive(0n)
  assert.equal(rows("returnLines")[0].restockedQuantity, 0n)
  assert.equal(rows("inventoryLevels")[0].onHand, 12n)
})

test("stock is checked without reservation at quote and checked again on submit", async () => {
  const { manager, line, quote, checkout, locationId, variantId, rows } = await fixture()
  await line(2n)
  const q = await quote()
  assert.equal(rows("inventoryLevels")[0].committed, 0n)
  await manager("setStock", { variantId, locationId, onHand: 1n, expectedOnHand: 12n })
  await assert.rejects(checkout(q), /Insufficient inventory/)
  await assert.rejects(quote(), /Insufficient inventory/)
  assert.equal(rows("orders").length, 0)
})
