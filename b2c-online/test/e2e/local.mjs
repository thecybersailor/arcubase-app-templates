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
const mcpOrigin = process.env.B2C_MCP_ORIGIN
if (mcpOrigin) assert.match(mcpOrigin, /^http:\/\/127\.0\.0\.1:\d+$/)
const origin = mcpOrigin || "http://localhost:5367"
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
const shipment = {
  fulfillmentOrderId: task._id,
  carrier: "Postal",
  trackingNumber: id,
  lines: [{ fulfillmentOrderLineId: line._id, quantity: 1n }],
  requestKey: id,
}
if (mcpOrigin) {
  const worker = await manage("POST", "/users", { username: "warehouse", password })
  const identity = issuer + "|" + worker.id
  await admin("setStaff", { identity, role: "fulfillment", active: true })
  const { verifyMerchantMcp } = await import("./mcp.mjs")
  await verifyMerchantMcp({ backend: url, origin, password, identity, shipment })
} else {
  const [first, replay] = await Promise.all([admin("ship", shipment), admin("ship", shipment)])
  assert.equal(first, replay)
  await assert.rejects(admin("ship", { ...shipment, trackingNumber: id + "-mismatch" }))
  const after = await snapshot()
  const level = after.inventoryLevels.find(
    (l) => l.variantId === variantId && l.locationId === locationId,
  )
  assert.equal(level.onHand, 0n)
  assert.equal(level.committed, 0n)
  assert.equal(after.fulfillments.filter((f) => f.fulfillmentOrderId === task._id).length, 1)
  console.log("Concurrent shipment replay, stock deduction and conflicting reuse passed")
}
const view = await b.query(api.storefront.order, { orderId })
assert.equal(view.status, "closed")
assert.equal(view.shipments.length, 1)
console.log("Shipment and customer tracking passed")

const fulfilled = await snapshot()
const staffMessage = fulfilled.inbox.messages.find((msg) => msg.target.targetId === orderId)
assert.ok(staffMessage?.isUnread)
await m.mutation(api.notifications.read, {
  messageId: staffMessage.messageId,
  seenVersion: staffMessage.messageVersion,
})
assert.equal((await snapshot()).inbox.unreadCount, 0)
const productId = fulfilled.productVariants.find((v) => v._id === variantId).productId
for (const [system, record] of [
  ["products", productId],
  ["orders", orderId],
]) {
  await m.mutation(api.labels.assign, { system, ids: [record], tags: ["Z", "A"], mode: "set" })
}
const labels = await snapshot()
assert.deepEqual(labels.products.find((p) => p._id === productId).details.tags, ["Z", "A"])
await m.mutation(api.labels.rename, {
  system: "orders",
  id: labels.tagSystems.orders.find((t) => t.name === "Z").id,
  name: "Urgent",
})
const changed = await snapshot()
assert.deepEqual(changed.orders.find((o) => o._id === orderId).tags, ["Urgent", "A"])
assert.deepEqual(changed.products.find((p) => p._id === productId).details.tags, ["Z", "A"])
const preview = await m.action(api.mail.preview, {
  target: { kind: "shipment", id: fulfilled.fulfillments[0]._id },
})
assert.equal(preview.to, "buyer@example.org")
const exact = 9007199254740993n
const deposit = await b.mutation(api.payments.topUp, {
  amountMinor: exact,
  requestKey: id + "-exact",
})
const row = (await snapshot()).walletTopUps.find((t) => t._id === deposit.topUpId)
await resolve("topUp", row, id + "-exact")
const customerId = changed.orders.find((o) => o._id === orderId).customerId
const held = await m.mutation(api.service.freeze, {
  customerId,
  amountMinor: exact,
  requestKey: id + "-hold",
  reason: "Verification",
})
const frozen = await snapshot()
assert.equal(frozen.wallets.find((w) => w.customerId === customerId).heldMinor, exact)
assert.ok(
  frozen.audit.some(
    (e) => e.action === "service.freeze" && e.subjectId === customerId && e.result === "success",
  ),
)
await m.mutation(api.service.release, {
  customerId,
  holdId: held.holdId,
  requestKey: id + "-release",
  reason: "Verification",
})
assert.equal((await snapshot()).wallets.find((w) => w.customerId === customerId).heldMinor, 0n)
console.log("Inbox, multi-system tags, mail preview, exact credits and audit passed")

if (process.env.B2C_TEST_INTEGRATIONS === "1") {
  const { checkLocalIntegrations } = await import("./integrations.mjs")
  await checkLocalIntegrations(m, api, url)
  console.log("Order API and signed tracking passed")
}
const refundKey = id + "-refund"
const merchandise = fulfilled.orderAmountItems.find(
  (item) => item.orderId === orderId && item.kind === "merchandise",
)
const refund = await m.mutation(api.service.refund, {
  orderId,
  requestKey: refundKey,
  reason: "Verification",
  lines: [{ amountItemId: merchandise._id, quantity: 1n }],
})
assert.equal(refund.status, "pending")
const payout = (await snapshot()).orderTransactions.find(
  (tx) => tx.paymentId === paymentId && tx.kind === "refund",
)
await resolve("refund", payout, refundKey)
await resolve("refund", payout, refundKey)
const settled = await snapshot()
const events = settled.audit.filter((entry) => entry.requestId === refundKey)
assert.deepEqual(events.map((entry) => entry.result).sort(), ["processing", "success"])
for (const entry of events) {
  assert.equal(entry.actorId, settled.currentStaffId)
  assert.equal(entry.subjectId, customerId)
  assert.ok(entry.targets.some((t) => t.targetType === "order" && t.targetId === orderId))
}
console.log("Refund processing, settlement, actor, subject and replay passed")

const { checkLocalImports } = await import("./imports.mjs")
await checkLocalImports(m, api)
console.log("Price-free merchant imports passed")

const storefrontOrigin = process.env.B2C_STOREFRONT_ORIGIN
if (storefrontOrigin) {
  assert.match(storefrontOrigin, /^http:\/\/127\.0\.0\.1:\d+$/)
  await admin("createProduct", {
    title: "Orbit Mug",
    sku: "FS-006",
    priceMinor: 3200n,
    locationId,
    onHand: 8n,
  })
  await admin("createDiscount", {
    code: "WELCOME10",
    rule: { kind: "percentage", basisPoints: 1000n },
  })
  await manage("PUT", "", { origin: storefrontOrigin, redirectUri: "" })
  const { verifyStorefront } = await import("./storefront.mjs")
  await verifyStorefront({ origin: storefrontOrigin, merchant: m, password })
}
if (storefrontOrigin) {
  const { verifyProductDetail } = await import("./productDetail.mjs")
  await verifyProductDetail({ origin: storefrontOrigin, merchant: m, locationId })
}

if (process.env.B2C_TEST_MEDIA === "1") {
  const { verifyMedia } = await import("./media.mjs")
  await verifyMedia({ url, manage, password })
}
