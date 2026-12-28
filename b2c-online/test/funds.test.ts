import { test } from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

async function fixture() {
  const { db, rows, call } = createTestEnv()
  await db.insert("staffMembers", { identity: "manager", role: "manager", active: true })
  await db.insert("shops", { key: "default", currency: "USD", name: "Demo", shippingMinor: 0n })
  const customerId = await db.insert("customers", {
    identity: "buyer",
    displayName: "Buyer",
    email: "buyer@example.org",
  })
  await db.insert("wallets", {
    customerId,
    currency: "USD",
    balanceMinor: 0n,
    heldMinor: 0n,
    sequence: 0n,
  })
  const top = { amountMinor: 6000n, requestKey: "fund" }
  await call("buyer", "payments.topUp", top)
  const op = rows("walletTopUps")[0]
  const resolve = (
    operation: Pick<typeof op, "requestKey" | "amountMinor">,
    kind: string,
    status = "succeeded",
  ) => ({
    operationKey: operation.requestKey,
    provider: "manual",
    currency: "USD",
    kind,
    status,
    amountMinor: operation.amountMinor,
    externalId: "ref-" + operation.requestKey,
  })
  const notice = resolve(op, "topUp")
  await assert.rejects(call("buyer", "payments.resolve", notice))
  await call("manager", "payments.resolve", notice)
  await call("manager", "payments.resolve", notice)
  assert.equal(rows("walletEntries").length, 1)
  const cartId = await db.insert("carts", { customerId, version: 1n, status: "converted" })
  const orderId = await db.insert("orders", {
    cartId,
    customerId,
    cartVersion: 1n,
    checkoutKey: "checkout",
    email: "buyer@example.org",
    shippingAddress: { recipient: "B", phone: "1", countryCode: "US", city: "NY", line1: "1" },
    currency: "USD",
    pricingVersion: "1",
    itemsMinor: 9999n,
    discountMinor: 0n,
    shippingMinor: 0n,
    totalMinor: 9999n,
    status: "open",
    placedAt: Date.now(),
    expiresAt: Date.now() + 60000,
    revision: 1n,
  })
  const productId = await db.insert("products", {
    title: "T",
    handle: "t",
    description: "",
    imageUrls: [],
    options: [],
    status: "active",
  })
  const variantId = await db.insert("productVariants", {
    productId,
    sku: "A",
    optionKey: "",
    selectedOptions: [],
    priceMinor: 5000n,
    active: true,
  })
  const orderLineId = await db.insert("orderLines", {
    orderId,
    variantId,
    position: 1n,
    sku: "A",
    title: "T",
    selectedOptions: [],
    quantity: 2n,
  })
  const amountItemId = await db.insert("orderAmountItems", {
    orderId,
    orderLineId,
    key: "A",
    kind: "merchandise",
    unitPriceMinor: 5000n,
    components: [],
    netMinor: 9999n,
    reservedMinor: 0n,
    refundedMinor: 0n,
  })
  const locationId = await db.insert("locations", {
    code: "HQ",
    name: "HQ",
    priority: 1n,
    active: true,
  })
  const inventoryLevelId = await db.insert("inventoryLevels", {
    locationId,
    variantId,
    onHand: 2n,
    committed: 2n,
  })
  const fulfillmentOrderId = await db.insert("fulfillmentOrders", {
    orderId,
    locationId,
    status: "held",
  })
  await db.insert("fulfillmentOrderLines", {
    fulfillmentOrderId,
    inventoryLevelId,
    orderLineId,
    quantity: 2n,
    fulfilledQuantity: 0n,
  })
  const pay = { orderId, walletMinor: 4000n, requestKey: "pay" }
  return { db, call, rows, resolve, pay, customerId, amountItemId, orderId }
}

