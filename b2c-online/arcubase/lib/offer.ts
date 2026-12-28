import type { PriceLine } from "@arcubase-packages/ecommerce-shared"
import type { Doc, Id } from "../_generated/dataModel.js"

export type Selection = NonNullable<Doc<"cartLines">["selection"]>
type Variant = Pick<Doc<"productVariants">, "_id" | "rules">
type Price = Pick<Doc<"productVariants">, "priceMinor" | "rules"> & {
  personalPrices?: readonly { priceMinor: bigint; locationId?: Id<"locations"> }[]
}
type Stock = { variantId: string; locationId: string; available: bigint }

const unlimited = 9223372036854775807n
export function canSupply(rules: Variant["rules"], id: string) {
  const { offers, routes, requiresShipping } = rules ?? {}
  const source = offers?.find((o) => o.locationId === id)
  if (offers?.length && !source) return false
  return (
    !!source?.pickup ||
    requiresShipping === false ||
    !routes?.length ||
    routes.some((r) => r.locationId === id)
  )
}

export function availableFor(
  variant: Variant,
  variants: readonly Variant[],
  stocks: readonly Stock[],
  active: ReadonlySet<string>,
  locationId?: string,
) {
  const parts = variant.rules?.bundle
  if (locationId && !canSupply(variant.rules, locationId)) return 0n
  if (variant.rules?.tracked === false && !parts?.length)
    return locationId || [...active].some((id) => canSupply(variant.rules, id)) ? unlimited : 0n
  const rows = stocks.filter((s) =>
    locationId ? s.locationId === locationId : canSupply(variant.rules, s.locationId),
  )
  if (!parts?.length) {
    return rows.reduce(
      (sum, row) => (row.variantId === variant._id ? sum + row.available : sum),
      0n,
    )
  }
  if (
    parts.some(
      (p) =>
        !variants.some(
          (v) =>
            v._id === p.variantId &&
            v.rules?.tracked !== false &&
            !v.rules?.allowBackorder &&
            !v.rules?.bundle?.length,
        ),
    )
  )
    return 0n
  // A set must be picked in full at one location.
  let total = 0n
  for (const id of new Set(rows.map((s) => s.locationId))) {
    let sets = unlimited
    for (const part of parts) {
      const count =
        rows.find((s) => s.locationId === id && s.variantId === part.variantId)?.available ?? 0n
      if (count / part.quantity < sets) sets = count / part.quantity
    }
    total += sets
  }
  return total
}

export function validQuantity({ rules }: Pick<Variant, "rules">, quantity: bigint) {
  const min = rules?.minimum ?? 1n
  return (
    quantity >= min &&
    quantity <= (rules?.maximum ?? unlimited) &&
    (quantity - min) % (rules?.increment ?? 1n) === 0n
  )
}

export function offerFor(
  variant: Price,
  quantity: bigint,
  selection: Selection | undefined,
  shop: { currency: string; shippingMinor: bigint },
) {
  if (!validQuantity(variant, quantity)) throw Error("Invalid purchase quantity")
  const { rules, personalPrices } = variant
  const { locationId, country, service, pickup } = selection ?? {}
  const destination = country?.trim().toUpperCase()
  const market = rules?.markets?.find((m) => m.country === destination)
  const offer = rules?.offers?.find((o) => o.locationId === locationId)
  if (rules?.offers?.length && !offer) throw Error("Select an available location")
  if (pickup && !offer?.pickup) throw Error("Pickup unavailable")
  const requiresShipping = rules?.requiresShipping !== false && !pickup
  const route = rules?.routes?.find(
    (r) => r.locationId === locationId && r.country === destination && r.service === service,
  )
  if (requiresShipping && rules?.routes?.length && !route)
    throw Error("Select an available shipping route")
  if (service && (!requiresShipping || !route)) throw Error("Invalid shipping route")
  const personal =
    personalPrices?.find((p) => p.locationId === locationId) ??
    personalPrices?.find((p) => !p.locationId)
  let priceMinor = personal?.priceMinor ?? offer?.priceMinor ?? variant.priceMinor
  let priceBasis: PriceLine["priceBasis"] = personal
    ? { source: "customer", locationId: personal.locationId }
    : offer
      ? { source: "location", locationId: offer.locationId }
      : { source: "catalog" }
  for (const tier of rules?.tiers ?? []) {
    if (quantity >= tier.minimum && tier.priceMinor < priceMinor) {
      priceMinor = tier.priceMinor
      priceBasis = { source: "tier", minimum: tier.minimum }
    }
  }
  if (market) {
    priceMinor = market.priceMinor
    priceBasis = { source: "market", country: market.country, currency: market.currency }
  }
  const currency = market?.currency ?? shop.currency
  if (currency !== shop.currency && requiresShipping && !route && shop.shippingMinor)
    throw Error("Missing market shipping rate")
  const shippingMinor = !requiresShipping
    ? 0n
    : route
      ? route.firstMinor + (quantity - 1n) * route.additionalMinor
      : shop.shippingMinor
  const shippingBasis: PriceLine["shippingBasis"] = !requiresShipping
    ? { source: pickup ? "pickup" : "none" }
    : route
      ? {
          source: "route",
          locationId: route.locationId,
          country: route.country,
          service: route.service,
          firstMinor: route.firstMinor,
          additionalMinor: route.additionalMinor,
          shippingMinor,
        }
      : { source: "flat", flatMinor: shippingMinor }
  return {
    priceMinor,
    priceBasis,
    shippingBasis,
    currency,
    shippingMinor,
    taxBps: rules?.taxable === false ? 0n : (market?.taxBps ?? 0n),
    days: pickup ? offer?.pickup : route?.days,
    requiresShipping,
  }
}

export function readyFor(line: Doc<"fulfillmentOrderLines">, level?: Doc<"inventoryLevels">) {
  const remaining = line.quantity - line.fulfilledQuantity
  const pending = line.backordered ?? 0n
  if (!pending) return remaining
  const available = level ? level.onHand - level.committed : 0n
  return remaining - pending + (available < pending ? available : pending)
}
