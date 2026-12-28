import assert from "node:assert/strict"
import test from "node:test"
import { prepareMedia, uploadedMedia, saveProduct } from "../arcubase/admin.js"
import { createTestEnv } from "./harness.js"

const file = { contentType: "image/webp", size: 42 }
const storageId = "_storage_1"
const url = "/media/products/item.webp"

async function setup() {
  const env = createTestEnv()
  await env.call("admin", "admin.initialize", {
    identity: "manager",
    name: "Shop",
    currency: "USD",
  })
  return env
}

test("fulfillment staff cannot prepare or resolve product uploads", async () => {
  const { call } = await setup()
  await call("manager", "admin.setStaff", { identity: "picker", role: "fulfillment", active: true })
  await assert.rejects(call("picker", "admin.prepareMedia", file), /Staff access denied/)
  await assert.rejects(call("picker", "admin.uploadedMedia", { storageId }), /Staff access denied/)
})

test("managers prepare product uploads and resolve only reference-counted product media", async () => {
  const { db } = await setup()
  const metadata = { path: "products/item.webp", deletionPolicy: { type: "reference" } }
  const context = () => ({
    db,
    auth: { getUserIdentity: async () => ({ tokenIdentifier: "manager" }) },
    getPublicStorage(name: string) {
      assert.equal(name, "media")
      return {
        createUpload(args: typeof file & { path: string }) {
          assert.match(args.path, /^products\/[^/]+\.webp$/)
          assert.deepEqual(args, { ...file, path: args.path })
          return { url: "/upload" }
        },
        getMetadata(id: string) {
          assert.equal(id, storageId)
          return metadata
        },
        getPublicUrl: () => url,
      }
    },
  })
  assert.deepEqual(await prepareMedia.invokeMutation(context, file), { url: "/upload" })
  const resolve = () => uploadedMedia.invokeMutation(context, { storageId })
  assert.equal(await resolve(), url)
  metadata.path = "other/item.webp"
  await assert.rejects(resolve(), /Configure reference counting/)
  metadata.path = "products/item.webp"
  metadata.deletionPolicy.type = "manual"
  await assert.rejects(resolve(), /Configure reference counting/)
})

test("product saves validate the public URL and reference each storage ID once per product", async () => {
  const { db, rows, invokeComponent } = await setup()
  const refs: string[] = []
  const context = () => ({
    runMutation: invokeComponent,
    db,
    auth: { getUserIdentity: async () => ({ tokenIdentifier: "manager" }) },
    getPublicStorage(name: string) {
      assert.equal(name, "media")
      return {
        getPublicUrl: (id: string) => (id === storageId ? url : null),
        addRef: (id: string) => refs.push("+" + id),
        removeRef: (id: string) => refs.push("-" + id),
      }
    },
  })
  const image = { storageId, url, kind: "image", alt: "Item" }
  const save = (media: (typeof image)[]) =>
    saveProduct.invokeMutation(context, {
      productId: rows("products")[0]?._id,
      title: "Item",
      description: "",
      status: "draft",
      details: { media },
      collectionIds: [],
      options: [],
      variants: [
        {
          variantId: rows("productVariants")[0]?._id,
          sku: "ITEM",
          active: true,
          priceMinor: 100n,
          stock: [],
          selectedOptions: [],
        },
      ],
    })
  await assert.rejects(save([{ ...image, url: "/other.webp" }]), /Invalid uploaded media/)
  assert.equal(rows("products").length, 0)
  assert.deepEqual(refs, [])
  await save([image, image])
  assert.deepEqual(refs, ["+" + storageId])
  await save([image])
  assert.deepEqual(refs, ["+" + storageId])
  await save([])
  assert.deepEqual(refs, ["+" + storageId, "-" + storageId])
})
