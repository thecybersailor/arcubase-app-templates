import assert from "node:assert/strict"
import test from "node:test"
import { createTestEnv } from "./harness.js"

async function setup() {
  const env = createTestEnv()
  const { call } = env
  await call("admin", "admin.initialize", { identity: "owner", name: "Shop", currency: "USD" })
  await call("owner", "admin.setStaff", {
    identity: "worker",
    role: "fulfillment",
    active: true,
  })
  const locationId = await call("owner", "admin.createLocation", { code: "A", name: "Depot" })
  const run = (name: string, args = {}) => call("owner", "imports." + name, args)
  async function product(sku: string) {
    return call("owner", "admin.saveProduct", {
      title: sku,
      description: "",
      collectionIds: [],
      options: [],
      status: "active",
      variants: [
        {
          sku,
          active: true,
          selectedOptions: [],
          priceMinor: 125n,
          stock: [{ locationId, onHand: 4n }],
        },
      ],
    })
  }
  async function prepare(kind: string, rows: object[]) {
    return run("prepare", { kind, rows })
  }
  async function process(taskId: string) {
    await run("confirm", { taskId })
    while (await run("step", { taskId })) {
      /* Continue one transaction at a time. */
    }
  }
  const task = async (taskId: string) =>
    (await call("owner", "admin.snapshot")).imports.find(
      (t: { taskId: string }) => t.taskId === taskId,
    )
  return { ...env, product, run, prepare, process, task, locationId }
}

test("only managers can approve price-free imports, which never overwrite existing products", async () => {
  const { call, product, prepare, run, process, rows, task } = await setup()
  await product("OLD")
  const input = [
    { sku: "new", title: "New" },
    { sku: "OLD", title: "Changed" },
  ]
  await assert.rejects(call("worker", "imports.prepare", { kind: "products", rows: input }))
  await assert.rejects(prepare("products", [{ ...input[0], priceMinor: "125" }]))
  const taskId = await prepare("products", input)
  assert.equal(rows("products").length, 1)
  await assert.rejects(call("worker", "imports.confirm", { taskId }))
  await assert.rejects(run("step", { taskId }))
  await process(taskId)
  assert.equal((await task(taskId)).failedCount, 1)
  assert.equal(rows("products")[0].title, "OLD")
  const draft = rows("products")[1]
  assert.equal(draft.status, "draft")
  assert.equal(rows("productVariants")[1].priceMinor, 0n)
  for (const name of ["updateProduct", "setProductStatus"]) {
    await assert.rejects(
      call("owner", "admin." + name, {
        productId: draft._id,
        status: "active",
        ...(name === "updateProduct" ? { prices: [] } : {}),
      }),
    )
  }
  const retry = await run("retry", { taskId })
  assert.equal((await task(retry)).totalCount, 1)
})

test("stock counts use the prepared baseline, retain completed items and permit cancellation", async () => {
  const { call, product, run, prepare, rows, task, locationId } = await setup()
  await product("ONE")
  const { variantId } = await product("TWO")
  const counts = ["ONE", "TWO"].map((sku) => ({ sku, location: "A", onHand: "8" }))
  const taskId = await prepare("stock", counts)
  await run("confirm", { taskId })
  assert.equal(await run("step", { taskId }), true)
  await call("owner", "admin.setStock", {
    variantId,
    locationId,
    expectedOnHand: 4n,
    onHand: 5n,
  })
  assert.equal(await run("step", { taskId }), false)
  assert.deepEqual(
    rows("inventoryLevels").map((r) => r.onHand),
    [8n, 5n],
  )
  assert.equal((await task(taskId)).failedCount, 1)
  const retry = await run("retry", { taskId })
  await run("cancel", { taskId: retry })
  assert.equal(await run("step", { taskId: retry }), false)
  assert.equal((await task(retry)).status, "cancelled")
})

