import test from "node:test"
import assert from "node:assert/strict"
import { createDemo } from "./demo.js"
import { createTestEnv } from "./harness.js"

test("editing a product updates the catalog and leaves existing order lines unchanged", async () => {
  const call = await createDemo()
  const before = await call("admin.snapshot", {})
  const productId = before.products[0]._id
  const variantId = before.productVariants[0]._id
  await assert.rejects(
    call("admin.updateProduct", { productId, imageUrls: ["/products/2.svg"], prices: [] }),
    /structured media/,
  )
  await call("admin.updateProduct", {
    productId,
    title: " New teapot ",
    description: "Glazed ceramic",
    status: "draft",
    prices: [{ variantId, priceMinor: 4200n }],
  })
  const after = await call("admin.snapshot", {})
  assert.deepEqual(after.products[0], {
    ...before.products[0],
    title: "New teapot",
    description: "Glazed ceramic",
    status: "draft",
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

test("simple product writes validate every image URL", async () => {
  const { call } = createTestEnv()
  await call("admin", "admin.initialize", { identity: "manager", name: "Store", currency: "USD" })
  const product = { title: "Lamp", sku: "LAMP", priceMinor: 80n }
  const imageUrl = "javascript:alert(1)"
  await assert.rejects(call("manager", "admin.createProduct", { ...product, imageUrl }), /Invalid media URL/)
  const { productId } = await call("manager", "admin.createProduct", { ...product, imageUrl: "/front.png" })
  await assert.rejects(
    call("manager", "admin.updateProduct", { productId, prices: [], imageUrls: ["/front.png", imageUrl] }),
    /Invalid media URL/,
  )
})

test("simple edits preserve structured media and keep prices below compare-at prices", async () => {
  const { call, rows } = createTestEnv()
  await call("admin", "admin.initialize", { identity: "manager", name: "Store", currency: "USD" })
  const { productId, variantId } = await call("manager", "admin.saveProduct", {
    title: "Lamp", handle: "lamp", description: "", status: "active", options: [], collectionIds: [],
    details: { media: [{ kind: "image", url: "/front.png", alt: "Front" }] },
    variants: [{ sku: "LAMP", active: true, selectedOptions: [], priceMinor: 80n, compareAtMinor: 100n, stock: [] }],
  })
  const edit = (priceMinor: bigint, imageUrls?: string[]) =>
    call("manager", "admin.updateProduct", { productId, prices: [{ variantId, priceMinor }], imageUrls })
  await assert.rejects(edit(90n, ["/back.png"]), /media/)
  for (const price of [100n, 120n]) await assert.rejects(edit(price), /Invalid variant/)
  assert.deepEqual(rows("products")[0].imageUrls, ["/front.png"])
  assert.equal(rows("productVariants")[0].priceMinor, 80n)
  await edit(99n)
  assert.equal(rows("productVariants")[0].priceMinor, 99n)
})
