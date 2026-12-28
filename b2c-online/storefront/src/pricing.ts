import { canSupply, offerFor, validQuantity, type Selection } from "../../arcubase/lib/offer"
import type { Catalog, Variant, CartLine } from "./store"
import { variantImage } from "./merchandising"
import { countries } from "./countries"

type Shop = Pick<Catalog["shop"], "currency" | "shippingMinor">
type CatalogOffer = {
  variantId: Variant["_id"]
  selection: Selection
  priceMinor: bigint
  currency: string
  inStock: boolean
}

export function sourceIds(v: Variant) {
  const rules = v.rules
  const sources = rules?.offers?.length
    ? rules.offers
    : rules?.routes?.length
      ? rules.routes
      : v.personalPrices
  return v.stocks
    .filter(
      ({ locationId }) => canSupply(rules, locationId) && sources.some((s) => s.locationId === locationId),
    )
    .map((s) => s.locationId)
}

export function catalogOffers(v: Variant, shop: Shop, preferredCountry = "US") {
  const { routes = [], offers = [], markets = [], minimum = 1n, requiresShipping } = v.rules ?? {}
  const choices: CatalogOffer[] = []
  function include(selection: Selection) {
    if (!canOrder(v, minimum, selection)) return
    const quote = quoteFor(v, minimum, selection, shop)
    if (quote)
      choices.push({
        variantId: v._id,
        selection,
        priceMinor: quote.priceMinor,
        currency: quote.currency,
        inStock: stockAt(v, selection) >= minimum,
      })
  }
  // Outside a configured market the same flat price applies to every destination.
  const destinations = new Set([
    preferredCountry,
    ...markets.map((m) => m.country).filter((code) => countries.includes(code)),
  ])
  if (markets.some((m) => m.country === preferredCountry)) {
    const other = countries.find((code) => !destinations.has(code))
    if (other) destinations.add(other)
  }
  const ids: Selection["locationId"][] = sourceIds(v)
  if (!offers.length && !routes.length && v.stocks.length) ids.push(undefined)
  for (const locationId of ids) {
    if (routes.length && requiresShipping !== false) {
      for (const route of routes) {
        if (route.locationId === locationId && countries.includes(route.country))
          include({ locationId, country: route.country, service: route.service })
      }
    } else {
      for (const country of destinations) include({ locationId, country })
    }
    if (offers.some((o) => o.locationId === locationId && o.pickup)) {
      for (const country of destinations) include({ locationId, country, pickup: true })
    }
  }
  return choices
}

export function displayPrice(choices: CatalogOffer[]) {
  const first = choices[0]
  if (!first || choices.some((o) => o.currency !== first.currency)) return
  const lowest = choices.reduce((a, b) =>
    b.priceMinor < a.priceMinor || (b.priceMinor === a.priceMinor && b.inStock && !a.inStock) ? b : a,
  )
  return { ...lowest, from: choices.some((o) => o.priceMinor > lowest.priceMinor) }
}

export function effectiveTiers(v: Variant, selection: Selection | undefined, shop: Shop) {
  const { minimum = 1n, increment = 1n, tiers = [] } = v.rules ?? {}
  const quantities = tiers.map(
    (t) => minimum + ((t.minimum - minimum + increment - 1n) / increment) * increment,
  )
  return [...new Set(quantities)]
    .sort((a, b) => Number(a - b))
    .flatMap((quantity) => {
      if (quantity <= minimum || !canOrder(v, quantity, selection)) return []
      const price = quoteFor(v, quantity, selection, shop)
      const previous = quoteFor(v, quantity - increment, selection, shop)
      return price && previous && price.priceMinor < previous.priceMinor
        ? [{ minimum: quantity, priceMinor: price.priceMinor }]
        : []
    })
}

export function quoteFor(v: Variant, quantity: bigint, selection: Selection | undefined, shop: Shop) {
  if (selection?.locationId && !v.stocks.some((s) => s.locationId === selection.locationId)) return
  try {
    return offerFor(v, quantity, selection, shop)
  } catch {
    return undefined
  }
}
export function stockAt(v: Variant, selection?: Selection) {
  if (!selection?.locationId) return v.available
  return v.stocks.find((row) => row.locationId === selection.locationId)?.available ?? 0n
}
export function canOrder(v: Variant, quantity: bigint, selection?: Selection) {
  return (
    validQuantity(v, quantity) &&
    (quantity <= stockAt(v, selection) || (!!v.rules?.allowBackorder && !selection?.pickup))
  )
}
export function lineDetails(catalog: Catalog, line: CartLine) {
  const { selection, quantity } = line
  const v = catalog.variants.find((v) => v._id === line.variantId)
  const product = catalog.products.find((p) => p._id === v?.productId)
  const price = v && quoteFor(v, quantity, selection, catalog.shop)
  const increment = v?.rules?.increment ?? 1n
  return {
    product,
    variant: v,
    image: variantImage(product, v),
    quoted: !!price,
    priceMinor: price?.priceMinor ?? 0n,
    currency: price?.currency ?? catalog.shop.currency,
    requiresShipping: price?.requiresShipping ?? true,
    valid: !!v && !!price && canOrder(v, quantity, selection),
    increment,
    minimum: v?.rules?.minimum ?? 1n,
    mayIncrease: !!v && canOrder(v, quantity + increment, selection),
    location: catalog.locations.find((l) => l._id === selection?.locationId)?.name,
    days: price?.days,
  }
}