test("external order groups reserve stock once, roll back failed carts and retry only failed groups", async () => {
  const { product, prepare, process, rows, run, task, call, locationId } = await setup()
  const { variantId } = await product("ONE")
  await product("TWO")
  const row = {
    externalId: "X",
    recipient: "Buyer",
    email: "buyer@example.com",
    phone: "555",
    countryCode: "US",
    city: "Tacoma",
    line1: "1 Pine",
    sku: "ONE",
    quantity: "2",
  }
  const taskId = await prepare("orders", [
    row,
    { ...row, externalId: "Y", quantity: "3" },
    { ...row, sku: "TWO" },
  ])
  await process(taskId)
  assert.equal(rows("carts").length, 1)
  assert.equal(rows("carts")[0].guestDigest, undefined)
  assert.equal(rows("orders").length, 1)
  assert.equal(rows("orderLines").length, 2)
  assert.equal(rows("orders")[0].itemsMinor, 500n)
  assert.equal(rows("payments")[0].status, "pending")
  assert.equal(rows("orderTransactions")[0].provider, "manual")
  assert.equal(rows("fulfillmentOrders")[0].status, "held")
  assert.deepEqual(
    rows("inventoryLevels").map((r) => r.committed),
    [2n, 2n],
  )
  assert.equal((await task(taskId)).failedCount, 1)
  await process(await prepare("stock", [{ sku: "ONE", location: "A", onHand: "1" }]))
  assert.equal(rows("inventoryLevels")[0].onHand, 4n)
  await call("owner", "admin.setStock", {
    variantId,
    locationId,
    expectedOnHand: 4n,
    onHand: 6n,
  })
  const retry = await run("retry", { taskId })
  await process(retry)
  assert.equal((await task(retry)).succeededCount, 1)
  await process(await prepare("orders", [row]))
  assert.equal(rows("orders").length, 2)
  assert.equal(rows("inventoryLevels")[0].committed, 5n)
})

test("a failed checkpoint rolls back the business write and leaves the task resumable", async () => {
  const { failNext, prepare, run, rows, task } = await setup()
  const taskId = await prepare("products", [{ sku: "ABC", title: "First" }])
  await run("confirm", { taskId })
  failNext("batches", "items", "patch")
  await assert.rejects(run("step", { taskId }), /Injected failure/)
  assert.equal(rows("products").length, 0)
  assert.equal((await task(taskId)).succeededCount, 0)
  assert.equal(await run("step", { taskId }), false)
  assert.equal(rows("products").length, 1)
  assert.equal((await task(taskId)).succeededCount, 1)
})

test("mixed addresses and duplicate counts cannot be confirmed", async () => {
  const { product, prepare } = await setup()
  await product("ONE")
  const count = { sku: "ONE", location: "A", onHand: "4" }
  await assert.rejects(
    prepare("stock", [count, { ...count, sku: "one" }]),
    /Duplicate import row/,
  )
  await assert.rejects(
    prepare("stock", [{ ...count, onHand: "-1" }]),
    /Invalid import quantity/,
  )
  const row = {
    externalId: "X",
    recipient: "Buyer",
    email: "buyer@example.com",
    phone: "555",
    countryCode: "US",
    city: "Tacoma",
    line1: "1 Pine",
    sku: "ONE",
    quantity: "2",
  }
  await assert.rejects(
    prepare("orders", [row, { ...row, sku: "TWO", city: "Portland" }]),
    /Inconsistent order details/,
  )
})

test("import history keeps all unfinished tasks and the latest 20 finished tasks", async (t) => {
  const { call, prepare, run } = await setup()
  let now = Date.now()
  t.mock.method(Date, "now", () => ++now)
  const batch = () => prepare("products", [
    { sku: "ONE", title: "One" },
    { sku: "TWO", title: "Two" },
  ])
  const prepared = await batch()
  const queued = await batch()
  await run("confirm", { taskId: queued })
  const running = await batch()
  await run("confirm", { taskId: running })
  await run("step", { taskId: running })
  const history = []
  for (let i = 0; i < 51; i++) {
    const taskId = await batch()
    await run("cancel", { taskId })
    history.unshift(taskId)
  }
  const newest = await batch()
  const { imports } = await call("owner", "admin.snapshot")
  assert.deepEqual(
    imports.map((task: { taskId: string }) => task.taskId),
    [newest, ...history.slice(0, 20), running, queued, prepared],
  )
})
