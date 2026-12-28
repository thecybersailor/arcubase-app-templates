import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

async function fixture() {
  const env = createTestEnv()
  const manage = (method: string, args = {}) => env.call("manager", "admin." + method, args)
  await env.call("admin", "admin.initialize", {
    identity: "manager",
    name: "Store",
    currency: "USD",
  })
  await manage("setStaff", { identity: "picker", role: "fulfillment", active: true })
  const deny = (method: string, args = {}) =>
    assert.rejects(env.call("picker", "admin." + method, args), /Staff access denied/)
  return { ...env, manage, deny }
}

test("outstanding work and variant terms block location deactivation", async () => {
  const { manage, deny, db, rows } = await fixture()
  const locationId = await manage("createLocation", { code: "A", name: "Store" })
  const update = { locationId, name: "Depot", priority: 3n, active: false }
  await deny("updateLocation", update)
  await assert.rejects(manage("updateLocation", { ...update, priority: -1n }))
  const { variantId } = await manage("createProduct", {
    locationId,
    title: "Tea",
    sku: "T",
    priceMinor: 1n,
    onHand: 3n,
  })
  const task = await db.insert("fulfillmentOrders", { locationId, status: "held" })
  for (const status of ["held", "open"]) {
    await db.patch("fulfillmentOrders", task, { status })
    await assert.rejects(manage("updateLocation", update), /fulfillment/)
  }
  await db.patch("fulfillmentOrders", task, { status: "closed" })
  const level = rows("inventoryLevels")[0]._id
  for (const key of ["committed", "backordered"]) {
    await db.patch("inventoryLevels", level, { [key]: 1n })
    await assert.rejects(manage("updateLocation", update), /inventory/)
    await db.patch("inventoryLevels", level, { [key]: 0n })
  }
  for (const terms of [
    { rules: { offers: [{ locationId, priceMinor: 2n }] } },
    { rules: { routes: [{ locationId }] } },
    { privateTerms: { customerPrices: [{ locationId }] } },
  ]) {
    await db.patch("productVariants", variantId, { rules: undefined, ...terms })
    await assert.rejects(manage("updateLocation", update), /variant/)
  }
  assert.equal(rows("locations")[0].active, true)
  await db.patch("productVariants", variantId, { privateTerms: undefined })
  await manage("updateLocation", update)
  assert.equal(rows("locations")[0].active, false)
  await manage("updateLocation", { ...update, active: true })
  const location = rows("locations")[0]
  assert.deepEqual([location.name, location.priority, location.active], ["Depot", 3n, true])
})

test("collection publication and ordered membership change together", async () => {
  const { manage, deny, rows } = await fixture()
  const product = async (sku: string) =>
    (await manage("createProduct", { title: sku, sku, priceMinor: 1n })).productId
  const a = await product("A"),
    b = await product("B"),
    c = await product("C")
  const collectionId = await manage("createCollection", { title: "Tea", productIds: [a, b] })
  const update = { collectionId, title: "New", published: false, productIds: [b, c, a] }
  await deny("updateCollection", update)
  await assert.rejects(manage("updateCollection", { ...update, productIds: [a, a] }))
  await assert.rejects(manage("updateCollection", { ...update, productIds: ["products_404"] }))
  await manage("updateCollection", update)
  assert.equal(rows("collections")[0].published, false)
  assert.equal(rows("collections")[0].title, "New")
  const ordered = () =>
    rows("collectionProducts")
      .sort((x, y) => Number(x.position - y.position))
      .map((m) => m.productId)
  assert.deepEqual(ordered(), [b, c, a])
  await manage("updateCollection", { ...update, published: true, productIds: [a] })
  assert.deepEqual(ordered(), [a])
  assert.equal(rows("collections")[0].published, true)
})

test("discount updates enforce the same amount constraints as creation", async () => {
  const { manage, deny, rows } = await fixture()
  const rule = { kind: "fixed", amountMinor: 5n }
  const discountId = await manage("createDiscount", { code: "TEA", rule })
  const update = { discountId, active: false, rule: { kind: "percentage", basisPoints: 500n } }
  await deny("updateDiscount", update)
  for (const invalid of [
    { ...rule, amountMinor: 0n },
    { ...update.rule, basisPoints: 10001n },
  ])
    await assert.rejects(manage("updateDiscount", { ...update, rule: invalid }))
  await manage("updateDiscount", update)
  assert.equal(rows("discounts")[0].active, false)
  assert.deepEqual(rows("discounts")[0].rule, update.rule)
  await manage("updateDiscount", { ...update, active: true })
  assert.equal(rows("discounts")[0].active, true)
})

test("closing a ticket twice blocks new replies until reopened", async () => {
  const { manage, deny, db, rows } = await fixture()
  const ticketId = await db.insert("supportTickets", {
    subject: "Tea",
    body: "Help",
    status: "open",
  })
  const close = { ticketId, status: "closed" }
  const reply = { ticketId, body: "Resolved", visibleToCustomer: true }
  await deny("setTicketStatus", close)
  await manage("setTicketStatus", close)
  await manage("setTicketStatus", close)
  await assert.rejects(manage("reply", reply), /Ticket closed/)
  await manage("setTicketStatus", { ticketId, status: "open" })
  await manage("reply", reply)
  assert.equal(rows("ticketReplies").length, 1)
})

test("staff stock reflects backorders and buildable sets without revealing prices", async () => {
  const { manage, db, rows, call } = await fixture()
  const locationId = await manage("createLocation", { code: "A", name: "Store" })
  const add = (sku: string) =>
    manage("createProduct", { locationId, title: sku, sku, priceMinor: 100n, onHand: 9n })
  const { variantId } = await add("PART")
  const set = await add("PAIR")
  await db.patch("inventoryLevels", rows("inventoryLevels")[0]._id, {
    committed: 2n,
    backordered: 2n,
  })
  await db.patch("productVariants", set.variantId, {
    rules: { bundle: [{ variantId, quantity: 2n }] },
  })
  for (const role of ["manager", "picker"]) {
    const snapshot = await call(role, "admin.snapshot", {})
    assert.deepEqual(snapshot.gatewayCodes, [])
    assert.deepEqual(snapshot.availability, [
      { variantId, locationId, available: 5n },
      { variantId: set.variantId, locationId, available: 2n },
    ])
    if (role === "picker") assert.equal(snapshot.productVariants[1].rules, undefined)
  }
})
test("collection handles never collide with the storefront all-products route", async () => {
  const { manage, rows } = await fixture()
  for (const title of [" All ", ".", ".."]) {
    await manage("createCollection", { title, productIds: [] })
  }
  const handles = rows("collections").map((c) => c.handle)
  assert.equal(new Set(handles).size, 3)
  assert.equal(
    handles.some((h) => [".", "..", "all"].includes(h)),
    false,
  )
})
