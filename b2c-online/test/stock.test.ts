import assert from "node:assert/strict"
import test from "node:test"
import { createTestEnv } from "./harness.js"

async function setup() {
  const { call, rows, db } = createTestEnv()
  await call("admin", "admin.initialize", { identity: "manager", name: "Shop", currency: "USD" })
  const admin = (name: string, args = {}) => call("manager", "admin." + name, args)
  await admin("setStaff", { identity: "picker", role: "fulfillment", active: true })
  const locationId = await admin("createLocation", { code: "A", name: "Depot" })
  async function product(sku: string, rules?: object) {
    const { productId } = await admin("saveProduct", {
      title: sku,
      description: "",
      collectionIds: [],
      status: "active",
      options: [],
      variants: [
        {
          sku,
          active: true,
          selectedOptions: [],
          priceMinor: 100n,
          rules,
          stock: [{ locationId, onHand: 4n }],
        },
      ],
    })
    return {
      productId,
      variantId: rows("productVariants").find((v) => v.productId === productId)!._id,
    }
  }
  async function check(id: string, expected: bigint) {
    const catalog = await call(null, "storefront.catalog")
    assert.equal(catalog.variants.find((v: { _id: string }) => v._id === id).available, expected)
    for (const actor of ["manager", "picker"]) {
      const snapshot = await call(actor, "admin.snapshot")
      assert.equal(
        snapshot.availability.find((v: { variantId: string }) => v.variantId === id).available,
        expected,
        actor,
      )
    }
  }
  return { product, admin, call, check, db, locationId }
}

test("plain and empty bundle variants agree across stock changes, checkout and cancellation", async () => {
  const { product, check, admin, call, locationId } = await setup()
  await check((await product("Plain")).variantId, 4n)
  await check(
    (await product("Untracked", { tracked: false, bundle: [] })).variantId,
    9223372036854775807n,
  )
  const { variantId } = await product("Edited", { bundle: [] })
  await check(variantId, 4n)
  await admin("setStock", { variantId, locationId, expectedOnHand: 4n, onHand: 10n })
  await check(variantId, 10n)
  const buyer = (name: string, args = {}) => call("buyer", "storefront." + name, args)
  const email = "buyer@example.org"
  await buyer("register", { displayName: "Buyer", email })
  const cartId = await buyer("createCart")
  await buyer("setLine", { cartId, variantId, quantity: 2n })
  const address = {
    recipient: "A",
    phone: "555",
    countryCode: "US",
    city: "Tacoma",
    line1: "1 Pine",
  }
  const { cartVersion, confirmation } = await buyer("quote", { cartId, address })
  const orderId = await buyer("checkout", {
    cartId,
    address,
    cartVersion,
    confirmation,
    email,
    checkoutKey: "buy",
  })
  await check(variantId, 8n)
  await call("buyer", "payments.cancel", { orderId, requestKey: "cancel" })
  await check(variantId, 10n)
})

test("bundle availability requires active online components for every role", async () => {
  const { product, check, db, admin, locationId } = await setup()
  const part = await product("Part")
  const { variantId } = await product("Kit", {
    bundle: [{ variantId: part.variantId, quantity: 2n }],
  })
  await check(variantId, 2n)
  for (const changes of [
    { status: "archived" },
    { details: { channels: [{ name: "online", published: false }] } },
  ]) {
    await db.patch("products", part.productId, changes)
    await check(variantId, 0n)
    await db.patch("products", part.productId, { status: "active", details: undefined })
    await check(variantId, 2n)
  }
  await db.patch("productVariants", part.variantId, { active: false })
  await check(variantId, 0n)
  await db.patch("productVariants", part.variantId, { active: true })
  await admin("setStock", { variantId: part.variantId, locationId, expectedOnHand: 4n, onHand: 6n })
  await check(variantId, 3n)
})