test("manual holds remain separate from pending payment holds", async () => {
  const { call, rows, pay, customerId, orderId, resolve } = await fixture()
  const common = { customerId, reason: "Review", requestKey: "hold", amountMinor: 2000n }
  const { holdId } = await call("manager", "service.freeze", common)
  await call("manager", "service.freeze", common)
  await assert.rejects(call("manager", "service.freeze", { ...common, amountMinor: 1n }))
  await call("buyer", "payments.pay", pay)
  await assert.rejects(
    call("manager", "service.cancel", { orderId, reason: "Cancel", requestKey: "cancel" }),
  )
  const sale = rows("orderTransactions").find((t) => t.source === "external")!
  await call("manager", "payments.resolve", resolve(sale, "sale", "failed"))
  assert.equal(rows("wallets")[0].heldMinor, 2000n)
  await call("manager", "service.release", {
    customerId,
    holdId,
    reason: "Clear",
    requestKey: "release",
  })
  await call("buyer", "payments.cancel", { orderId, requestKey: "cancel" })
  assert.equal(rows("wallets")[0].heldMinor, 0n)
  assert.equal(rows("inventoryLevels")[0].committed, 0n)
})

test("mixed payments and refunds preserve rounding, reserved amounts and ledger sequence", async () => {
  const { call, rows, pay, orderId, amountItemId, resolve } = await fixture()
  await call("buyer", "payments.pay", pay)
  await call("buyer", "payments.pay", pay)
  const sale = rows("orderTransactions").find((t) => t.source === "external")!
  await assert.rejects(
    call("manager", "payments.resolve", { ...resolve(sale, "sale"), amountMinor: 1n }),
  )
  await call("manager", "payments.resolve", resolve(sale, "sale"))
  assert.equal(rows("fulfillmentOrders")[0].status, "open")
  const args = {
    orderId,
    requestKey: "return",
    lines: [{ amountItemId, quantity: 1n }],
    reason: "Adjustment",
  }
  await call("manager", "service.refund", args)
  await call("manager", "service.refund", args)
  assert.equal(rows("orderAmountItems")[0].reservedMinor, 4999n)
  await call("manager", "service.cancel", { orderId, reason: "Cancel", requestKey: "cancel" })
  const refunds = rows("orderTransactions").filter(
    (t) => t.kind === "refund" && t.source === "external",
  )
  assert.deepEqual(
    refunds.map((t) => t.amountMinor),
    [3000n, 2999n],
  )
  for (const row of refunds) await call("manager", "payments.resolve", resolve(row, "refund"))
  assert.deepEqual(
    rows("walletEntries").map((e) => [e.sequence, e.deltaMinor]),
    [
      [1n, 6000n],
      [2n, -4000n],
      [3n, 1999n],
      [4n, 2001n],
    ],
  )
  assert.equal(rows("orderAmountItems")[0].refundedMinor, 9999n)
  assert.ok(rows("serviceActions").every((a) => a.status === "succeeded"))
  const audit = (await call("manager", "admin.snapshot")).audit
  for (const [key, name] of [
    ["return", "service.refund"],
    ["cancel", "service.cancel"],
  ]) {
    const events = audit.filter((entry: any) => entry.requestId === key)
    assert.deepEqual(events.map((entry: any) => entry.result).sort(), ["processing", "success"])
    assert.ok(
      events.every(
        (entry: any) => entry.action === name && entry.actorId === rows("staffMembers")[0]._id,
      ),
    )
  }
})

