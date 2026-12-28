import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

test("managers can maintain isolated tag dictionaries and ordered assignments", async () => {
  const { db, call, component } = createTestEnv()
  await call("admin", "admin.initialize", { identity: "manager", name: "Store", currency: "USD" })
  await call("manager", "admin.setStaff", { identity: "picker", role: "fulfillment", active: true })
  const snapshot = () => call("manager", "admin.snapshot")
  for (const system of ["orders", "customers", "tickets", "products"]) {
    const table = system === "tickets" ? "supportTickets" : system
    const ids = [await db.insert(table, {}), await db.insert(table, {})]
    const name = "VIP"
    const create = { system, name }
    await assert.rejects(call("picker", "labels.create", create), /Staff access denied/)
    const id = await call("manager", "labels.create", create)
    const assign = { system, ids, mode: "add", tags: [name, "Lead", name] }
    await assert.rejects(call("picker", "labels.assign", assign), /Staff access denied/)
    await assert.rejects(call("manager", "labels.assign", { ...assign, ids: [...ids, "missing"] }))
    await call("manager", "labels.assign", assign)
    if (system !== "products") assert.deepEqual((await snapshot())[table][0].tags, ["VIP", "Lead"])
    assert.deepEqual((await snapshot()).tagSystems[system][1], { id, name, usageCount: 2 })
  }
  const system = "orders"
  const { id } = (await snapshot()).tagSystems.orders[1]
  const ids = (await snapshot()).orders.map((row: { _id: string }) => row._id)
  await call("manager", "labels.assign", { system, ids, mode: "set", tags: ["Lead", "VIP"] })
  await call("manager", "labels.assign", {
    system,
    ids: ids.slice(1),
    mode: "remove",
    tags: ["Lead"],
  })
  await call("manager", "labels.rename", { system, id, name: "Priority" })
  const data = await snapshot()
  assert.deepEqual(data.orders[0].tags, ["Lead", "Priority"])
  assert.deepEqual(data.orders[1].tags, ["Priority"])
  assert.deepEqual(data.customers[0].tags, ["VIP", "Lead"])
  await call("manager", "labels.deleteTag", { system, id })
  assert.equal(component("tags", "links").filter((row) => row.system === system).length, 1)
  assert.equal((await call("picker", "admin.snapshot")).tagSystems, undefined)
})
