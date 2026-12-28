import { importHibi, hibiModule } from "./hibi.js"
import { createTestEnv } from "./harness.js"

export async function createDemo() {
  const { call, db, rows } = createTestEnv()
  const manager = (name: string, args = {}) => call("manager", hibiModule(name) + "." + name, args)
  await call("admin", "admin.initialize", {
    identity: "manager",
    name: "hibi",
    currency: "CNY",
  })
  const items = await importHibi(manager)
  const names = [
    "Maya Chen",
    "Eli Brooks",
    "Nina Patel",
    "Theo Park",
    "June Fisher",
    "Wren Kim",
    "Luca Diaz",
    "Ada Davis",
  ]
  for (let i = 0; i < 14; i++) {
    const actor = "buyer" + (i % names.length)
    const buyer = (method: string, args = {}) => call(actor, "storefront." + method, args)
    const displayName = names[i % names.length],
      email = displayName.toLowerCase().replace(" ", ".") + "@example.org"
    const address = {
      countryCode: "US",
      region: "OR",
      city: "Portland",
      postalCode: "97205",
      recipient: displayName,
      line1: 100 + i + " SW Alder St",
      phone: "503-555-01" + String(i).padStart(2, "0"),
    }
    const customerId = await buyer("register", { displayName, email })
    const cartId = await buyer("createCart", i < 8 && i % 4 === 0 ? { discountCode: "HIBI10" } : {})
    await buyer("setLine", { cartId, variantId: items[i % 6].variantId, quantity: 1n })
    const { confirmation, cartVersion } = await buyer("quote", { cartId, address })
    const orderId = await buyer("checkout", {
      cartId,
      address,
      email,
      checkoutKey: "buy" + i,
      confirmation,
      cartVersion,
    })
    const placedAt = Date.now() - (13 - i) * 41000000
    await db.patch("orders", orderId, { placedAt, number: "#" + (1032 + i) })
    if (i === 10 || i === 13)
      await db.insert("supportTickets", {
        customerId,
        orderId,
        subject: i === 10 ? "Update delivery instructions" : "When will my order ship?",
        body:
          i === 10
            ? "Please deliver after 2pm."
            : "Could you share the tracking number when available?",
        status: "open",
      })
    async function settle(kind: string, key: string) {
      const t =
        kind === "topUp"
          ? rows("walletTopUps").at(-1)!
          : rows("orderTransactions")
              .filter((t) => t.source === "external")
              .at(-1)!
      await call("manager", "payments.resolve", {
        kind,
        operationKey: t.requestKey,
        amountMinor: t.amountMinor,
        currency: "CNY",
        provider: "manual",
        status: "succeeded",
        externalId: key,
      })
    }
    if (i < 8) {
      await call(actor, "payments.topUp", {
        amountMinor: BigInt(5000 + i * 1500),
        requestKey: "top" + i,
      })
      await settle("topUp", "fund" + i)
    }
    await call(actor, "payments.pay", {
      orderId,
      walletMinor: i === 3 ? 2500n : 0n,
      requestKey: "pay" + i,
    })
    if (i === 11) continue
    await settle("sale", "ref" + i)
    if (i < 10) {
      const task = rows("fulfillmentOrders").find((t) => t.orderId === orderId)!
      const line = rows("fulfillmentOrderLines").find((l) => l.fulfillmentOrderId === task._id)!
      const fulfillmentId = await manager("ship", {
        fulfillmentOrderId: task._id,
        lines: [{ fulfillmentOrderLineId: line._id, quantity: 1n }],
        requestKey: "ship" + i,
        carrier: "UPS",
        trackingNumber: "1Z100" + i,
      })
      await db.patch("fulfillments", fulfillmentId, { shippedAt: placedAt + 3600000 })
      if (i === 7 || i === 9) {
        const fulfillmentLineId = rows("fulfillmentLines").find(
          (l) => l.fulfillmentId === fulfillmentId,
        )!._id
        await buyer("requestReturn", {
          orderId,
          requestKey: "return" + i,
          lines: [{ fulfillmentLineId, quantity: 1n, reason: "Changed my mind" }],
        })
      }
    }
  }
  return (method: string, args: Record<string, unknown>) => {
    if (
      !/^(admin|service|payments|tracking|integrations|imports|labels|notifications|mail|benefits|orders|care|experience)\.[a-zA-Z]+$/.test(
        method,
      )
    )
      throw Error("Unsupported demo operation")
    return call("manager", method, args)
  }
}
