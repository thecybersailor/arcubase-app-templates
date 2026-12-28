import assert from "node:assert/strict"
import test from "node:test"
import {
  matchesDestination,
  categoryPaths,
  optionVariant,
  gallery,
  localize,
  summary,
} from "../../storefront/src/merchandising.ts"

const options = [
  { name: "Color", values: ["Red", "Blue"] },
  { name: "Size", values: ["S", "M"] },
]
const variant = (color, size, available) => ({
  selectedOptions: [
    { name: "Color", value: color },
    { name: "Size", value: size },
  ],
  available,
})
const redS = variant("Red", "S", 5n),
  redM = variant("Red", "M", 1n),
  blueM = variant("Blue", "M", 0n)
const variants = [redS, redM, blueM]
const available = (v) => v.available > 0n

test("selecting a color preserves size when possible and distinguishes sold out from missing", () => {
  assert.equal(optionVariant(options, variants, redS, 0, "Blue", available), blueM)
  assert.equal(optionVariant(options, variants, blueM, 1, "S", available), undefined)
  assert.equal(optionVariant(options, variants, blueM, 0, "Red", available), redM)
})
test("only selected option media and common media follow the variant image", () => {
  const media = [
    { kind: "video", url: "walkthrough" },
    { option: "Color", value: "Red", url: "red" },
    { option: "Color", value: "Blue", url: "blue" },
  ]
  const p = { details: { media }, imageUrls: ["red", "blue"] }
  assert.deepEqual(
    gallery(p, { ...redS, imageUrl: "front" }).map((m) => m.url),
    ["front", "walkthrough", "red"],
  )
  assert.deepEqual(
    gallery(p, { ...blueM, imageUrl: "blue" }).map((m) => m.url),
    ["blue", "walkthrough"],
  )
})
test("translations fall back field by field and do not change the option key", () => {
  const p = {
    title: "Tee",
    description: "Cotton",
    details: { translations: [{ locale: "zh-CN", title: "短袖", options: [{ source: "Red", text: "红" }] }] },
  }
  const zh = localize(p, true)
  assert.equal(zh.title, "短袖")
  assert.equal(zh.description, "Cotton")
  assert.equal(zh.option("Red"), "红")
  assert.equal(zh.option("S"), "S")
  assert.equal(localize(p, false).title, "Tee")
})
test("search and metadata use plain text without media URLs or markdown formatting", () => {
  assert.equal(summary("**Cotton**\n- Woven\n![front](https://example.org/red.jpg)"), "Cotton Woven front")
})
test("category navigation works with compact and spaced paths", () => {
  assert.deepEqual(categoryPaths("Living/Lamps / Desk"), [
    "Living",
    "Living / Lamps",
    "Living / Lamps / Desk",
  ])
})
test("source-bound minimum must be available at one offered location", () => {
  const v = {
    ...mug,
    available: 10n,
    rules: { minimum: 5n, offers: [{ locationId: "a", priceMinor: 1000n }] },
    stocks: [
      { locationId: "a", available: 2n },
      { locationId: "b", available: 8n },
    ],
  }
  assert.deepEqual(pricing.catalogOffers(v, shop), [])
  assert.equal(
    pricing.catalogOffers({ ...v, rules: { ...v.rules, allowBackorder: true } }, shop)[0].inStock,
    false,
  )
})
test("a variant never falls back to another color", () => {
  const cover = { url: "red", kind: "image", option: "Color", value: "Red" }
  assert.deepEqual(gallery({ details: { media: [cover] } }, blueM), [])
})
test("a route locks its destination, a market locks only prices that would change", () => {
  const line = { selection: { country: "CA", service: "Ground" } }
  assert.equal(matchesDestination(line, "US"), false)
  assert.equal(matchesDestination(line, "CA"), true)
  const us = { country: "US" }
  assert.equal(
    matchesDestination({ selection: { country: "CA" }, variant: { rules: { markets: [us] } } }, "US"),
    false,
  )
  assert.equal(
    matchesDestination({ selection: { country: "CA" }, variant: { rules: { markets: [us] } } }, "FR"),
    true,
  )
})

