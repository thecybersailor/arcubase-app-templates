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
async function fixture() {
  const env = createTestEnv()
  const { call } = env
  const manager = (name: string, args = {}) => call("manager", "admin." + name, args)
  await call("admin", "admin.initialize", { identity: "manager", name: "Store", currency: "USD" })
  const locationId = await manager("createLocation", { code: "SEA", name: "Seattle" })
  const second = await manager("createLocation", { code: "NY", name: "New York" })
  const { variantId } = await manager("createProduct", {
    title: "Shirt",
    sku: "TS",
    priceMinor: 5000n,
    locationId,
    onHand: 1n,
  })
  await manager("setStock", { variantId, locationId: second, onHand: 1n, expectedOnHand: 0n })
  await manager("createDiscount", { code: "ONE", rule: { kind: "fixed", amountMinor: 1n } })
  const buyer = (name: string, args = {}) => call("buyer", "storefront." + name, args)
  const customerId = await buyer("register", { displayName: "Buyer", email: "buyer@example.org" })
  const cartId = await buyer("createCart", { discountCode: "ONE" })
  await buyer("setLine", { cartId, variantId, quantity: 2n })
  const { confirmation, cartVersion } = await buyer("quote", { cartId, address })
  const args = {
    cartId,
    address,
    confirmation,
    cartVersion,
    email: "buyer@example.org",
    checkoutKey: "submit",
  }
  return { ...env, manager, buyer, args, variantId, customerId }
}
test("only the operator can initialize; staff access and checkout are scoped", async () => {
  const { call, manager, rows, buyer, args } = await fixture()
  await assert.rejects(call("buyer", "admin.snapshot"))
  await assert.rejects(call("stranger", "storefront.checkout", args))
  await assert.rejects(buyer("checkout", { ...args, confirmation: "stale" }))
  assert.equal(rows("orders").length, 0)
  const orderId = await buyer("checkout", args)
  assert.equal(await buyer("checkout", args), orderId)
  await assert.rejects(buyer("checkout", { ...args, email: "other@example.org" }))
  assert.equal(rows("orders")[0].totalMinor, 9999n)
  assert.deepEqual(
    rows("inventoryLevels").map((i) => i.committed),
    [1n, 1n],
  )
  const id = rows("fulfillmentOrders")[0]._id
  await assert.rejects(
    manager("ship", {
      fulfillmentOrderId: id,
      carrier: "post",
      trackingNumber: "1",
      requestKey: "a",
      lines: [{ fulfillmentOrderLineId: rows("fulfillmentOrderLines")[0]._id, quantity: 1n }],
    }),
  )
  await manager("setStaff", { identity: "picker", role: "fulfillment", active: true })
  const snap = await call("picker", "admin.snapshot")
  assert.equal(snap.customers.length, 0)
  assert.equal(snap.orders.length, 0)
  await assert.rejects(call("picker", "admin.settings", { name: "Intercept", shippingMinor: 9n }))
})
test("guest carts require the original credential and stale inventory rolls back", async () => {
  const { buyer, call, variantId, rows, manager } = await fixture()
  const guestToken = "a".repeat(40)
  const cartId = await call(null, "storefront.createCart", { guestToken })
  await assert.rejects(buyer("setLine", { cartId, variantId, quantity: 1n }))
  await call(null, "storefront.setLine", { cartId, guestToken, variantId, quantity: 3n })
  await assert.rejects(
    call(null, "storefront.quote", { cartId, guestToken, address }),
    /Insufficient inventory/,
  )
  await call(null, "storefront.setLine", { cartId, guestToken, variantId, quantity: 2n })
  const q = await call(null, "storefront.quote", { cartId, guestToken, address })
  await manager("setStock", {
    variantId,
    locationId: rows("locations")[0]._id,
    onHand: 0n,
    expectedOnHand: 1n,
  })
  await assert.rejects(
    call(null, "storefront.checkout", {
      cartId,
      guestToken,
      address,
      confirmation: q.confirmation,
      cartVersion: q.cartVersion,
      email: "visitor@example.org",
      checkoutKey: "guest",
    }),
  )
  assert.equal(rows("orders").length, 0)
  assert.equal(rows("inventoryLevels")[0].committed, 0n)
})

