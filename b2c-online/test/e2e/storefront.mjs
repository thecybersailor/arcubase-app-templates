import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { api } from "../../arcubase/_generated/api.ts"

// Run against an isolated local store with manual payments and a registered buyer.
export async function verifyStorefront({ origin, merchant, password }) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  const snapshot = () => merchant.query(api.admin.snapshot, {})
  const settle = (kind, row) =>
    merchant.mutation(api.payments.resolve, {
      kind,
      operationKey: row.requestKey,
      provider: "manual",
      amountMinor: row.amountMinor,
      currency: "USD",
      status: "succeeded",
      externalId: randomUUID(),
    })
  const browser = await chromium.launch({ channel: "chrome" })
  const errors = []
  const id = randomUUID().slice(0, 8)
  async function open(width) {
    const p = await browser.newPage({ locale: "en-US", viewport: { width, height: 900 } })
    p.setDefaultTimeout(10000)
    p.on("pageerror", (e) => errors.push(e.message))
    return p
  }
  const button = (p, name) => p.getByRole("button", { name, exact: typeof name === "string" })
  const click = (p, name) => button(p, name).click()
  const see = (p, text) =>
    p
      .getByText(text, { exact: typeof text === "string" })
      .first()
      .waitFor()
  const fill = (p, name, text) => p.locator('[name="' + name + '"]').fill(text)
  async function add(p) {
    await p.goto(origin + "/products/fs-006")
    await click(p, /^Add to (bag|cart)/i)
    await see(p, "Shopping bag (1)")
    await see(p.getByRole("dialog"), "Orbit Mug")
  }
  async function checkout(p, guest) {
    await click(p, "Checkout")
    if (guest) {
      await fill(p, "discountCode", "WELCOME10")
      await click(p, "Apply")
      await button(p, "Remove discount").waitFor()
      await fill(p, "email", id + "@example.org")
    } else {
      await p.getByRole("checkbox", { name: /Use wallet balance/ }).check()
    }
    await p.getByRole("combobox", { name: "Country / Region" }).click()
    await p.getByPlaceholder("Search country or region").fill("United States")
    await p.getByRole("option", { name: "United States", exact: true }).click()
    assert.equal(await p.locator('[name="countryCode"]').inputValue(), "US")
    await fill(p, "recipient", "Alex Turner")
    await fill(p, "phone", "5035550101")
    await fill(p, "line1", "42 Example Street")
    await fill(p, "city", "Portland")
    if (!guest) await see(p, /Wallet payment/)
    await click(p, /^Place order/)
    await p.waitForURL("**/orders/*")
    await see(p, guest ? "Order placed" : "Preparing for shipment")
    return decodeURIComponent(new URL(p.url()).pathname.split("/").pop())
  }
  try {
    const guest = await open(1366)
    await add(guest)
    await click(guest.getByRole("dialog"), "Increase")
    await see(guest, "Shopping bag (2)")
    await guest.reload()
    await see(button(guest, "Shopping bag"), "2")
    await click(guest, "Shopping bag")
    await see(guest, "Shopping bag (2)")
    const orderId = await checkout(guest, true)
    const pending = await snapshot()
    const order = pending.orders.find((o) => o._id === orderId)
    assert.equal(order.itemsMinor, 6400n)
    assert.equal(order.discountMinor, 640n)
    assert.equal(order.totalMinor, 5760n + order.shippingMinor)
    const payment = pending.payments.find((p) => p.orderId === orderId)
    await settle(
      "sale",
      pending.orderTransactions.find((row) => row.paymentId === payment._id),
    )
    const ready = await snapshot()
    const task = ready.fulfillmentOrders.find((row) => row.orderId === orderId)
    const line = ready.fulfillmentOrderLines.find((row) => row.fulfillmentOrderId === task._id)
    await merchant.mutation(api.admin.ship, {
      fulfillmentOrderId: task._id,
      carrier: "Postal",
      trackingNumber: id,
      requestKey: id,
      lines: [{ fulfillmentOrderLineId: line._id, quantity: 2n }],
    })
    await guest.reload()
    await see(guest, "Order fulfilled")
    await see(guest, "Tracking number · " + id)
    console.log("Guest discount, payment and shipment passed")
    await click(guest, "Request return")
    await fill(guest, "quantity", "1")
    await fill(guest, "reason", "Damaged in transit")
    await click(guest, "Submit return")
    await see(guest, "Requested")
    await click(guest, "Contact the store")
    const subject = "Return label " + id
    await fill(guest, "subject", subject)
    await fill(guest, "body", "How do I get a return label?")
    await click(guest, "Send message")
    await see(guest, subject)
    const support = await snapshot()
    const ticket = support.supportTickets.find((row) => row.orderId === orderId)
    const request = support.returns.find((row) => row.orderId === orderId)
    await merchant.mutation(api.admin.reviewReturn, { returnId: request._id, approved: true })
    for (const visibleToCustomer of [false, true])
      await merchant.mutation(api.admin.reply, {
        ticketId: ticket._id,
        visibleToCustomer,
        body: visibleToCustomer ? "Label sent by email" : "Private note",
      })
    await guest.reload()
    await see(guest, "Approved")
    await guest.getByText(subject).click()
    await see(guest, /Label sent by email/)
    assert.equal(await guest.getByText(/Private note/).count(), 0)
    await assert.rejects(
      merchant.query(api.storefront.order, { orderId, guestToken: randomUUID() }),
    )
    await assert.rejects(
      merchant.query(api.storefront.ticket, { ticketId: ticket._id, guestToken: randomUUID() }),
    )
    const buyer = await open(390)
    await buyer.goto(guest.url())
    await buyer.locator("[autocomplete=username]").waitFor()
    assert.equal(await buyer.getByText(subject).count(), 0)
    console.log("Return, support reply visibility and guest device isolation passed")
    await add(buyer)
    await click(buyer, "Close")
    await buyer.goto(origin + "/account")
    await buyer.locator("[autocomplete=username]").fill("buyer")
    await buyer
      .locator("[autocomplete=current-password]")
      .fill(password)
      .catch(() => {
        throw Error("Could not enter buyer password")
      })
    await buyer.locator("form button[type=submit]").click()
    for (const [path, label] of [
      ["profile", "My profile"],
      ["returns", "Returns & refunds"],
      ["help", "Customer support"],
    ]) {
      await click(buyer, label)
      await buyer.waitForURL(origin + "/" + path)
      await buyer.getByRole("heading", { level: 1, name: label, exact: true }).waitFor()
      await buyer.goto(origin + "/account")
    }
    await click(buyer, "My wallet")
    const previous = await snapshot()
    await fill(buyer, "amount", "50")
    await click(buyer, "Request top-up")
    await see(buyer, /Top-up · Awaiting confirmation/)
    const top = (await snapshot()).walletTopUps.find(
      (row) => !previous.walletTopUps.some((t) => t._id === row._id),
    )
    assert.equal(top.amountMinor, 5000n)
    const before = previous.wallets.find((w) => w._id === top.walletId).balanceMinor
    await settle("topUp", top)
    await buyer.reload()
    await see(buyer, "Wallet activity")
    await click(buyer, "Shopping bag")
    await see(buyer, "Shopping bag (1)")
    await see(buyer.getByRole("dialog"), "Orbit Mug")
    const paidId = await checkout(buyer, false)
    const paid = await snapshot()
    const purchase = paid.orders.find((o) => o._id === paidId)
    assert.ok(purchase.customerId)
    assert.equal(purchase.itemsMinor, 3200n)
    assert.equal(
      paid.wallets.find((w) => w._id === top.walletId).balanceMinor,
      before + top.amountMinor - purchase.totalMinor,
    )
    assert.equal(await buyer.evaluate(() => document.documentElement.scrollWidth), 390)
    await buyer.goto(origin + "/account")
    await click(buyer, "Sign out")
    await buyer.waitForURL(origin + "/")
    await buyer.goto(origin + "/orders/" + encodeURIComponent(paidId))
    await buyer.locator("[autocomplete=username]").waitFor()
    assert.equal(await buyer.getByText("Preparing for shipment").count(), 0)
    assert.deepEqual(errors, [])
    console.log("Mobile sign-in, inherited bag, wallet credit and wallet purchase passed")
  } finally {
    await browser.close()
  }
}
