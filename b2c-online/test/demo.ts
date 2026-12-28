import { createTestEnv } from "./harness.js"

export async function createDemo() {
  const { call, db, rows } = createTestEnv()
  const manager = (name: string, args = {}) => call("manager", "admin." + name, args)
  await call("admin", "admin.initialize", {
    identity: "manager",
    name: "Forma Studio",
    currency: "USD",
  })
  const locationId = await manager("createLocation", { name: "Portland Studio", code: "PDX" })
  const second = await manager("createLocation", { name: "Seattle Warehouse", code: "SEA" })
  const items = []
  const titles = [
    "Sora Table Lamp",
    "Loop Lounge Chair",
    "Ridge Vase",
    "Halo Clock",
    "Column Stool",
    "Orbit Mug",
  ]
  const prices = [12900n, 41500n, 5400n, 7900n, 18000n, 3200n]
  for (const [i, title] of titles.entries()) {
    const item = await manager("createProduct", {
      title,
      sku: "FS-00" + (i + 1),
      priceMinor: prices[i],
      imageUrl: "/products/" + (i + 1) + ".svg",
      locationId,
      onHand: BigInt([24, 9, 42, 18, 3, 85][i]),
    })
    await manager("setStock", {
      variantId: item.variantId,
      locationId: second,
      expectedOnHand: 0n,
      onHand: BigInt(i * 2),
    })
    items.push(item)
  }
  await manager("createCollection", {
    title: "The Living Room",
    productIds: items.slice(0, 4).map((p) => p.productId),
  })
  await manager("createDiscount", {
    code: "WELCOME10",
    rule: { kind: "percentage", basisPoints: 1000n },
  })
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
    const cartId = await buyer("createCart", i % 4 === 0 ? { discountCode: "WELCOME10" } : {})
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
        currency: "USD",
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
    if (!/^(admin|service|payments)\.[a-zA-Z]+$/.test(method))
      throw Error("Unsupported demo operation")
    return call("manager", method, args)
  }
}