test("failed external refunds can be retried once, or voided before any payout succeeds", async () => {
  const { call, rows, pay, orderId, amountItemId, resolve, db } = await fixture()
  const reviewer = await db.insert("staffMembers", {
    identity: "reviewer",
    role: "manager",
    active: true,
  })
  await call("buyer", "payments.pay", { ...pay, walletMinor: 0n })
  await call("manager", "payments.resolve", resolve(rows("orderTransactions")[0], "sale"))
  const args = {
    orderId,
    reason: "Correction",
    requestKey: "refund",
    lines: [{ amountItemId, quantity: 1n }],
  }
  const { refundId } = await call("manager", "service.refund", args)
  const tx = rows("orderTransactions")[1]
  const retry = { refundAllocationId: tx.refundAllocationId }
  await assert.rejects(call("manager", "payments.retryRefund", retry))
  await assert.rejects(call("manager", "payments.voidRefund", { refundId }))
  await call("manager", "payments.resolve", resolve(tx, "refund", "failed"))
  await call("manager", "payments.retryRefund", retry)
  await assert.rejects(call("manager", "payments.retryRefund", retry))
  const retried = rows("orderTransactions")[2]
  assert.notEqual(retried.requestKey, tx.requestKey)
  await call("manager", "payments.resolve", resolve(retried, "refund", "failed"))
  await call("reviewer", "payments.voidRefund", { refundId })
  assert.equal(rows("serviceActions")[0].status, "failed")
  const events = (await call("manager", "admin.snapshot")).audit.filter(
    (entry: any) => entry.action === "service.refund",
  )
  assert.deepEqual(events.map((entry: any) => entry.result).sort(), ["failed", "processing"])
  assert.ok(events.every((entry: any) => entry.requestId === args.requestKey))
  assert.equal(events.find((entry: any) => entry.result === "failed").actorId, reviewer)
  assert.equal(rows("orderAmountItems")[0].reservedMinor, 0n)
  await assert.rejects(call("manager", "payments.retryRefund", retry))
})

test("two refund lines use the same merchandise allowance and settle wallet-only payments immediately", async () => {
  const { call, rows, pay, orderId, amountItemId, resolve } = await fixture()
  await call("buyer", "payments.topUp", { requestKey: "more", amountMinor: 3999n })
  await call("manager", "payments.resolve", resolve(rows("walletTopUps")[1], "topUp"))
  await call("buyer", "payments.pay", { ...pay, walletMinor: 9999n })
  assert.equal(rows("wallets")[0].balanceMinor, 0n)
  const line = { amountItemId, quantity: 1n }
  const request = { orderId, requestKey: "all", reason: "All units", lines: [line, line] }
  await assert.rejects(call("manager", "service.refund", { ...request, lines: [line, line, line] }))
  const action = await call("manager", "service.refund", request)
  assert.equal(action.status, "succeeded")
  assert.equal(rows("wallets")[0].balanceMinor, 9999n)
  assert.equal(rows("orderAmountItems")[0].refundedMinor, 9999n)
})

test("customer cancellation can be repeated without releasing inventory twice", async () => {
  const { call, rows, orderId } = await fixture()
  const args = { orderId, requestKey: "cancel" }
  const first = await call("buyer", "payments.cancel", args)
  assert.deepEqual(await call("buyer", "payments.cancel", args), first)
  assert.equal(rows("inventoryLevels")[0].committed, 0n)
})

test("uncertain charges use the same operation key for lookup and reject conflicting final results", async () => {
  const { requestGateway } = await import("../arcubase/extensions/gateways.js")
  const op = {
    kind: "sale" as const,
    provider: "bank",
    operationKey: "sale:abc",
    currency: "USD",
    amountMinor: 250n,
  }
  const calls: string[] = []
  const bank = {
    code: "bank",
    async charge({ operationKey }: { operationKey: string }) {
      calls.push(operationKey)
      throw Error("timeout")
    },
    async lookup(operationKey: string) {
      calls.push(operationKey)
      return { ...op, status: "succeeded" as const, externalId: "receipt" }
    },
    async refund() {
      throw Error("Unexpected refund")
    },
    async verifyAndParse() {
      throw Error("Unexpected notice")
    },
  }
  const result = await requestGateway(op, false, bank)
  assert.deepEqual(calls, [op.operationKey, op.operationKey])
  assert.equal(result.externalId, "receipt")
  let attempts = 0
  const delayed = {
    ...bank,
    async lookup(key: string) {
      assert.equal(key, op.operationKey)
      if (++attempts === 1) throw Error("lookup timeout")
      return { ...op, status: "pending" as const }
    },
  }
  await assert.rejects(requestGateway(op, false, delayed), /lookup timeout/)
  const count = calls.length
  assert.equal((await requestGateway(op, true, delayed)).status, "pending")
  assert.equal((await requestGateway(op, true, delayed)).status, "pending")
  assert.equal(calls.length, count)
  assert.equal(attempts, 3)
  await assert.rejects(
    requestGateway(op, true, { ...bank, lookup: async () => ({ ...result, amountMinor: 3n }) }),
  )
  const { call, pay, resolve, rows } = await fixture()
  await call("buyer", "payments.pay", pay)
  const tx = rows("orderTransactions").find((t) => t.source === "external")!
  const notice = resolve(tx, "sale")
  await call("manager", "payments.resolve", notice)
  await assert.rejects(call("manager", "payments.resolve", { ...notice, status: "failed" }))
  assert.equal(rows("walletEntries").length, 2)
})

