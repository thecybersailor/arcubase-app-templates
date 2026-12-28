import { test } from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

const amountMinor = 9007199254740993n

async function fixture() {
  const env = createTestEnv()
  const { db, call, rows } = env
  await db.insert("staffMembers", { identity: "manager", role: "manager", active: true })
  await db.insert("shops", { key: "default", currency: "USD", name: "Demo", shippingMinor: 0n })
  const customerId = await db.insert("customers", { identity: "buyer" })
  const walletId = await db.insert("wallets", {
    customerId,
    currency: "USD",
    balanceMinor: 0n,
    heldMinor: 0n,
    sequence: 0n,
  })
  await call("buyer", "payments.topUp", { amountMinor, requestKey: "fund" })
  const notice = {
    operationKey: rows("walletTopUps")[0].requestKey,
    provider: "manual",
    currency: "USD",
    kind: "topUp",
    status: "succeeded",
    amountMinor,
    externalId: "receipt",
  }
  return { ...env, customerId, walletId, notice }
}

test("wallet journal mirrors exact credits, linked refunds and independent manual holds", async () => {
  const { call, db, component, rows, customerId, walletId, notice } = await fixture()
  await call("manager", "payments.resolve", notice)
  await call("manager", "payments.resolve", notice)
  const { holdId } = await call("manager", "service.freeze", {
    customerId,
    amountMinor: 1n,
    requestKey: "freeze",
    reason: "Review",
  })
  const cartId = await db.insert("carts", { customerId, status: "converted" })
  const totalMinor = amountMinor - 1n
  const orderId = await db.insert("orders", {
    customerId,
    cartId,
    currency: "USD",
    totalMinor,
    status: "open",
    revision: 1n,
    expiresAt: Date.now() + 60000,
  })
  const amountItemId = await db.insert("orderAmountItems", {
    orderId,
    kind: "shipping",
    netMinor: totalMinor,
    reservedMinor: 0n,
    refundedMinor: 0n,
  })
  const pay = { orderId, walletMinor: totalMinor, requestKey: "pay" }
  await call("buyer", "payments.pay", pay)
  await call("buyer", "payments.pay", pay)
  const account = () => component("credits", "accounts")[0]
  assert.equal(account().ownerId, walletId)
  assert.equal(account().available, 0n)
  assert.equal(account().reserved, 1n)
  await call("manager", "service.release", {
    customerId,
    holdId,
    requestKey: "clear",
    reason: "Clear",
  })
  const args = {
    orderId,
    reason: "Correction",
    requestKey: "refund",
    lines: [{ amountItemId, amountMinor: totalMinor }],
  }
  await call("manager", "service.refund", args)
  await call("manager", "service.refund", args)
  const ledger = component("credits", "ledger")
  assert.deepEqual(
    ledger.map((row) => row.type),
    ["grant", "reserve", "reserve", "capture", "release", "refund"],
  )
  assert.equal(ledger[3].reservationId, ledger[2].reservationId)
  assert.equal(ledger[4].reservationId, ledger[1].reservationId)
  assert.equal(ledger[3].referenceId, rows("walletEntries")[1].transactionId)
  assert.equal(ledger[5].relatedEntryId, ledger[3]._id)
  assert.equal(account().available, amountMinor)
  assert.equal(account().reserved, 0n)
  assert.equal(rows("wallets")[0].balanceMinor, amountMinor)
  assert.equal(rows("wallets")[0].sequence, 3n)
})

test("credit write failure rolls back both ledgers and allows a retry", async () => {
  const { call, rows, failNext, component, notice } = await fixture()
  failNext("credits", "ledger", "insert")
  await assert.rejects(call("manager", "payments.resolve", notice), /Injected failure/)
  assert.equal(rows("walletTopUps")[0].status, "pending")
  assert.equal(rows("walletEntries").length, 0)
  assert.equal(component("credits", "accounts").length, 0)
  await call("manager", "payments.resolve", notice)
  assert.equal(rows("wallets")[0].balanceMinor, amountMinor)
})

test("a wallet with unmatched funds cannot silently create credits", async () => {
  const { call, rows, db, walletId, notice } = await fixture()
  await db.patch("wallets", walletId, { balanceMinor: 1n })
  await assert.rejects(call("manager", "payments.resolve", notice), /Wallet ledger mismatch/)
  assert.equal(rows("walletTopUps")[0].status, "pending")
})