test("two locations, one discounted line, two payment sources and two returns", async () => {
  const { call, buyer, manager, rows, args } = await fixture()
  const orderId = await buyer("checkout", args)
  const settle = async (kind: string) => {
    const tx =
      kind === "topUp"
        ? rows("walletTopUps")[0]
        : rows("orderTransactions")
            .filter((t) => t.source === "external")
            .at(-1)!
    const notice = {
      provider: "manual",
      kind,
      amountMinor: tx.amountMinor,
      operationKey: tx.requestKey,
      externalId: tx.requestKey,
      currency: "USD",
      status: "succeeded",
    }
    await call("manager", "payments.resolve", notice)
    await call("manager", "payments.resolve", notice)
  }
  await call("buyer", "payments.topUp", { amountMinor: 6000n, requestKey: "fund" })
  await settle("topUp")
  await call("buyer", "payments.pay", { orderId, walletMinor: 4000n, requestKey: "sale" })
  assert.equal(rows("wallets")[0].heldMinor, 4000n)
  await settle("sale")
  const amountItemId = rows("orderAmountItems").find((i) => i.kind === "merchandise")!._id
  for (const [i, line] of rows("fulfillmentOrderLines").entries()) {
    const payload = {
      fulfillmentOrderId: line.fulfillmentOrderId,
      requestKey: "ship" + i,
      carrier: "Post",
      trackingNumber: "ts" + i,
      lines: [{ fulfillmentOrderLineId: line._id, quantity: 1n }],
    }
    const id = await manager("ship", payload)
    assert.equal(id, await manager("ship", payload))
  }
  for (const [i, line] of rows("fulfillmentLines").reverse().entries()) {
    const returnId = await buyer("requestReturn", {
      orderId,
      requestKey: "ret" + i,
      lines: [{ fulfillmentLineId: line._id, quantity: 1n, reason: "Size" }],
    })
    await manager("reviewReturn", { returnId, approved: true })
    const returnLineId = rows("returnLines").at(-1)!._id
    await assert.rejects(
      manager("receiveReturn", { returnId, items: [{ returnLineId, restockedQuantity: 2n }] }),
    )
    await manager("receiveReturn", {
      returnId,
      items: [{ returnLineId, restockedQuantity: i ? 0n : 1n }],
    })
    const action = {
      orderId,
      reason: "Size",
      requestKey: "refund" + i,
      lines: [{ amountItemId, quantity: 1n, returnLineId }],
    }
    await call("manager", "service.refund", action)
    await call("manager", "service.refund", action)
    assert.equal(rows("refunds")[i].totalMinor, i ? 5000n : 4999n)
    await settle("refund")
    assert.equal(rows("wallets")[0].balanceMinor, i ? 6000n : 3999n)
  }
  assert.deepEqual(
    rows("walletEntries").map((w) => w.deltaMinor),
    [6000n, -4000n, 1999n, 2001n],
  )
  assert.deepEqual(
    rows("orderTransactions")
      .filter((t) => t.source === "external")
      .map((t) => t.amountMinor),
    [5999n, 3000n, 2999n],
  )
  assert.equal(
    rows("inventoryLevels").reduce((n, item) => n + item.onHand, 0n),
    1n,
  )
  const view = await buyer("order", { orderId })
  assert.equal(view.totalMinor, 9999n)
  assert.equal(view.refundedMinor, 9999n)
  assert.equal(view.returns.length, 2)
  assert.equal(view.refunds.length, 2)
  for (const request of view.returns) {
    assert.equal(request.status, "received")
    assert.equal(request.lines[0].reason, "Size")
    assert.ok(!("requestKey" in request))
  }
  for (const refund of view.refunds) {
    assert.equal(refund.status, "settled")
    assert.ok(!("requestKey" in refund))
    assert.ok(!("reason" in refund))
  }
  for (const shipment of view.shipments) assert.equal(shipment.lines[0].returnableQuantity, 0n)
  const account = await buyer("account")
  assert.equal(account.topUps[0].status, "succeeded")
  assert.ok(!("externalId" in account.topUps[0]))
  assert.equal(account.walletEntries.length, 4)
  assert.equal(account.walletEntries[0].afterMinor, 6000n)
  await call("other", "storefront.register", { displayName: "Other", email: "other@example.org" })
  const other = await call("other", "storefront.account")
  assert.deepEqual(other.topUps, [])
  assert.deepEqual(other.walletEntries, [])
  assert.equal(view.shipments.length, 2)
  assert.ok(!("checkoutKey" in view))
  await assert.rejects(call("stranger", "storefront.order", { orderId }))
})