test("option translations prefer the selected dimension and fall back to generic rows", () => {
  const options = [
    { option: "Length", source: "M", text: "Middle" },
    { option: "Size", source: "M", text: "Medium" },
    { source: "M", text: "Standard" },
  ]
  const product = { details: { translations: [{ locale: "en", options }] } }
  const { option } = localize(product, false)
  assert.equal(option("M", "Size"), "Medium")
  assert.equal(option("M", "Length"), "Middle")
  assert.equal(option("M", "Width"), "Standard")
  assert.equal(option("M"), "Standard")
})

test("shared content follows placement and reference order with field-level language fallback", () => {
  const sharedContent = [
    { placement: "sizeGuide", contentId: "size" },
    { placement: "section", contentId: "care" },
    { placement: "section", contentId: "size" },
    { placement: "guarantee", contentId: "care" },
  ]
  const sharedContents = [
    { _id: "size", title: "Measurements", content: "38 cm" },
    {
      _id: "care",
      title: "Care",
      content: "Cold wash",
      translations: [{ locale: "en-US", title: "Washing", content: "" }],
    },
    { _id: "other", title: "Unrelated", content: "Other" },
  ]
  const { shared } = localize({ details: { sharedContent } }, false, sharedContents)
  const size = { title: "Measurements", content: "38 cm" }
  const care = { title: "Washing", content: "Cold wash" }
  assert.deepEqual(shared?.sizeGuide, [size])
  assert.deepEqual(shared.section, [care, size])
  assert.deepEqual(shared.guarantee, [care])
})

test("only public Arcubase media use the configured backend origin", (t) => {
  const original = process.env.NEXT_PUBLIC_ARCUBASE_URL
  t.after(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_ARCUBASE_URL
    else process.env.NEXT_PUBLIC_ARCUBASE_URL = original
  })
  process.env.NEXT_PUBLIC_ARCUBASE_URL = "https://storage.example.org/"
  const media = [
    { url: "/v1/storage/public/video", poster: "/v1/storage/public/poster", kind: "video" },
    { url: "/cover.jpg" },
    { url: "https://cdn.example.org/cover.jpg" },
  ]
  const photos = gallery({ details: { media } }, { imageUrl: "/v1/storage/public/front" })
  assert.equal(photos[0].url, "https://storage.example.org/v1/storage/public/front")
  assert.equal(photos[1].poster, "https://storage.example.org/v1/storage/public/poster")
  assert.equal(photos[1].url, "https://storage.example.org/v1/storage/public/video")
  assert.equal(photos[2].url, media[1].url)
  assert.equal(photos[3].url, media[2].url)
})

