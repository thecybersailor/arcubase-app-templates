import assert from "node:assert/strict"
import test from "node:test"
import { createTestEnv } from "./harness.js"
async function setup() {
  const env = createTestEnv()
  const { call } = env
  const admin = (name: string, args: Record<string, unknown>) =>
    call("manager", "admin." + name, args)
  await call("admin", "admin.initialize", { identity: "manager", name: "Shop", currency: "USD" })
  const locationId = await admin("createLocation", { code: "A", name: "Depot" })
  const customerId = await call("alice", "storefront.register", {
    displayName: "A",
    email: "a@example.org",
  })
  await admin("saveCategory", {
    path: "Clothing / Shirts",
    definitions: [{ name: "GSM", group: "Fabric", kind: "number", unit: "g/m2" }],
  })
  const collectionId = await admin("createCollection", { title: "Summer", productIds: [] })
  const variants = ["Red", "Blue"].map((value, i) => ({
    sku: "SH-" + i,
    active: true,
    selectedOptions: [
      { name: "Color", value },
      { name: "Size", value: "M" },
    ],
    priceMinor: 2000n,
    compareAtMinor: 3000n,
    barcode: "123" + i,
    stock: [{ locationId, onHand: 5n }],
    privateTerms: { costMinor: 988n, customerPrices: [{ customerId, priceMinor: 1777n }] },
  }))
  const details = {
    category: "Clothing / Shirts",
    parameters: [{ name: "GSM", value: "180" }],
    media: [
      { url: "/a.png", alt: "A", kind: "image" },
      { url: "/b.png", alt: "B", kind: "image", option: "Color", value: "Blue" },
    ],
  }
  const product = {
    title: "Shirt",
    handle: "shirt",
    status: "active",
    details,
    description: "Text",
    collectionIds: [collectionId],
    options: [
      { name: "Color", values: ["Red", "Blue"] },
      { name: "Size", values: ["S", "M"] },
    ],
    variants,
  }
  return { ...env, admin, product }
}
test("matrix, categories, publication, customer pricing and favorites respect ownership", async () => {
  const { call, admin, product, rows } = await setup()
  const { productId } = await admin("saveProduct", product)
  const catalog = (who: string | null) => call(who, "storefront.catalog")
  const guest = await catalog(null)
  assert.equal(guest.variants.length, 2)
  assert.equal(guest.variants[0].available, 5n)
  assert.deepEqual(guest.products[0].imageUrls, ["/a.png", "/b.png"])
  assert.equal(guest.categories[0].definitions[0].unit, "g/m2")
  assert.equal(guest.members.length, 1)
  assert.equal("privateTerms" in guest.variants[0], false)
  assert.deepEqual(guest.variants[0].personalPrices, [])
  assert.equal((await catalog("alice")).variants[0].personalPrices[0].priceMinor, 1777n)
  await call("alice", "storefront.favorite", { productId, enabled: true })
  await call("alice", "storefront.favorite", { productId, enabled: true })
  assert.deepEqual((await catalog("alice")).favorites, [productId])
  assert.deepEqual((await catalog(null)).favorites, [])
  await admin("setStaff", { identity: "picker", role: "fulfillment", active: true })
  assert.equal((await call("picker", "admin.snapshot")).productVariants[0].privateTerms, undefined)
  await assert.rejects(call("picker", "admin.saveProduct", product), /Staff access denied/)
  const variants = product.variants.map((v, i) => ({
    ...v,
    variantId: rows("productVariants")[i]._id,
    stock: [],
  }))
  await admin("saveProduct", {
    ...product,
    variants,
    productId,
    collectionIds: [],
    details: { ...product.details, channels: [{ name: "online", published: false }] },
  })
  assert.equal((await catalog(null)).products.length, 0)
  assert.equal(rows("collectionProducts").length, 0)
})
test("invalid media, conflicting combinations and invalid numeric attributes roll back", async () => {
  const { admin, product, rows } = await setup()
  for (const patch of [
    {
      details: {
        ...product.details,
        media: [{ kind: "image", url: "javascript:alert(1)", alt: "" }],
      },
    },
    {
      variants: [
        product.variants[0],
        { ...product.variants[1], selectedOptions: product.variants[0].selectedOptions },
      ],
    },
    { details: { ...product.details, parameters: [{ name: "GSM", value: "bad" }] } },
  ]) {
    await assert.rejects(admin("saveProduct", { ...product, ...patch }))
  }
  assert.equal(rows("products").length, 0)
})
test("channel listing feed excludes costs and rejects stale synchronization receipts", async () => {
  const { admin, product, call, rows } = await setup()
  const name = "Outlet"
  const { productId } = await admin("saveProduct", {
    ...product,
    details: { ...product.details, channels: [{ name, published: true }] },
  })
  const read = () => admin("channelListings", { name })
  const [listing] = await read()
  assert.equal(listing.published, true)
  assert.equal(listing.variants.length, 2)
  assert.ok(!("privateTerms" in listing.variants[0]))
  await assert.rejects(call(null, "admin.channelListings", { name }), /Sign in/)
  const args = { name, productId, revision: listing.revision, externalId: "REF-102" }
  await admin("recordChannelSync", args)
  assert.equal((await read())[0].externalId, args.externalId)
  await admin("setProductStatus", { productId, status: "draft" })
  const [changed] = await read()
  assert.equal(changed.published, false)
  await assert.rejects(admin("recordChannelSync", args), /Listing changed/)
  await admin("recordChannelSync", {
    ...args,
    revision: changed.revision,
    error: "Channel offline",
  })
  assert.equal(rows("products")[0].details?.channels?.[0].error, "Channel offline")
})
test("shared content edits propagate to linked published products and channels only", async () => {
  const { admin, call, product, rows } = await setup()
  const record = {
    title: "Sizing",
    content: "S to XL",
    translations: [{ locale: "zh", title: "Sizes", content: "S - XL" }],
  }
  const contentId = await admin("saveContent", record)
  await admin("saveContent", { title: "Unused", content: "Private draft" })
  const details = {
    ...product.details,
    channels: [{ name: "outlet", published: true }],
    sharedContent: [{ contentId, placement: "sizeGuide" }],
  }
  await admin("saveProduct", { ...product, details })
  await admin("saveProduct", {
    ...product,
    handle: "other",
    details,
    variants: product.variants.map((v) => ({ ...v, sku: "NEW-" + v.sku })),
  })
  const listings = () => admin("channelListings", { name: "outlet" })
  const before = await listings()
  assert.equal(before.length, 2)
  await admin("saveContent", { ...record, contentId, content: "Updated" })
  const result = await call(null, "storefront.catalog")
  assert.equal(result.sharedContents.length, 1)
  assert.equal(result.sharedContents[0].content, "Updated")
  assert.equal(result.sharedContents[0].translations[0].locale, "zh")
  assert.equal(
    result.products.filter((p: any) => p.details.sharedContent[0].contentId === contentId).length,
    2,
  )
  assert.notEqual((await listings())[0].revision, before[0].revision)
  await assert.rejects(admin("deleteContent", { contentId }), /in use/)
  await assert.rejects(call("alice", "admin.saveContent", record), /Staff access denied/)
  await assert.rejects(
    admin("saveProduct", {
      ...product,
      handle: "invalid",
      details: {
        ...details,
        sharedContent: [{ contentId: "sharedContents_unknown", placement: "section" }],
      },
    }),
    /Unknown shared content/,
  )
  const spare = rows("sharedContents")[1]._id
  await admin("deleteContent", { contentId: spare })
  assert.equal(rows("sharedContents").length, 1)
})
test("public product uploads reject anonymous and unsupported media", async () => {
  const { call } = await setup()
  const file = { contentType: "image/webp", size: 44000 }
  await assert.rejects(call(null, "admin.prepareMedia", file), /Sign in/)
  await assert.rejects(
    call("manager", "admin.prepareMedia", { ...file, contentType: "image/svg+xml" }),
    /Invalid media/,
  )
})

test("product edits preserve external channel receipts and cannot fabricate sync results", async () => {
  const { admin, product, rows } = await setup()
  const name = "Outlet"
  const details = { ...product.details, channels: [{ name, published: true, error: "Invented" }] }
  const { productId } = await admin("saveProduct", { ...product, details })
  const [listing] = await admin("channelListings", { name })
  assert.equal(listing.error, undefined)
  await admin("recordChannelSync", {
    name,
    productId,
    revision: listing.revision,
    externalId: "EX-10",
    error: "Provider rejected update",
  })
  const variants = product.variants.map((v) => ({
    ...v,
    variantId: rows("productVariants").find((item) => item.sku === v.sku)!._id,
    stock: [],
  }))
  await admin("saveProduct", { ...product, productId, details, variants, title: "Edited item" })
  const [current] = await admin("channelListings", { name })
  assert.equal(current.error, "Provider rejected update")
  assert.equal(current.externalId, "EX-10")
})