test("ticket reply and authorized service actions commit together, private notes stay hidden", async () => {
  const { buyer, manager, rows, args, call } = await fixture()
  const orderId = await buyer("checkout", args)
  const ticketId = await buyer("openTicket", { orderId, subject: "Cancel", body: "Please cancel" })
  const reply = {
    ticketId,
    requestKey: "msg",
    body: "Cancelled",
    visibleToCustomer: true,
    actions: [{ kind: "cancel", reason: "Customer request" }],
  }
  await assert.rejects(
    manager("reply", {
      ...reply,
      actions: [...reply.actions, { kind: "freeze", amountMinor: 5n, reason: "Invalid" }],
    }),
  )
  assert.equal(rows("ticketReplies").length, 0)
  assert.equal(rows("orders")[0].status, "open")
  await manager("reply", reply)
  await manager("reply", reply)
  await manager("reply", {
    ticketId,
    requestKey: "note",
    body: "Internal",
    visibleToCustomer: false,
  })
  assert.equal(rows("serviceActions").length, 1)
  assert.equal(rows("serviceActions")[0].replyId, rows("ticketReplies")[0]._id)
  assert.equal(rows("orders")[0].status, "cancelled")
  assert.deepEqual(
    (await buyer("ticket", { ticketId })).replies.map((r: { body: string }) => r.body),
    ["Cancelled"],
  )
  await assert.rejects(call("stranger", "storefront.ticket", { ticketId }))
})

test("variant combinations and SKU keys are unique and catalog visibility follows publication", async () => {
  const { manager, call, rows } = await fixture()
  const { productId } = await manager("createProduct", {
    title: "Coat",
    sku: "C-BL",
    priceMinor: 8000n,
    options: [{ name: "Color", values: ["Blue", "Green"] }],
    selectedOptions: [{ name: "Color", value: "Blue" }],
  })
  const green = {
    productId,
    sku: "C-GR",
    priceMinor: 8100n,
    selectedOptions: [{ name: "Color", value: "Green" }],
  }
  await manager("addVariant", green)
  await assert.rejects(manager("addVariant", { ...green, sku: "C-GREEN" }))
  await assert.rejects(
    manager("addVariant", {
      ...green,
      sku: "RED",
      selectedOptions: [{ name: "Color", value: "Red" }],
    }),
  )
  assert.equal(rows("productVariants").length, 3)
  await manager("setProductStatus", { productId, status: "archived" })
  assert.equal((await call(null, "storefront.catalog")).variants.length, 1)
})

test("only the configured initial manager can claim an empty hosted store", async () => {
  const { initializeHosted, provision } = await import("../arcubase/admin.js")
  const { db, rows } = createTestEnv()
  const invoke = (tokenIdentifier: string, manager?: string) =>
    initializeHosted.invokeAction(
      () => ({
        env: { INITIAL_MANAGER_ID: manager },
        auth: { getUserIdentity: async () => ({ tokenIdentifier }) },
        runMutation: (_ref: unknown, args: unknown) =>
          provision.invokeMutation(() => ({ db }), args),
      }),
      { name: "Store", currency: "USD" },
    )
  await assert.rejects(invoke("other"))
  await assert.rejects(invoke("other", "owner"))
  assert.equal(rows("staffMembers").length, 0)
  await invoke("owner", "owner")
  assert.equal(rows("staffMembers")[0].identity, "owner")
  await assert.rejects(invoke("owner", "owner"))
})

