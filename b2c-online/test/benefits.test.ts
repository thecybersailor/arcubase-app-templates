import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"

const address = {
  recipient: "Buyer",
  phone: "123456789",
  countryCode: "CN",
  city: "Shanghai",
  line1: "East Road",
}
const terms = {
  standardMinor: 1200n,
  freeFromMinor: 39900n,
  expressMinor: 2500n,
  earnPerUnit: 1n,
  pointsPerUnit: 100n,
  capPercent: 20n,
  tiers: [
    { name: "Member", fromMinor: 0n },
    { name: "Gold", fromMinor: 100000n },
  ],
}
async function setup() {
  const env = createTestEnv()
  const { call, rows } = env
  await call("admin", "admin.initialize", { identity: "manager", name: "Retail", currency: "CNY" })
  const locationId = await call("manager", "admin.createLocation", {
    code: "WH",
    name: "Warehouse",
  })
  const { variantId } = await call("manager", "admin.createProduct", {
    title: "Tea",
    sku: "TEA",
    priceMinor: 20000n,
    locationId,
    onHand: 100n,
  })
  const customerId = await call("buyer", "storefront.register", {
    displayName: "Buyer",
    email: "buyer@example.org",
  })
  await call("manager", "benefits.configure", terms)
  const publish = (code: string, audience: string) =>
    call("manager", "benefits.publish", {
      name: code,
      code,
      audience,
      rule:
        audience === "first"
          ? { kind: "percentage", basisPoints: 1000n }
          : { kind: "fixed", amountMinor: 2000n },
      minimumMinor: 30000n,
    })
  async function cart(quantity = 2n, discountCode?: string) {
    const cartId = await call("buyer", "storefront.createCart", { discountCode })
    await call("buyer", "storefront.setLine", { cartId, variantId, quantity })
    return { cartId, address }
  }
  async function submit(input: Record<string, unknown>) {
    const { confirmation, cartVersion } = await call("buyer", "storefront.quote", input)
    const args = {
      ...input,
      confirmation,
      cartVersion,
      checkoutKey: "submit",
      email: "buyer@example.org",
    }
    const id = await call("buyer", "storefront.checkout", args)
    assert.equal(await call("buyer", "storefront.checkout", args), id)
    return id
  }
  async function settle() {
    const tx = rows("orderTransactions").at(-1)!
    const notice = {
      provider: "manual",
      kind: tx.kind,
      amountMinor: tx.amountMinor,
      operationKey: tx.requestKey,
      externalId: tx.requestKey,
      currency: "CNY",
      status: "succeeded",
    }
    await call("manager", "payments.resolve", notice)
    await call("manager", "payments.resolve", notice)
  }
  async function pay(orderId: string) {
    await call("buyer", "payments.pay", { orderId, walletMinor: 0n, requestKey: orderId })
    await settle()
  }
  async function receive(orderId: string) {
    const line = rows("fulfillmentOrderLines").at(-1)!
    const fulfillmentId = await call("manager", "admin.ship", {
      fulfillmentOrderId: line.fulfillmentOrderId,
      requestKey: orderId,
      carrier: "Post",
      trackingNumber: orderId,
      lines: [{ fulfillmentOrderLineId: line._id, quantity: line.quantity }],
    })
    await call("buyer", "orders.confirmReceipt", { orderId, fulfillmentId })
    await call("buyer", "orders.confirmReceipt", { orderId, fulfillmentId })
  }
  return { ...env, customerId, variantId, publish, cart, submit, pay, receive, settle }
}
test("first order and campaign eligibility apply on checkout even when a code arrived with the cart", async () => {
  const { call, publish, cart, submit, variantId } = await setup()
  await publish("HIBI10", "first")
  const guestToken = "a".repeat(40)
  const cartId = await call(null, "storefront.createCart", { guestToken, discountCode: "HIBI10" })
  await call(null, "storefront.setLine", { cartId, guestToken, quantity: 2n, variantId })
  await assert.rejects(call(null, "storefront.quote", { cartId, guestToken, address }), /Sign in/)
  const input = await cart(2n, "HIBI10")
  const second = await cart(2n, "HIBI10")
  assert.equal((await call("buyer", "storefront.quote", await cart())).shippingMinor, 0n)
  const q = await call("buyer", "storefront.quote", input)
  assert.equal(q.shippingMinor, 1200n)
  assert.equal(q.totalMinor, 37200n)
  assert.equal(
    (await call("buyer", "storefront.quote", { ...input, deliveryMode: "express" })).shippingMinor,
    2500n,
  )
  await assert.rejects(
    call("buyer", "storefront.checkout", {
      ...input,
      deliveryMode: "express",
      cartVersion: q.cartVersion,
      confirmation: q.confirmation,
      email: "a@b",
      checkoutKey: "changed",
    }),
  )
  const orderId = await submit(input)
  await assert.rejects(call("buyer", "storefront.quote", second), /First order only/)
  await call("buyer", "payments.cancel", { orderId, requestKey: "cancel" })
  assert.equal((await call("buyer", "storefront.quote", second)).totalMinor, 37200n)
})
test("campaign ownership, locking, redemption, cancellation and role checks", async () => {
  const { call, rows, publish, customerId, cart, submit, pay } = await setup()
  await assert.rejects(call("buyer", "benefits.configure", terms), /Staff access/)
  const discountId = await publish("GIFT", "issued")
  await assert.rejects(call("buyer", "benefits.claim", { discountId }))
  await assert.rejects(call("buyer", "benefits.issue", { discountId, customerId }))
  await call("manager", "benefits.issue", { discountId, customerId })
  await call("other", "storefront.register", { displayName: "Other", email: "other@example.org" })
  const cartId = await call("other", "storefront.createCart")
  await assert.rejects(
    call("other", "storefront.setDiscount", { cartId, discountCode: "GIFT" }),
    /Coupon unavailable/,
  )
  const claim = await publish("TEA", "claim")
  for (let i = 0; i < 2; i++) await call("buyer", "benefits.claim", { discountId: claim })
  assert.equal(rows("coupons").length, 2)
  await assert.rejects(call("buyer", "storefront.quote", await cart(1n, "GIFT")), /minimum/)
  const orderId = await submit(await cart(2n, "GIFT"))
  assert.equal(rows("coupons")[0].status, "locked")
  await assert.rejects(
    call("buyer", "storefront.quote", await cart(2n, "GIFT")),
    /Coupon unavailable/,
  )
  await pay(orderId)
  assert.equal(rows("coupons")[0].status, "used")
  await call("buyer", "payments.cancel", { orderId, requestKey: "cancel" })
  assert.equal(rows("coupons")[0].status, "available")
  assert.equal(rows("memberships")[0].spendMinor, 0n)
})
test("reward on receipt, cap after coupon, release and cumulative refund adjustments", async () => {
  const { call, rows, publish, cart, submit, pay, receive, settle } = await setup()
  const first = await submit(await cart(40n))
  await pay(first)
  assert.equal(rows("memberships")[0].points, 0n)
  assert.equal((await call("buyer", "benefits.mine")).summary.tier, "Gold")
  await receive(first)
  assert.equal(rows("memberships")[0].points, 8000n)
  const discountId = await publish("TEA", "claim")
  await call("buyer", "benefits.claim", { discountId })
  const draft = async () => ({ ...(await cart(2n, "TEA")), usePoints: true })
  const pending = await submit(await draft())
  assert.equal(rows("memberships")[0].points, 400n)
  await call("buyer", "payments.cancel", { orderId: pending, requestKey: "cancel" })
  assert.equal(rows("memberships")[0].points, 8000n)
  const orderId = await submit(await draft())
  assert.equal(rows("orders").at(-1)!.totalMinor, 31600n)
  await pay(orderId)
  await receive(orderId)
  assert.equal(rows("memberships")[0].points, 704n)
  const amountItemId = rows("orderAmountItems").find(
    (i) => i.orderId === orderId && i.kind === "merchandise",
  )!._id
  for (const [i, expected] of [4352n, 8000n].entries()) {
    await call("manager", "service.refund", {
      orderId,
      requestKey: "refund" + i,
      reason: "Return",
      lines: [{ amountItemId, quantity: 1n }],
    })
    await settle()
    assert.equal(rows("memberships")[0].points, expected)
  }
  assert.equal(rows("memberships")[0].spendMinor, 800000n)
  assert.equal(rows("coupons")[0].status, "used")
})

