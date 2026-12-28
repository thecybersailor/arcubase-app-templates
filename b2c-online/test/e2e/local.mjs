import { readFileSync } from "node:fs"
import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import assert from "node:assert/strict"
import axios from "axios"
import { createServiceClient } from "@arcubase-packages/auth-service-ts"
import { ArcubaseHttpClient } from "arcubase/browser"
import { api } from "../../arcubase/_generated/api.ts"
const url = JSON.parse(readFileSync(".arcubase/local/dev.json")).url
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
const target = JSON.parse(readFileSync(".arcubase/remotes.json", "utf8")).find((t) => t.selected)
assert(
  target?.local && !target.production && target.url === url,
  "Select a disposable local development target",
)
const origin = "http://localhost:5367"
const password = randomUUID()
async function manage(method, path = "", body) {
  const response = await fetch(url + "/v1/admin/local-auth" + path, {
    method,
    redirect: "error",
    headers: {
      "x-arcubase-console": "1",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  })
  assert(response.ok, method + " " + response.status)
  return response.json()
}
const { issuer, clientId, users } = await manage("GET")
assert.equal(issuer, url + "/local-auth")
assert.equal(users.length, 0, "Run this test only in a fresh, isolated Arcubase Local instance")
await manage("PUT", "", { origin, redirectUri: "" })
async function login(username) {
  const user = await manage("POST", "/users", { username, password })
  if (username === "merchant")
    execFileSync("node_modules/.bin/arcubase", [
      "run",
      "--dev",
      "admin:initialize",
      JSON.stringify({ identity: issuer + "|" + user.id, name: "Retail Testing", currency: "USD" }),
    ])
  axios.defaults.headers.common.Origin = origin
  const client = createServiceClient({ issuer, clientId })
  await client.signIn(username, password)
  const auth = await client.fetchToken({ forceRefreshToken: false })
  return new ArcubaseHttpClient(url, { auth })
}
const m = await login("merchant"),
  b = await login("buyer")
const id = randomUUID().slice(0, 8)
const admin = (method, args) => m.mutation(api.admin[method], args)
const buyer = (method, args) => b.mutation(api.storefront[method], args)
const snapshot = () => m.query(api.admin.snapshot, {})
assert.equal((await snapshot()).role, "manager")
await assert.rejects(b.query(api.admin.snapshot, {}))
console.log("Staff login and customer denial passed")
const locationId = await admin("createLocation", { name: "A", code: id })
const { variantId } = await admin("createProduct", {
  title: "Shirt",
  sku: id,
  priceMinor: 5000n,
  locationId,
  onHand: 1n,
})
await buyer("register", { displayName: "Buyer", email: "buyer@example.org" })
const address = { recipient: "Sam", phone: "1", countryCode: "US", city: "Seattle", line1: "One" }
const cartId = await buyer("createCart", {})
await buyer("setLine", { cartId, variantId, quantity: 1n })
const { confirmation, cartVersion } = await b.query(api.storefront.quote, { cartId, address })
const args = {
  address,
  cartId,
  confirmation,
  cartVersion,
  checkoutKey: id,
  email: "buyer@example.org",
}
const orders = await Promise.all([buyer("checkout", args), buyer("checkout", args)])
assert.equal(orders[0], orders[1])
const orderId = orders[0]
console.log("Duplicate checkout produced one order")
assert.equal((await snapshot()).orders.filter((o) => o.cartId === cartId).length, 1)
const { topUpId } = await b.mutation(api.payments.topUp, { amountMinor: 5000n, requestKey: id })
const { paymentId } = await b.mutation(api.payments.pay, {
  orderId,
  walletMinor: 0n,
  requestKey: id,
})
const s = await snapshot()
const top = s.walletTopUps.find((t) => t._id === topUpId)
const sale = s.orderTransactions.find((t) => t.paymentId === paymentId)
const resolve = (kind, row, externalId) =>
  m.mutation(api.payments.resolve, {
    kind,
    operationKey: row.requestKey,
    provider: "manual",
    amountMinor: row.amountMinor,
    currency: "USD",
    status: "succeeded",
    externalId,
  })
const results = await Promise.allSettled([resolve("topUp", top, id), resolve("sale", sale, id)])
assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
const claimed = await snapshot()
assert.equal(
  [
    claimed.walletTopUps.find((t) => t._id === topUpId),
    claimed.orderTransactions.find((t) => t._id === sale._id),
  ].filter((t) => t.status === "succeeded").length,
  1,
)
if (results[1].status === "rejected") await resolve("sale", sale, id + "-new")
console.log("Single payment reference concurrent claim passed")
const ready = await snapshot()
const task = ready.fulfillmentOrders.find((t) => t.orderId === orderId)
const line = ready.fulfillmentOrderLines.find((l) => l.fulfillmentOrderId === task._id)
await admin("ship", {
  fulfillmentOrderId: task._id,
  carrier: "Postal",
  trackingNumber: id,
  lines: [{ fulfillmentOrderLineId: line._id, quantity: 1n }],
  requestKey: id,
})
const view = await b.query(api.storefront.order, { orderId })
assert.equal(view.status, "closed")
assert.equal(view.shipments.length, 1)
console.log("Shipment and customer tracking passed")