test("merchant functions check current staff membership on every call", async () => {
  const { call, manager, buyer, args, rows } = await fixture()
  const orderId = await buyer("checkout", args)
  const employee = (name: string, args = {}) => call("buyer", name, args)
  const assign = (role: "manager" | "fulfillment", active: boolean) =>
    manager("setStaff", { identity: "buyer", role, active })
  const denied = /Staff access denied/
  await assert.rejects(employee("admin.snapshot"), denied)
  await assign("manager", true)
  assert.equal((await employee("admin.snapshot")).role, "manager")
  await employee("admin.createLocation", { code: "LA", name: "West" })

  await assign("fulfillment", true)
  const snapshot = await employee("admin.snapshot")
  assert.equal(snapshot.role, "fulfillment")
  assert.deepEqual(snapshot.staffMembers, [])
  assert.deepEqual(snapshot.customers, [])
  assert.deepEqual(snapshot.wallets, [])
  assert.equal(snapshot.productVariants[0].priceMinor, 0n)
  await assert.rejects(employee("admin.createLocation", { code: "TX", name: "South" }), denied)
  await assert.rejects(
    employee("admin.setStaff", { identity: "buyer", role: "manager", active: true }),
    denied,
  )
  await assert.rejects(employee("payments.lookup", { operationKey: "private" }), denied)
  await assert.rejects(
    employee("service.refund", {
      orderId,
      requestKey: "refund",
      reason: "Return",
      lines: [{ amountItemId: rows("orderAmountItems")[0]._id, quantity: 1n }],
    }),
    denied,
  )

  await assign("fulfillment", false)
  await assert.rejects(employee("admin.snapshot"), denied)
  const line = rows("fulfillmentOrderLines")[0]
  await assert.rejects(
    employee("admin.ship", {
      fulfillmentOrderId: line.fulfillmentOrderId,
      carrier: "Post",
      trackingNumber: "A",
      requestKey: "ship",
      lines: [{ fulfillmentOrderLineId: line._id, quantity: 1n }],
    }),
    denied,
  )
  assert.equal(rows("fulfillments").length, 0)
  assert.equal(rows("refunds").length, 0)
  await buyer("account")
})

test("profile setup and saved address changes apply only to the signed-in customer", async () => {
  const { call, buyer } = await fixture()
  await assert.rejects(call(null, "storefront.profile"))
  assert.equal(await call("other", "storefront.profile"), null)
  await call("other", "storefront.register", { displayName: "Other", email: "other@example.org" })
  const contact = { displayName: "Taylor", email: "taylor@example.org" }
  await buyer("updateProfile", contact)
  assert.deepEqual(await buyer("profile"), contact)
  await assert.rejects(buyer("updateProfile", { ...contact, email: "" }))
  const addressId = await buyer("saveAddress", { address })
  const change = { addressId, address: { ...address, city: "Tacoma" } }
  await assert.rejects(call("other", "storefront.updateAddress", change))
  await assert.rejects(call("other", "storefront.deleteAddress", { addressId }))
  assert.deepEqual((await call("other", "storefront.account")).addresses, [])
  await buyer("updateAddress", change)
  assert.deepEqual((await buyer("account")).addresses[0].address, change.address)
  await buyer("deleteAddress", { addressId })
  assert.deepEqual((await buyer("account")).addresses, [])
})

test("an open guest cart can be claimed once while preserving lines and discount", async () => {
  const { call, buyer, variantId } = await fixture()
  const guestToken = "g".repeat(40)
  const cartId = await call(null, "storefront.createCart", { guestToken })
  const guest = { cartId, guestToken }
  const wrong = { cartId, guestToken: "x".repeat(40) }
  await call(null, "storefront.setLine", { ...guest, variantId, quantity: 1n })
  await assert.rejects(call(null, "storefront.getCart", wrong))
  await assert.rejects(call(null, "storefront.claimCart", guest))
  await assert.rejects(buyer("claimCart", wrong))
  const version = await call(null, "storefront.setDiscount", { ...guest, discountCode: " one " })
  assert.equal(version, 2n)
  await assert.rejects(call(null, "storefront.setDiscount", { ...guest, discountCode: "missing" }))
  assert.equal(await buyer("claimCart", guest), cartId)
  assert.equal(await buyer("claimCart", guest), cartId)
  const cart = await buyer("getCart", { cartId })
  assert.equal(cart.version, 3n)
  assert.equal(cart.discountCode, "ONE")
  assert.equal(cart.lines[0].variantId, variantId)
  assert.equal(cart.lines[0].quantity, 1n)
  assert(!("guestDigest" in cart))
  await assert.rejects(call(null, "storefront.createCart", { guestToken }))
  await assert.rejects(call(null, "storefront.getCart", guest))
  await assert.rejects(call(null, "storefront.setDiscount", { ...guest, discountCode: "" }))
  await call("other", "storefront.register", { displayName: "Other", email: "other@example.org" })
  await assert.rejects(call("other", "storefront.claimCart", guest))
  await assert.rejects(call("other", "storefront.getCart", guest))
  const quoted = await buyer("quote", { cartId, address })
  assert.equal(quoted.discountMinor, 1n)
  await buyer("setDiscount", { cartId, discountCode: "" })
  const cleared = await buyer("getCart", { cartId })
  assert.equal(cleared.version, 4n)
  assert.equal(cleared.discountCode, undefined)
  await assert.rejects(
    buyer("checkout", {
      cartId,
      address,
      confirmation: quoted.confirmation,
      cartVersion: quoted.cartVersion,
      checkoutKey: "checkout",
      email: "customer@example.org",
    }),
  )
})

