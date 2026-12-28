import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"
async function setup() {
  const env = createTestEnv()
  const admin = (name: string, args = {}) => env.call("manager", "admin." + name, args)
  await env.call("admin", "admin.initialize", {
    identity: "manager",
    currency: "USD",
    name: "Test",
  })
  await admin("setStaff", { identity: "picker", active: true, role: "fulfillment" })
  const locationId = await admin("createLocation", { code: "A", name: "North" })
  const { variantId } = await admin("createProduct", {
    title: "Tea",
    sku: "TEA",
    priceMinor: 100n,
    locationId,
    onHand: 4n,
  })
  return { ...env, admin, variantId, locationId }
}
test("stock and access changes record the merchant and exact values, never leak to fulfillment staff", async () => {
  const { admin, call, locationId, variantId, rows, failNext } = await setup()
  const change = { locationId, variantId, expectedOnHand: 4n, onHand: 9007199254740993n }
  await admin("setStock", change)
  const audit = (await admin("snapshot")).audit
  const entry = audit.find(
    (e: any) => e.action === "inventory.adjusted" && e.details.before === "4",
  )
  assert.equal(entry.actorId, rows("staffMembers")[0]._id)
  assert.equal(entry.details.after, "9007199254740993")
  assert.ok(audit.some((e: any) => e.action === "staff.changed"))
  assert.equal((await call("picker", "admin.snapshot")).audit.length, 0)
  failNext("auditlog", "entries", "insert")
  await assert.rejects(
    admin("setStock", { ...change, expectedOnHand: change.onHand, onHand: 1n }),
    /Injected failure/,
  )
  assert.equal(rows("inventoryLevels")[0].onHand, change.onHand)
})

test("personal inbox uses staff identity, keeps ticket notifications away from warehouse staff and marks only the recipient's copy", async () => {
  const { admin, call, db } = await setup()
  await admin("setStaff", { identity: "second", active: true, role: "manager" })
  await db.insert("customers", { identity: "buyer" })
  const ticketId = await call("buyer", "storefront.openTicket", {
    subject: "Private subject",
    body: "Customer question",
  })
  const state = await admin("snapshot")
  assert.equal(state.inbox.unreadCount, 1)
  const [item] = state.inbox.messages
  assert.equal(item.target.targetId, ticketId)
  const args = { messageId: item.messageId, seenVersion: item.messageVersion }
  await assert.rejects(call("picker", "notifications.read", args))
  await call("manager", "notifications.read", args)
  assert.equal((await admin("snapshot")).inbox.unreadCount, 0)
  assert.equal((await call("second", "admin.snapshot")).inbox.unreadCount, 1)
  await admin("setStaff", { identity: "second", active: true, role: "fulfillment" })
  assert.equal((await call("second", "admin.snapshot")).inbox.messages.length, 0)
  await assert.rejects(call("second", "notifications.read", args))
})

test("fulfillment order projections exclude loyalty, discounts and spend", async () => {
  const { admin, call, db } = await setup()
  const orderId = await db.insert("orders", {
    status: "open",
    spendMinor: 3456n,
    pointsMinor: 100n,
    pointsSpent: 100n,
    pointsEarned: 15n,
    pointsReturned: 1n,
    earnPerUnit: 1n,
    couponId: "coupon",
    totalMinor: 3456n,
  })
  await db.insert("fulfillmentOrders", { orderId, status: "open" })
  assert.equal((await admin("snapshot")).orders[0].spendMinor, 3456n)
  const [order] = (await call("picker", "admin.snapshot")).orders
  assert.equal(order.totalMinor, 0n)
  for (const field of [
    "spendMinor",
    "pointsMinor",
    "pointsSpent",
    "pointsEarned",
    "pointsReturned",
    "earnPerUnit",
    "couponId",
  ])
    assert.equal(order[field], undefined, field)
})

test("failed product tag writes roll back the complete assignment and dictionary", async () => {
  const { admin, call, rows, failNext } = await setup()
  const args = { system: "products", ids: [rows("products")[0]._id], mode: "set" }
  await call("manager", "labels.assign", { ...args, tags: ["Tea"] })
  failNext("tags", "links", "insert")
  await assert.rejects(
    call("manager", "labels.assign", { ...args, tags: ["Sale"] }),
    /Injected failure/,
  )
  const snapshot = await admin("snapshot")
  assert.deepEqual(
    snapshot.tagSystems.products.map((entry: any) => entry.name),
    ["Tea"],
  )
  assert.deepEqual(snapshot.products[0].details.tags, ["Tea"])
  assert.equal(Object.hasOwn(rows("products")[0].details ?? {}, "tags"), false)
})
