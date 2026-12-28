import type {
  PriceCalculator,
  PriceDelta,
  Quote,
  PricingContext,
  PricingResult,
  PricedItem,
} from "@arcubase-packages/ecommerce-shared"
import { Pipeline, type Middleware } from "@arcubase-packages/middleware"
import { defineRetailExtensions } from "./extensions.js"
import { assertAmount, assertQuantity } from "./rules.js"

export const orderDiscount: PriceCalculator = {
  code: "orderDiscount",
  version: "1",
  stage: "discount",
  priority: 10,
  calculate({ lines, discount }) {
    if (!discount) return []
    const subtotal = assertAmount(
      lines.reduce((sum, l) => sum + l.currentMinor, 0n),
    )
    if (!subtotal) return []
    const fixed = discount.kind === "fixed"
    const rate = fixed
      ? assertAmount(discount.amountMinor)
      : assertAmount(discount.basisPoints)
    if (!fixed && rate > 10000n) throw Error("Invalid discount percentage")
    const amount = fixed
      ? rate > subtotal
        ? subtotal
        : rate
      : (subtotal * rate) / 10000n
    const shares = lines.map(({ key, currentMinor }, position) => {
      const weighted = currentMinor * amount
      return {
        key,
        position,
        basisMinor: currentMinor,
        share: weighted / subtotal,
        remainder: weighted % subtotal,
      }
    })
    let left = amount - shares.reduce((sum, s) => sum + s.share, 0n)
    const ranked = [...shares].sort((a, b) =>
      a.remainder === b.remainder
        ? a.position - b.position
        : a.remainder > b.remainder
          ? -1
          : 1,
    )
    for (const row of ranked) {
      if (!left) break
      row.share++
      left--
    }
    const basisJson = JSON.stringify({
      code: discount.code,
      kind: discount.kind,
      value: rate.toString(),
      subtotal: subtotal.toString(),
    })
    return shares
      .filter((s) => s.share > 0n)
      .map(({ key, basisMinor, share }) => ({
        key,
        basisMinor,
        deltaMinor: -share,
        basisJson,
      }))
  },
}

export const flatShipping: PriceCalculator = {
  code: "flatShipping",
  version: "1",
  stage: "shipping",
  priority: 10,
  calculate({ shippingMinor, lines }) {
    let flatMinor: bigint | undefined
    const basis = lines.map(({ key, quantity, shippingBasis }) => {
      if (shippingBasis?.source === "flat") {
        flatMinor = shippingBasis.flatMinor
        return { key, quantity, source: "flat" }
      }
      return { key, quantity, ...shippingBasis }
    })
    return [
      {
        key: "shipping",
        basisMinor: shippingMinor,
        deltaMinor: shippingMinor,
        basisJson: JSON.stringify(
          { flatMinor, lines: basis },
          (_, value) => (typeof value === "bigint" ? String(value) : value),
        ),
      },
    ]
  },
}

function merge(item: PricedItem, step: PriceCalculator, delta: PriceDelta) {
  const { basisMinor, deltaMinor, basisJson } = delta
  const { stage, version, code } = step
  assertAmount(basisMinor)
  if (
    typeof deltaMinor !== "bigint" ||
    typeof basisJson !== "string" ||
    (stage === "shipping") !== (item.kind === "shipping") ||
    (stage === "base" && deltaMinor < 0n) ||
    (stage === "discount" && deltaMinor > 0n)
  )
    throw Error("Invalid price change")
  JSON.parse(basisJson)
  item.netMinor = assertAmount(item.netMinor + deltaMinor)
  item.components.push({
    step: code,
    version,
    stage,
    basisMinor,
    deltaMinor,
    basisJson,
  })
}

function pricingStep(step: PriceCalculator): Middleware<PricingContext> {
  return {
    name: step.code,
    async handle({ quote, items }, next) {
      const lines = quote.lines.map((line) => ({
        ...line,
        currentMinor: items.get(line.key)!.netMinor,
      }))
      const changes = step.calculate({
        ...quote,
        lines,
        destination: { ...quote.destination },
        ...(quote.discount ? { discount: { ...quote.discount } } : {}),
      })
      const seen = new Set<string>()
      for (const delta of changes) {
        const item = items.get(delta.key)
        if (!item || seen.has(delta.key))
          throw Error("Unknown or duplicate price key")
        seen.add(delta.key)
        merge(item, step, delta)
      }
      await next()
    },
  }
}