test("expiry keeps unresolved funds and releases stock only once the charge fails", async () => {
  const { expire } = await import("../arcubase/lib/funds.js")
  const { db, call, rows, pay, orderId, resolve } = await fixture()
  const ctx = { db } as unknown as Parameters<typeof expire>[0]
  const id = rows("orders")[0]._id
  await call("buyer", "payments.pay", pay)
  await db.patch("orders", orderId, { expiresAt: Date.now() - 1 })
  await expire(ctx, id)
  assert.equal(rows("inventoryLevels")[0].committed, 2n)
  const sale = rows("orderTransactions").find((t) => t.source === "external")!
  await call("manager", "payments.resolve", resolve(sale, "sale", "failed"))
  assert.equal(rows("inventoryLevels")[0].committed, 0n)
  assert.equal(rows("orders")[0].status, "cancelled")
  await expire(ctx, id)
  assert.equal(rows("wallets")[0].heldMinor, 0n)
})

test("replay checks the customer, original amount and channel reference", async () => {
  const { call, rows, pay, resolve } = await fixture()
  const original = rows("walletTopUps")[0]
  const again = await call("buyer", "payments.topUp", { requestKey: "fund", amountMinor: 6000n })
  assert.equal(again.topUpId, original._id)
  await assert.rejects(call("buyer", "payments.topUp", { requestKey: "fund", amountMinor: 6001n }))
  await call("buyer", "payments.topUp", { requestKey: "other", amountMinor: 6000n })
  const second = rows("walletTopUps")[1]
  await assert.rejects(
    call("manager", "payments.resolve", {
      ...resolve(second, "topUp"),
      externalId: original.externalId,
    }),
  )
  await call("buyer", "payments.pay", pay)
  await assert.rejects(call("unknown", "payments.pay", pay))
  await assert.rejects(call("buyer", "payments.pay", { ...pay, walletMinor: 100n }))
  assert.equal(rows("walletEntries").length, 1)
})

test("return-linked refunds require receipt and share limits with unlinked refunds", async () => {
  const { call, rows, db, pay, amountItemId, orderId, resolve } = await fixture()
  await call("buyer", "payments.pay", pay)
  const sale = rows("orderTransactions").find((t) => t.source === "external")!
  await call("manager", "payments.resolve", resolve(sale, "sale"))
  const returnId = await db.insert("returns", { orderId, status: "approved", requestKey: "one" })
  const fulfillmentLineId = await db.insert("fulfillmentLines", {
    fulfillmentOrderLineId: rows("fulfillmentOrderLines")[0]._id,
    quantity: 1n,
  })
  const returnLineId = await db.insert("returnLines", {
    returnId,
    fulfillmentLineId,
    quantity: 1n,
    reason: "Damaged",
  })
  const request = {
    orderId,
    requestKey: "first",
    reason: "Return",
    lines: [{ amountItemId, returnLineId, quantity: 1n }],
  }
  await assert.rejects(call("manager", "service.refund", request))
  await db.patch("returns", returnId, { status: "received" })
  await call("manager", "service.refund", request)
  await assert.rejects(call("manager", "service.refund", { ...request, requestKey: "second" }))
  await assert.rejects(
    call("manager", "service.refund", {
      ...request,
      requestKey: "third",
      lines: [{ amountItemId, quantity: 2n }],
    }),
  )
  const tx = rows("orderTransactions").find((t) => t.source === "external" && t.kind === "refund")!
  await call("manager", "payments.resolve", resolve(tx, "refund", "failed"))
  await assert.rejects(call("manager", "payments.voidRefund", { refundId: rows("refunds")[0]._id }))
  assert.equal(rows("orderAmountItems")[0].reservedMinor, 4999n)
})