test("guest order status is recoverable only with the original credential and cannot be claimed", async () => {
  const { call, buyer, variantId } = await fixture()
  const guestToken = "c".repeat(40)
  const cartId = await call(null, "storefront.createCart", { guestToken })
  const guest = { cartId, guestToken }
  await call(null, "storefront.setLine", { ...guest, variantId, quantity: 1n })
  const { cartVersion, confirmation } = await call(null, "storefront.quote", { ...guest, address })
  const orderId = await call(null, "storefront.checkout", {
    ...guest,
    address,
    cartVersion,
    confirmation,
    email: "guest@example.org",
    checkoutKey: "buy",
  })
  const { orderId: recovered, status } = await call(null, "storefront.getCart", guest)
  assert.equal(status, "converted")
  assert.equal(recovered, orderId)
  await assert.rejects(buyer("claimCart", guest))
  await assert.rejects(buyer("order", { orderId }))
  await assert.rejects(call(null, "storefront.setDiscount", { ...guest, discountCode: "ONE" }))
  const args = { orderId, guestToken }
  const ticketId = await call(null, "storefront.openTicket", {
    ...args,
    subject: "Status",
    body: "Where?",
  })
  const order = await call(null, "storefront.order", args)
  assert.deepEqual(order.shippingAddress, address)
  assert.equal(order.tickets[0]._id, ticketId)
  assert.equal(order.email, "guest@example.org")
  assert.equal(order.itemsMinor, 5000n)
  assert(order.expiresAt > order.placedAt)
  await assert.rejects(call(null, "storefront.order", { orderId, guestToken: "d".repeat(40) }))
  await assert.rejects(call(null, "storefront.ticket", { ticketId }))
})

test("catalog availability sums only active locations and excludes committed inventory", async () => {
  const { call, rows, db, buyer, args } = await fixture()
  const available = async () => (await call(null, "storefront.catalog")).variants[0].available
  const location = rows("locations")[0]
  assert.equal(await available(), 2n)
  await db.patch("locations", location._id, { active: false })
  assert.equal(await available(), 1n)
  await db.patch("locations", location._id, { active: true })
  const orderId = await buyer("checkout", args)
  assert.equal(await available(), 0n)
  await call("buyer", "payments.cancel", { orderId, requestKey: "cancel" })
  assert.equal(await available(), 2n)
})

test("a declined return releases the shipment quantity for a new request", async () => {
  const { call, buyer, manager, rows, args } = await fixture()
  const orderId = await buyer("checkout", args)
  await call("buyer", "payments.pay", { orderId, walletMinor: 0n, requestKey: "pay" })
  const sale = rows("orderTransactions")[0]
  await call("manager", "payments.resolve", {
    kind: "sale",
    provider: "manual",
    operationKey: sale.requestKey,
    amountMinor: sale.amountMinor,
    currency: "USD",
    status: "succeeded",
    externalId: "payment-reference",
  })
  const line = rows("fulfillmentOrderLines")[0]
  await manager("ship", {
    fulfillmentOrderId: line.fulfillmentOrderId,
    requestKey: "ship",
    carrier: "Post",
    trackingNumber: "T1",
    lines: [{ fulfillmentOrderLineId: line._id, quantity: 1n }],
  })
  const shipped = async () => (await buyer("order", { orderId })).shipments[0].lines[0]
  const { fulfillmentLineId, returnableQuantity } = await shipped()
  assert.equal(returnableQuantity, 1n)
  const lines = [{ fulfillmentLineId, quantity: 1n, reason: "Size" }]
  const returnId = await buyer("requestReturn", { orderId, requestKey: "first", lines })
  assert.equal((await shipped()).returnableQuantity, 0n)
  await assert.rejects(buyer("requestReturn", { orderId, requestKey: "second", lines }))
  await manager("reviewReturn", { returnId, approved: false })
  assert.equal((await shipped()).returnableQuantity, 1n)
  await buyer("requestReturn", { orderId, requestKey: "second", lines })
  assert.equal((await shipped()).returnableQuantity, 0n)
})