export type SaleLine = Quote["lines"][number] & {
  selection?: {
    locationId?: string
    pickup?: boolean
    service?: string
    country?: string
  }
  taxBps?: bigint
  bundle?: readonly { variantId: string; quantity: bigint }[]
  untracked?: boolean
  allowBackorder?: boolean
}
export type SaleQuote = Omit<Quote, "lines"> & { lines: readonly SaleLine[] }

export async function runPricing(
  quote: SaleQuote,
  calculators: readonly PriceCalculator[],
): Promise<PricingResult & { taxMinor: bigint }> {
  if (!quote.currency.trim() || !quote.lines.length)
    throw Error("Missing currency or order lines")
  const items = new Map<string, PricedItem>()
  for (const {
    key,
    unitPriceMinor,
    currentMinor,
    quantity,
    variantId,
  } of quote.lines) {
    if (
      !key.trim() ||
      !variantId.trim() ||
      key === "shipping" ||
      items.has(key) ||
      currentMinor !== 0n
    )
      throw Error("Invalid quote line")
    assertQuantity(quantity)
    items.set(key, {
      key,
      kind: "merchandise",
      unitPriceMinor: assertAmount(unitPriceMinor),
      components: [],
      netMinor: 0n,
    })
  }
  items.set("shipping", {
    key: "shipping",
    kind: "shipping",
    unitPriceMinor: assertAmount(quote.shippingMinor),
    components: [],
    netMinor: 0n,
  })
  const sorted = defineRetailExtensions({
    calculators,
    gateways: [],
    tracking: [],
    actions: [],
  }).calculators
  const pipeline = new Pipeline<PricingContext>()
  for (const step of sorted) pipeline.use(pricingStep(step))
  await pipeline.execute({ items, quote })
  let itemsMinor = 0n,
    discountMinor = 0n,
    totalMinor = 0n
  for (const item of items.values()) {
    const required = item.kind === "merchandise" ? "base" : "shipping"
    if (!item.components.some((c) => c.stage === required))
      throw Error("Missing price component")
    totalMinor = assertAmount(totalMinor + item.netMinor)
    for (const change of item.components) {
      if (change.stage === "base")
        itemsMinor = assertAmount(itemsMinor + change.deltaMinor)
      if (change.stage === "discount")
        discountMinor = assertAmount(discountMinor - change.deltaMinor)
    }
  }
  // Each line owns its post-discount tax so quantity refunds include it.
  let taxMinor = 0n
  for (const line of quote.lines) {
    if (!line.taxBps) continue
    const item = items.get(line.key)!
    const tax = assertAmount(
      (item.netMinor * assertAmount(line.taxBps) + 5000n) / 10000n,
    )
    item.components.push({
      step: "marketTax",
      version: "1",
      stage: "tax",
      basisMinor: item.netMinor,
      deltaMinor: tax,
      basisJson: JSON.stringify({ taxBps: String(line.taxBps) }),
    })
    item.netMinor = assertAmount(item.netMinor + tax)
    totalMinor = assertAmount(totalMinor + tax)
    taxMinor += tax
  }
  const shippingMinor = items.get("shipping")!.netMinor
  if (totalMinor !== itemsMinor - discountMinor + shippingMinor + taxMinor)
    throw Error("Inconsistent pricing totals")
  const result = {
    currency: quote.currency,
    itemsMinor,
    discountMinor,
    shippingMinor,
    totalMinor,
    taxMinor,
    items: [...items.values()],
  }
  const confirmation = JSON.stringify(
    [
      quote.currency,
      quote.destination,
      quote.discount,
      ...quote.lines,
      ...result.items.map((i) => [i.key, i.unitPriceMinor, i.netMinor]),
      itemsMinor,
      discountMinor,
      totalMinor,
    ],
    (_, v) => (typeof v === "bigint" ? v.toString() : v),
  )
  return { ...result, confirmation }
}
