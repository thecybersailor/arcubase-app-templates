import type {
  Allocation,
  CancellationContext,
  CheckoutContext,
  FulfillmentContext,
  Inventory,
  QuantityLine,
} from "@arcubase-packages/ecommerce-shared"
import { Pipeline, type Middleware } from "@arcubase-packages/middleware"
import { runPricing } from "./pricing.js"
import { assertAmount, assertQuantity } from "./rules.js"

// Keep results outside the extension context. Short-circuiting cannot produce a commit plan.
async function plan<C, R>(
  input: C,
  steps: readonly Middleware<C>[],
  validate: (input: C) => Promise<R>,
) {
  const pipeline = new Pipeline<C>()
  for (const step of steps) pipeline.use(step)
  let result: R | undefined
  pipeline.use({
    name: "validatePlan",
    async handle(context) {
      result = await validate(context)
    },
  })
  await pipeline.execute(input)
  if (result === undefined) throw Error("No validated commerce plan")
  return result
}

function available(level: Pick<Inventory, "committed" | "onHand">) {
  return assertAmount(
    assertAmount(level.onHand) - assertAmount(level.committed),
  )
}

function allocateStock({ inventory, quote }: CheckoutContext) {
  const levels = inventory
    .filter((s) => s.active)
    .sort((a, b) =>
      a.priority !== b.priority
        ? a.priority < b.priority
          ? -1
          : 1
        : a.code === b.code
          ? 0
          : a.code < b.code
            ? -1
            : 1,
    )
  const remaining = new Map<string, bigint>()
  for (const level of levels) {
    if (remaining.has(level.inventoryLevelId))
      throw Error("Duplicate inventory level")
    remaining.set(level.inventoryLevelId, available(level))
  }
  const allocations: Allocation[] = []
  for (const { key, variantId, quantity } of quote.lines) {
    let needed = quantity
    for (const level of levels) {
      if (level.variantId !== variantId) continue
      const { inventoryLevelId, locationId } = level
      const stock = remaining.get(inventoryLevelId)!
      if (!stock) continue
      const allocated = needed < stock ? needed : stock
      allocations.push({
        key,
        inventoryLevelId,
        locationId,
        quantity: allocated,
      })
      remaining.set(inventoryLevelId, stock - allocated)
      needed -= allocated
      if (!needed) break
    }
    if (needed) throw Error("Insufficient inventory")
  }
  return allocations
}

export function runCheckout(
  input: CheckoutContext,
  steps: readonly Middleware<CheckoutContext>[] = [],
) {
  return plan(input, steps, async (context) => {
    if (assertAmount(context.cartVersion) !== context.expectedVersion)
      throw Error("Cart version changed")
    const pricing = await runPricing(context.quote, context.calculators)
    if (pricing.confirmation !== context.confirmation)
      throw Error("Quote changed")
    if (!pricing.totalMinor) throw Error("Expected a positive order total")
    return { pricing, allocations: allocateStock(context) }
  })
}

function indexLines<T extends QuantityLine>(lines: readonly T[]) {
  if (!lines.length) throw Error("Expected line items")
  const indexed = new Map<string, T>()
  for (const line of lines) {
    if (!line.key.trim() || indexed.has(line.key))
      throw Error("Invalid or duplicate line key")
    assertQuantity(line.quantity)
    indexed.set(line.key, line)
  }
  return indexed
}

export function runFulfillment(
  input: FulfillmentContext,
  steps: readonly Middleware<FulfillmentContext>[] = [],
) {
  return plan(
    input,
    steps,
    async ({ paid, status, locationId, lines, shipments }) => {
      if (!paid || status !== "open" || !locationId.trim())
        throw Error("Fulfillment unavailable")
      const tasks = indexLines(lines)
      const requested = indexLines(shipments)
      for (const key of requested.keys())
        if (!tasks.has(key)) throw Error("Unknown fulfillment line")
      let closed = true
      for (const line of lines) {
        if (line.locationId !== locationId)
          throw Error("Wrong fulfillment location")
        const remaining = assertAmount(
          line.quantity - assertAmount(line.fulfilledQuantity),
        )
        const sent = requested.get(line.key)?.quantity ?? 0n
        available(line)
        if (sent > remaining || sent > line.committed)
          throw Error("Invalid shipment quantity")
        if (sent !== remaining) closed = false
      }
      return { closed, shipments: [...shipments] }
    },
  )
}

export function runCancellation(
  input: CancellationContext,
  steps: readonly Middleware<CancellationContext>[] = [],
) {
  return plan(
    input,
    steps,
    async ({
      fulfilledQuantity,
      paymentPending,
      paidMinor,
      allocatedMinor,
      lines,
    }) => {
      if (fulfilledQuantity !== 0n) throw Error("Cannot cancel a shipped order")
      if (paymentPending) throw Error("Payment unresolved")
      const refundMinor = assertAmount(
        assertAmount(paidMinor) - assertAmount(allocatedMinor),
      )
      return { refundMinor, releases: [...indexLines(lines).values()] }
    },
  )
}