test("a refund never creates a negative points balance after rewards have been spent", async () => {
  const { call, rows, cart, submit, pay, receive, settle } = await setup()
  const orderId = await submit(await cart(5n))
  await pay(orderId)
  await receive(orderId)
  assert.equal((await call("buyer", "storefront.order", { orderId })).pointsEarned, 1000n)
  const second = await submit({ ...(await cart()), usePoints: true, deliveryMode: "express" })
  const detail = await call("buyer", "storefront.order", { orderId: second })
  assert.equal(detail.deliveryMode, "express")
  assert.equal(detail.pointsSpent, 1000n)
  assert.equal(detail.pointsMinor, 1000n)
  const amountItemId = rows("orderAmountItems").find(
    (i) => i.orderId === orderId && i.kind === "merchandise",
  )!._id
  await call("manager", "service.refund", {
    orderId,
    requestKey: "refund",
    reason: "Return",
    lines: [{ amountItemId, quantity: 5n }],
  })
  await settle()
  const summary = (await call("buyer", "storefront.account")).benefits
  assert.equal(summary.tier, "Member")
  assert.equal(summary.spendMinor, 0n)
  assert.equal(summary.points, 0n)
})
test("campaign deactivation invalidates an outstanding quote and preserves the coupon", async () => {
  const { call, rows, cart, publish } = await setup()
  const discountId = await publish("TEA", "claim")
  await call("buyer", "benefits.claim", { discountId })
  const draft = await cart(2n, "TEA")
  const { cartVersion, confirmation } = await call("buyer", "storefront.quote", draft)
  await call("manager", "admin.updateDiscount", {
    discountId,
    active: false,
    rule: { kind: "fixed", amountMinor: 2000n },
  })
  await assert.rejects(
    call("buyer", "storefront.checkout", {
      ...draft,
      cartVersion,
      confirmation,
      checkoutKey: "submit",
      email: "buyer@example.org",
    }),
    /Invalid discount/,
  )
  assert.equal(rows("coupons")[0].status, "available")
  assert.equal(rows("orders").length, 0)
  assert.equal((await call("buyer", "benefits.mine")).coupons[0].status, "inactive")
})