// Resolve the storefront's extensionless TypeScript imports outside the Next.js bundler.
const { registerHooks } = await import("node:module")
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier.startsWith(".") && !specifier.endsWith(".ts") ? specifier + ".ts" : specifier,
      context,
    )
  },
})
const pricing = await import("../../storefront/src/pricing.ts")
hooks.deregister()
const shop = { currency: "USD", shippingMinor: 0n }
const mug = {
  ...redS,
  _id: "mug",
  productId: "p",
  priceMinor: 1000n,
  personalPrices: [],
  stocks: [
    { locationId: "a", available: 3n },
    { locationId: "b", available: 2n },
  ],
}
test("personal prices include a location-free choice and suppress more expensive tiers", () => {
  const v = {
    ...mug,
    personalPrices: [{ locationId: "a", priceMinor: 700n }],
    rules: {
      tiers: [
        { minimum: 2n, priceMinor: 800n },
        { minimum: 3n, priceMinor: 600n },
      ],
    },
  }
  const offers = pricing.catalogOffers(v, shop)
  assert.deepEqual(
    offers.map((o) => o.priceMinor),
    [700n, 1000n],
  )
  assert.equal(pricing.displayPrice(offers).from, true)
  assert.deepEqual(pricing.effectiveTiers(v, offers[0].selection, shop), [{ minimum: 3n, priceMinor: 600n }])
  assert.equal(pricing.quoteFor(v, 1n, offers[1].selection, shop).priceMinor, 1000n)
})
test("catalog excludes unreachable and depleted sources and separates currencies", () => {
  const offers = [
    { locationId: "a", priceMinor: 500n },
    { locationId: "b", priceMinor: 1000n },
  ]
  const routes = [{ locationId: "b", country: "US", service: "Ground", firstMinor: 0n, additionalMinor: 0n }]
  const v = { ...mug, rules: { offers, routes } }
  assert.deepEqual(
    pricing.catalogOffers(v, shop).map((o) => o.priceMinor),
    [1000n],
  )
  const empty = { ...v, stocks: [{ locationId: "b", available: 0n }] }
  assert.deepEqual(pricing.catalogOffers(empty, shop), [])
  assert.equal(
    pricing.catalogOffers({ ...empty, rules: { ...v.rules, allowBackorder: true } }, shop)[0].inStock,
    false,
  )
  const markets = [{ country: "CA", currency: "CAD", priceMinor: 800n }]
  assert.equal(pricing.displayPrice(pricing.catalogOffers({ ...mug, rules: { markets } }, shop)), undefined)
})
test("bag images use matching photos and inactive locations invalidate the quote", () => {
  const product = {
    _id: "p",
    imageUrls: ["red"],
    details: { media: [{ kind: "image", option: "Color", value: "Red", url: "red" }] },
  }
  const line = pricing.lineDetails(
    { shop, variants: [{ ...mug, ...blueM }], products: [product], locations: [] },
    { variantId: "mug", quantity: 1n, selection: { locationId: "inactive" } },
  )
  assert.equal(line.image, "")
  assert.equal(line.quoted, false)
})

test("equal pricing favors stock on hand and a pickup-only location needs stock", () => {
  const offers = [
    { locationId: "a", priceMinor: 1000n, pickup: "Today" },
    { locationId: "b", priceMinor: 1000n },
  ]
  const routes = [{ locationId: "b", country: "US", service: "Ground", firstMinor: 0n, additionalMinor: 0n }]
  const v = {
    ...mug,
    rules: { offers, routes, allowBackorder: true },
    stocks: [
      { locationId: "a", available: 3n },
      { locationId: "b", available: 0n },
    ],
  }
  assert.equal(pricing.displayPrice(pricing.catalogOffers(v, shop)).selection.pickup, true)
  const reversed = { ...v, stocks: [...v.stocks].reverse() }
  assert.equal(pricing.displayPrice(pricing.catalogOffers(reversed, shop)).inStock, true)
  const empty = { ...v, stocks: [{ locationId: "a", available: 0n }] }
  assert.deepEqual(pricing.catalogOffers(empty, shop), [])
})

test("bag and order thumbnails prefer matching photos and explicit variant images", () => {
  const product = {
    _id: "p",
    imageUrls: ["red"],
    details: {
      media: [
        { kind: "image", url: "common" },
        { kind: "image", option: "Color", value: "Red", url: "red" },
        { kind: "image", option: "Color", value: "Blue", url: "blue" },
      ],
    },
  }
  const thumbnail = (v) =>
    pricing.lineDetails(
      { shop, variants: [v], products: [product], locations: [] },
      { variantId: "mug", quantity: 1n },
    ).image
  assert.equal(thumbnail(mug), "red")
  assert.equal(thumbnail({ ...mug, ...blueM }), "blue")
  assert.equal(thumbnail({ ...mug, ...blueM, imageUrl: "front" }), "front")
})
