import test from "node:test"
import assert from "node:assert/strict"
import { createDemo } from "./demo.js"
import { createTestEnv } from "./harness.js"

test("editing a product updates the catalog and leaves existing order lines unchanged", async () => {
  const call = await createDemo()
  const before = await call("admin.snapshot", {})
  const productId = before.products[0]._id
  const variantId = before.productVariants[0]._id
  await call("admin.updateProduct", {
    productId,
    title: " New lamp ",
    description: "Brass base",
    status: "draft",
    imageUrls: ["/products/2.svg"],
    prices: [{ variantId, priceMinor: 4200n }],
  })
  const after = await call("admin.snapshot", {})
  assert.deepEqual(after.products[0], {
    ...before.products[0],
    title: "New lamp",
    description: "Brass base",
    status: "draft",
    imageUrls: ["/products/2.svg"],
  })
  assert.equal(after.productVariants[0].priceMinor, 4200n)
  assert.deepEqual(after.orderLines, before.orderLines)
  assert.deepEqual(after.inventoryLevels, before.inventoryLevels)
})

test("product edits require a manager and positive prices for the product's own variants", async () => {
  const { call, rows } = createTestEnv()
  await call("admin", "admin.initialize", { identity: "manager", name: "Store", currency: "USD" })
  await call("manager", "admin.setStaff", { identity: "picker", role: "fulfillment", active: true })
  const create = (sku: string) =>
    call("manager", "admin.createProduct", { title: sku, sku, priceMinor: 100n })
  const { productId, variantId } = await create("A")
  const other = await create("B")
  const edit = {
    productId,
    title: "New",
    description: "",
    status: "active",
    imageUrls: [],
    prices: [],
  }
  await assert.rejects(call("picker", "admin.updateProduct", edit), /Staff access denied/)
  await assert.rejects(
    call("manager", "admin.updateProduct", { ...edit, title: " " }),
    /Invalid product/,
  )
  for (const price of [
    { variantId, priceMinor: 0n },
    { variantId: other.variantId, priceMinor: 200n },
  ])
    await assert.rejects(
      call("manager", "admin.updateProduct", { ...edit, prices: [price] }),
      /Invalid variant/,
    )
  const changed = { variantId, priceMinor: 200n }
  for (const variant of [variantId, other.variantId]) {
    await assert.rejects(
      call("manager", "admin.updateProduct", {
        ...edit,
        prices: [changed, { variantId: variant, priceMinor: 300n }],
      }),
      /Invalid variant/,
    )
  }
  assert.equal(rows("productVariants")[0].priceMinor, 100n)
  assert.equal(rows("products")[0].title, "A")
  assert.equal(rows("productVariants")[1].priceMinor, 100n)
})

test("a price-only edit cannot republish a product changed in another tab", async () => {
  const call = await createDemo()
  const before = await call("admin.snapshot", {})
  const productId = before.products[0]._id
  const variantId = before.productVariants[0]._id
  await call("admin.setProductStatus", { productId, status: "draft" })
  await call("admin.updateProduct", { productId, prices: [{ variantId, priceMinor: 5000n }] })
  const after = await call("admin.snapshot", {})
  assert.equal(after.products[0].status, "draft")
  assert.equal(after.productVariants[0].priceMinor, 5000n)
})