test("hibi requires sign-in for the welcome code and provides standard and express delivery to guests", async () => {
  const { importHibi, hibiModule } = await import("./hibi.js")
  const { call } = createTestEnv()
  await call("admin", "admin.initialize", { name: "hibi", currency: "CNY", identity: "manager" })
  const items = await importHibi((name, args) =>
    call("manager", hibiModule(name) + "." + name, args),
  )
  const guestToken = "b".repeat(40)
  const cartId = await call(null, "storefront.createCart", { guestToken })
  await call(null, "storefront.setLine", {
    cartId,
    guestToken,
    quantity: 1n,
    variantId: items[0].variantId,
  })
  await assert.rejects(
    call(null, "storefront.setDiscount", { cartId, guestToken, discountCode: "hibi10" }),
    /Sign in/,
  )
  const quote = await call(null, "storefront.quote", { cartId, guestToken, address })
  assert.equal(quote.shippingMinor, 0n)
  assert.equal(quote.benefits.expressMinor, 2500n)
  await assert.rejects(
    call(null, "storefront.quote", { cartId, guestToken, address, usePoints: true }),
    /Points unavailable/,
  )
  await call("buyer", "storefront.register", { displayName: "Buyer", email: "buyer@example.org" })
  await call("buyer", "storefront.claimCart", { cartId, guestToken })
  await call("buyer", "storefront.setDiscount", { cartId, discountCode: "hibi10" })
  assert.equal((await call("buyer", "storefront.quote", { cartId, address })).totalMinor, 42120n)
  assert.equal((await call("buyer", "benefits.mine")).available.length, 4)
})
