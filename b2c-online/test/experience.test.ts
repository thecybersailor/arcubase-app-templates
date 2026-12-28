import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

async function fixture() {
  const env = createTestEnv()
  const { call } = env
  await call("admin", "admin.initialize", { identity: "manager", name: "Shop", currency: "CNY" })
  for (const id of ["buyer", "other"])
    await call(id, "storefront.register", { displayName: id, email: id + "@example.org" })
  const buyer = (name: string, args = {}) => call("buyer", name, args)
  return { ...env, buyer }
}

test("only the owner can set a default address and deleting it promotes a remaining address", async () => {
  const { buyer, call } = await fixture()
  const address = {
    recipient: "Buyer",
    countryCode: "CN",
    city: "Shanghai",
    line1: "East Road",
    phone: "123456",
  }
  const first = await buyer("storefront.saveAddress", { address })
  const second = await buyer("storefront.saveAddress", { address: { ...address, line1: "West Road" } })
  async function check(id: string) {
    const { addresses } = await buyer("storefront.account")
    assert.equal(addresses[0]._id, id)
    assert.equal(addresses[0].preferred, true)
    assert.equal(addresses.filter((a: { preferred: boolean }) => a.preferred).length, 1)
  }
  await check(first)
  await assert.rejects(call("other", "storefront.preferAddress", { addressId: second }))
  await buyer("storefront.preferAddress", { addressId: second })
  await check(second)
  await buyer("storefront.deleteAddress", { addressId: second })
  await check(first)
})

test("avatar and browsing history are private, deduplicated and removable", async () => {
  const { buyer, call, db } = await fixture()
  const file = {
    name: "avatar.png",
    data: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApazqgAAAABJRU5ErkJggg==",
  }
  await assert.rejects(
    buyer("experience.setAvatar", { file: { ...file, data: "data:image/png;base64,AAAAAAAAAAAA" } }),
  )
  await buyer("experience.setAvatar", { file })
  assert.equal((await buyer("storefront.account")).avatar, file.data)
  assert.equal((await call("other", "storefront.account", {})).avatar, undefined)
  await buyer("experience.setAvatar")
  assert.equal((await buyer("storefront.account")).avatar, undefined)
  const productId = await db.insert("products", { status: "active", title: "Cup" })
  const another = await db.insert("products", { status: "active", title: "Plate" })
  for (const id of [productId, another, productId]) await buyer("experience.visit", { productId: id })
  assert.equal((await buyer("experience.history")).length, 2)
  assert.deepEqual(await call("other", "experience.history", {}), [])
  await buyer("experience.forget", { productId })
  assert.equal((await buyer("experience.history"))[0].productId, another)
  await buyer("experience.forget")
  assert.deepEqual(await buyer("experience.history"), [])
})

test("only managers can schedule banners and only active banners appear in catalog order", async () => {
  const { buyer, call } = await fixture()
  const item = {
    title: "Tea",
    caption: "Cups",
    photo: "https://example.org/tea.webp",
    url: "/collections/all",
    label: "Shop",
    position: 2n,
    enabled: true,
  }
  const save = (args = {}) => call("manager", "experience.saveBanner", { ...item, ...args })
  await assert.rejects(buyer("experience.saveBanner", item))
  await assert.rejects(save({ url: "//example.org" }))
  await assert.rejects(save({ startsAt: 2, endsAt: 1 }))
  await save({ enabled: false })
  await save({ endsAt: Date.now() - 1000 })
  await save({ startsAt: Date.now() + 60000 })
  const second = await save()
  const first = await save({ position: 1n })
  const ids = async () => (await buyer("storefront.catalog")).banners.map((b: { _id: string }) => b._id)
  assert.deepEqual(await ids(), [first, second])
  await call("manager", "experience.removeBanner", { id: first })
  assert.deepEqual(await ids(), [second])
})
