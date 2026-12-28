import type {
  Allocation,
  CancellationContext,
  CheckoutContext,
  FulfillmentContext,
  Inventory,
  QuantityLine,
} from "@arcubase-packages/ecommerce-shared"
import { Pipeline, type Middleware } from "@arcubase-packages/middleware"
import { runPricing, type SaleLine } from "./pricing.js"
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

type AllocationPlan = Omit<Allocation, "quantity"> & {
  quantity: bigint
  untracked?: boolean
  backordered?: bigint
  parts?: { inventoryLevelId: string; quantity: bigint }[]
}

export function allocateStock({ inventory, quote }: Pick<CheckoutContext, "inventory" | "quote">) {
  const levels = inventory
    .filter((s) => s.active)
    .sort((a, b) =>
      a.priority === b.priority
        ? a.code === b.code
          ? 0
          : a.code < b.code
            ? -1
            : 1
        : a.priority < b.priority
          ? -1
          : 1,
    )
  const remaining = new Map<string, bigint>()
  for (const level of levels) {
    if (remaining.has(level.inventoryLevelId))
      throw Error("Duplicate inventory level")
    remaining.set(level.inventoryLevelId, available(level))
  }
  const allocations: AllocationPlan[] = []
  // Reserve constrained locations before allowing flexible orders to split.
  const lines: SaleLine[] = [...quote.lines]
  const priority = (line: SaleLine) =>
    (line.selection?.locationId ? 0 : 2) + (line.bundle?.length ? 0 : 1)
  for (const {
    key,
    variantId,
    quantity,
    selection,
    bundle,
    untracked,
    allowBackorder,
  } of lines.sort((a, b) => priority(a) - priority(b))) {
    let needed = quantity
    const parts = bundle?.length ? bundle : [{ variantId, quantity: 1n }]
    const sources = levels.filter(
      (l) =>
        l.variantId === parts[0].variantId &&
        (!selection?.locationId || l.locationId === selection.locationId),
    )
    for (const { inventoryLevelId, locationId } of sources) {
      if (untracked) {
        allocations.push({
          key,
          inventoryLevelId,
          locationId,
          quantity: needed,
          untracked,
        })
        needed = 0n
        break
      }
      let count = needed
      const claims = []
      for (const part of parts) {
        const level = levels.find(
          (l) => l.variantId === part.variantId && l.locationId === locationId,
        )
        if (!level) {
          count = 0n
          break
        }
        const sets =
          remaining.get(level.inventoryLevelId)! / assertQuantity(part.quantity)
        if (sets < count) count = sets
        claims.push({
          inventoryLevelId: level.inventoryLevelId,
          quantity: part.quantity,
        })
      }
      if (!count) continue
      for (const part of claims)
        remaining.set(
          part.inventoryLevelId,
          assertAmount(
            remaining.get(part.inventoryLevelId)! - part.quantity * count,
          ),
        )
      allocations.push({
        key,
        inventoryLevelId,
        locationId,
        quantity: count,
        ...(bundle?.length ? { parts: claims } : {}),
      })
      needed -= count
      if (!needed) break
    }
    if (
      needed &&
      allowBackorder &&
      !selection?.pickup &&
      !bundle?.length &&
      sources.length
    ) {
      const { inventoryLevelId, locationId } = sources[0]
      const current = allocations.find(
        (a) => a.key === key && a.inventoryLevelId === inventoryLevelId,
      )
      if (current) {
        current.quantity += needed
        current.backordered = needed
      } else
        allocations.push({
          key,
          inventoryLevelId,
          locationId,
          quantity: needed,
          backordered: needed,
        })
      needed = 0n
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
