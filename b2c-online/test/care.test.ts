import { test } from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"
import { credential } from "../arcubase/lib/access.js"

const photo = {
  name: "sample.png",
  data: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApazqgAAAABJRU5ErkJggg==",
}
const file = {
  name: "invoice.pdf",
  data: "data:application/pdf;base64," + Buffer.from("%PDF-1.7\n%%EOF").toString("base64"),
}
async function fixture() {
  const env = createTestEnv()
  const { db, call } = env
  await db.insert("staffMembers", { identity: "manager", active: true, role: "manager" })
  await db.insert("staffMembers", { identity: "warehouse", active: true, role: "fulfillment" })
  const customerId = await db.insert("customers", { identity: "buyer" })
  await db.insert("customers", { identity: "other" })
  const productId = await db.insert("products", { status: "active", title: "Pot" })
  const variantId = await db.insert("productVariants", { productId })
  const cartId = await db.insert("carts", { customerId, status: "converted" })
  const orderId = await db.insert("orders", {
    cartId,
    customerId,
    status: "open",
    currency: "USD",
    totalMinor: 1200n,
  })
  const orderLineId = await db.insert("orderLines", {
    orderId,
    variantId,
    sku: "P",
    title: "Teapot",
  })
  const buyer = (method: string, args: Record<string, unknown> = {}) =>
    call("buyer", "care." + method, args)
  const staff = (method: string, args: Record<string, unknown> = {}) =>
    call("manager", "care." + method, args)
  return { ...env, customerId, productId, orderId, orderLineId, buyer, staff }
}
test("only a received purchase can be reviewed once, without exposing private order details", async () => {
  const { db, call, buyer, staff, orderId, productId, orderLineId } = await fixture()
  const input = { orderLineId, body: "Well made", rating: 4, photo }
  const fulfillmentOrderLineId = await db.insert("fulfillmentOrderLines", { orderLineId })
  const fulfillmentId = await db.insert("fulfillments", { deliveredAt: 1 })
  await db.insert("fulfillmentLines", { fulfillmentId, fulfillmentOrderLineId, quantity: 1n })
  await assert.rejects(buyer("review", input), /receipt/)
  await db.insert("receipts", { orderId, fulfillmentId, confirmedAt: 2, automatic: false })
  await assert.rejects(call("other", "care.review", input))
  await assert.rejects(buyer("review", { ...input, rating: 4.5 }))
  await assert.rejects(buyer("review", { ...input, photo: file }))
  assert.equal((await buyer("myReviews"))[0].review, undefined)
  const reviewId = await buyer("review", input)
  await assert.rejects(buyer("review", input), /Already reviewed/)
  await assert.rejects(buyer("replyReview", { reviewId, reply: "Thanks" }))
  await staff("replyReview", { reviewId, reply: "Thanks" })
  const [review] = await call(null, "care.productReviews", { productId })
  assert.deepEqual(review, {
    _id: reviewId,
    _creationTime: review._creationTime,
    body: "Well made",
    rating: 4,
    photo,
    reply: "Thanks",
  })
  assert.equal((await buyer("myReviews", { orderId }))[0].review.reply, "Thanks")
  await db.patch("products", productId, { status: "draft" })
  await assert.rejects(call(null, "care.productReviews", { productId }))
})
test("invoice approval freezes the submitted billing profile and restricts PDF access", async () => {
  const { db, call, buyer, staff, orderId } = await fixture()
  const profile = { kind: "company", title: "Studio", taxId: "ABC123" }
  const profileId = await buyer("saveProfile", { profile })
  await assert.rejects(call("other", "care.deleteProfile", { profileId }))
  await assert.rejects(buyer("requestInvoice", { orderId, profileId }))
  await db.insert("payments", { orderId, status: "succeeded" })
  await db.insert("refunds", { orderId, status: "settled", totalMinor: 200n })
  const first = await buyer("requestInvoice", { orderId, profileId })
  await assert.rejects(buyer("requestInvoice", { orderId, profileId }))
  await staff("decideInvoice", { invoiceId: first, approve: false, reason: "Please verify title" })
  assert.equal((await buyer("myInvoices")).items[0].invoice.reason, "Please verify title")
  const invoiceId = await buyer("requestInvoice", { orderId, profileId })
  await buyer("saveProfile", { profileId, profile: { kind: "personal", title: "April" } })
  const issue = { invoiceId, number: "ABC-1", file }
  await assert.rejects(staff("issueInvoice", issue))
  await assert.rejects(call("warehouse", "care.decideInvoice", { invoiceId, approve: true }))
  await staff("decideInvoice", { invoiceId, approve: true })
  await assert.rejects(staff("issueInvoice", { ...issue, file: photo }))
  const pending = await db.insert("refunds", { orderId, status: "reserved", totalMinor: 100n })
  await assert.rejects(staff("issueInvoice", issue), /amount changed/)
  await db.patch("refunds", pending, { status: "void" })
  await staff("issueInvoice", issue)
  await assert.rejects(staff("issueInvoice", issue))
  const invoices = await buyer("myInvoices")
  const current = invoices.items[0].invoice
  assert.equal(current.amountMinor, 1000n)
  assert.equal(current.status, "issued")
  assert.deepEqual(current.profile, profile)
  assert.equal(current.file, undefined)
  await assert.rejects(call("other", "care.invoiceFile", { invoiceId }))
  await assert.rejects(call("other", "care.invoiceFile", { invoiceId, merchant: true }))
  await assert.rejects(call("warehouse", "care.manage", { section: "invoices" }))
  assert.deepEqual(await buyer("invoiceFile", { invoiceId }), file)
  assert.deepEqual(await staff("invoiceFile", { invoiceId, merchant: true }), file)
})
test("pre-sale conversations isolate private notes and protect unread indicators against stale reads", async () => {
  const { buyer, staff, rows, call, productId } = await fixture()
  const ticketId = await call("buyer", "storefront.openTicket", {
    productId,
    subject: "Sizing",
    body: "Dimensions?",
    photo,
  })
  assert.equal((await buyer("conversations")).tickets[0].context, "Pot")
  assert.equal(rows("supportTickets")[0].staffUnread, 1)
  await assert.rejects(call("other", "storefront.ticket", { ticketId }))
  await assert.rejects(call("other", "care.sendMessage", { ticketId, body: "Test" }))
  await call("manager", "admin.reply", {
    ticketId,
    body: "Check stock",
    photo,
    visibleToCustomer: false,
  })
  assert.equal(await buyer("unread"), 0)
  await call("manager", "admin.reply", {
    ticketId,
    body: "See photo",
    photo,
    visibleToCustomer: true,
  })
  assert.equal(await buyer("unread"), 1)
  const thread = await call("buyer", "storefront.ticket", { ticketId })
  assert.equal(thread.replies.length, 1)
  assert.deepEqual(thread.replies[0].photo, photo)
  assert.equal(thread.replies[0].merchant, true)
  await call("manager", "admin.reply", { ticketId, body: "15 cm", visibleToCustomer: true })
  await buyer("markRead", { ticketId, version: thread.unread })
  assert.equal(await buyer("unread"), 1)
  await buyer("markRead", { ticketId, version: rows("supportTickets")[0].customerUnread })
  assert.equal(await buyer("unread"), 0)
  await buyer("sendMessage", { ticketId, body: "Thanks" })
  assert.equal(
    (await call("buyer", "storefront.ticket", { ticketId })).replies.at(-1).merchant,
    false,
  )
  await staff("markRead", { ticketId, version: 1, merchant: true })
  assert.ok(rows("supportTickets")[0].staffUnread)
  await staff("markRead", {
    ticketId,
    version: rows("supportTickets")[0].staffUnread,
    merchant: true,
  })
  assert.equal(rows("supportTickets")[0].staffUnread, undefined)
  await call("manager", "admin.setTicketStatus", { ticketId, status: "closed" })
  await assert.rejects(buyer("sendMessage", { ticketId, body: "Hello" }))
})
test("guest conversations require the order token and a matching after-sales request", async () => {
  const { db, orderId, call } = await fixture()
  const guestToken = "A".repeat(32)
  const cartId = await db.insert("carts", { guestDigest: credential(guestToken) })
  const guestId = await db.insert("orders", { cartId })
  const other = await db.insert("returns", { orderId })
  const args = { orderId: guestId, guestToken, subject: "Return", body: "When?" }
  await assert.rejects(call(null, "storefront.openTicket", { ...args, returnId: other }))
  const returnId = await db.insert("returns", { orderId: guestId })
  const ticketId = await call(null, "storefront.openTicket", { ...args, returnId })
  await assert.rejects(call(null, "care.sendMessage", { ticketId, body: "Test" }))
  await call(null, "care.sendMessage", { ticketId, guestToken, body: "Hello", photo })
  const result = await call(null, "care.conversations", { orderId: guestId, guestToken })
  assert.equal(result.tickets[0].afterSale, true)
  assert.equal(
    (await call(null, "storefront.ticket", { ticketId, guestToken })).replies[0].body,
    "Hello",
  )
})