test("top-ups require a wallet established by customer registration", async () => {
  const { db, call, rows } = createTestEnv()
  await db.insert("shops", { key: "default", currency: "USD", name: "Demo", shippingMinor: 0n })
  await db.insert("customers", {
    identity: "buyer",
    displayName: "Buyer",
    email: "buyer@example.org",
  })
  await assert.rejects(call("buyer", "payments.topUp", { requestKey: "fund", amountMinor: 1n }))
  assert.equal(rows("walletTopUps").length, 0)
})

test("a merchant receipt can fund either an order or a wallet only once", async () => {
  const { call, rows, pay, resolve } = await fixture()
  await call("buyer", "payments.pay", pay)
  const tx = rows("orderTransactions").find((t) => t.source === "external")!
  const notice = resolve(tx, "sale")
  const receipt = rows("walletTopUps")[0].externalId!
  await assert.rejects(
    call("manager", "payments.resolve", { ...notice, externalId: receipt }),
    /Duplicate/,
  )
  await assert.rejects(
    call("manager", "payments.resolve", { ...notice, externalId: " " + receipt + " " }),
  )
  assert.equal(rows("payments")[0].status, "pending")
  await call("manager", "payments.resolve", notice)
  await call("buyer", "payments.topUp", { amountMinor: tx.amountMinor, requestKey: "another" })
  const top = rows("walletTopUps")[1]
  await assert.rejects(
    call("manager", "payments.resolve", {
      ...resolve(top, "topUp"),
      externalId: notice.externalId,
    }),
    /Duplicate/,
  )
  assert.equal(rows("wallets")[0].balanceMinor, 2000n)
  assert.equal(rows("walletEntries").length, 2)
})

test("manager lookup accepts only unresolved transactions on a registered external gateway", async () => {
  const { call, rows, pay, db } = await fixture()
  await call("buyer", "payments.pay", pay)
  const tx = rows("orderTransactions").find((t) => t.source === "external")!
  const args = { operationKey: tx.requestKey }
  await assert.rejects(call("buyer", "payments.lookup", args), /Staff access denied/)
  await assert.rejects(call("manager", "payments.lookup", args), /gateway/)
  await assert.rejects(
    call("manager", "payments.lookup", { operationKey: rows("walletTopUps")[0].requestKey }),
    /pending/,
  )
  await assert.rejects(
    call("manager", "payments.lookup", {
      operationKey: rows("orderTransactions").find((t) => t.source === "wallet")!.requestKey,
    }),
    /external/,
  )
  await db.patch("orderTransactions", tx._id, { provider: "unknown" })
  await assert.rejects(call("manager", "payments.lookup", args), /Unknown extension/)
  assert.equal(rows("orderTransactions").length, 2)
  assert.equal(rows("wallets")[0].heldMinor, 4000n)
})

test("registered cancellation middleware applies before stock release", async () => {
  const { call, rows, orderId } = await fixture()
  const { cancellationSteps } = await import("../arcubase/extensions/registry.js")
  const steps = cancellationSteps as (typeof cancellationSteps)[number][]
  steps.push({
    name: "block",
    async handle() {
      throw Error("Cancellation blocked")
    },
  })
  try {
    await assert.rejects(
      call("buyer", "payments.cancel", { orderId, requestKey: "hold" }),
      /Cancellation blocked/,
    )
    assert.equal(rows("inventoryLevels")[0].committed, 2n)
  } finally {
    steps.pop()
  }
})
