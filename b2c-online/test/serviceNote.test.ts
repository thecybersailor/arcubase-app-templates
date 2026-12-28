import { components } from "../arcubase/_generated/api.js"
import { test } from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

async function fixture() {
  const env = createTestEnv()
  const { db } = env
  await db.insert("staffMembers", { identity: "manager", role: "manager", active: true })
  const customerId = await db.insert("customers", { identity: "buyer" })
  await db.insert("customers", { identity: "other" })
  const ownerId = await db.insert("wallets", {
    customerId,
    currency: "USD",
    balanceMinor: 500n,
    heldMinor: 0n,
    sequence: 0n,
  })
  await env.invokeComponent(components.credits.api.grant, {
    ownerId,
    currency: "USD",
    amount: 500n,
    idempotencyKey: "seed",
  })
  return { ...env, customerId }
}

test("wallet notes are private to the account and bound to the service request", async () => {
  const { call, customerId } = await fixture()
  const args = {
    customerId,
    requestKey: "freeze",
    amountMinor: 100n,
    reason: "internal review",
    publicNote: "Temporary hold",
  }
  const action = await call("manager", "service.freeze", args)
  assert.equal(action.publicNote, args.publicNote)
  assert.deepEqual(await call("manager", "service.freeze", args), action)
  await assert.rejects(
    call("manager", "service.freeze", { ...args, publicNote: "Changed" }),
    /Service request changed/,
  )
  await call("manager", "service.release", {
    customerId,
    requestKey: "release",
    holdId: action.holdId,
    reason: "private",
  })
  assert.deepEqual((await call("buyer", "storefront.account")).serviceNotes, [
    { _id: action._id, _creationTime: action._creationTime, publicNote: args.publicNote },
  ])
  assert.deepEqual((await call("other", "storefront.account")).serviceNotes, [])
})

test("only a public reply can attach a public action note to its order", async () => {
  const { call, db, rows, customerId } = await fixture()
  const cartId = await db.insert("carts", { customerId, status: "converted" })
  const orderId = await db.insert("orders", { customerId, cartId, status: "open", revision: 1n })
  const fulfillmentOrderId = await db.insert("fulfillmentOrders", { orderId, status: "held" })
  await db.insert("fulfillmentOrderLines", {
    fulfillmentOrderId,
    quantity: 1n,
    fulfilledQuantity: 0n,
    untracked: true,
  })
  const ticketId = await call("buyer", "storefront.openTicket", {
    orderId,
    subject: "Cancel",
    body: "Please cancel",
  })
  const publicNote = "Cancelled as requested"
  const reply = {
    ticketId,
    body: "Done",
    actions: [{ kind: "cancel", reason: "internal", publicNote }],
  }
  await assert.rejects(
    call("manager", "admin.reply", { ...reply, visibleToCustomer: false }),
    /public note/i,
  )
  await call("manager", "admin.reply", { ...reply, visibleToCustomer: true })
  const { _id, _creationTime } = rows("serviceActions")[0]
  assert.deepEqual((await call("buyer", "storefront.order", { orderId })).serviceNotes, [
    { _id, _creationTime, publicNote },
  ])
  assert.deepEqual((await call("buyer", "storefront.account")).serviceNotes, [])
  await assert.rejects(call("other", "storefront.order", { orderId }))
})
