import { v } from "arcubase/values"
import { options, selected } from "./values.js"
const text = v.optional(v.string())
const amount = v.optional(v.int64())
const flag = v.optional(v.boolean())
const locationId = v.id("locations")
const priceMinor = v.int64()
const parameters = v.optional(v.array(v.object({ name: v.string(), value: v.string() })))
const section = { title: v.string(), content: v.string() }
export const sharedContentFields = {
  ...section,
  translations: v.optional(v.array(v.object({ locale: v.string(), ...section }))),
}
export const definitions = v.array(
  v.object({
    name: v.string(),
    group: v.string(),
    kind: v.union(v.literal("text"), v.literal("number"), v.literal("choice")),
    unit: text,
    choices: v.optional(v.array(v.string())),
  }),
)
const detailFields = {
  brand: text,
  subtitle: text,
  productType: text,
  category: text,
  seoTitle: text,
  seoDescription: text,
  sizeGuide: text,
  sharedContent: v.optional(
    v.array(
      v.object({
        contentId: v.id("sharedContents"),
        placement: v.union(v.literal("sizeGuide"), v.literal("section"), v.literal("guarantee")),
      }),
    ),
  ),
  media: v.optional(
    v.array(
      v.object({
        url: v.string(),
        storageId: v.optional(v.id("_storage")),
        kind: v.union(v.literal("image"), v.literal("video")),
        alt: v.string(),
        poster: text,
        option: text,
        value: text,
      }),
    ),
  ),
  swatches: v.optional(
    v.array(v.object({ option: v.string(), value: v.string(), color: text, image: text })),
  ),
  parameters,
  sections: v.optional(v.array(v.object({ ...section, hidden: flag }))),
  guarantees: v.optional(v.array(v.object(section))),
  relatedIds: v.optional(v.array(v.id("products"))),
  group: text,
  groupLabel: text,
  channels: v.optional(
    v.array(v.object({ name: v.string(), published: v.boolean(), externalId: text, error: text })),
  ),
  translations: v.optional(
    v.array(
      v.object({
        locale: v.string(),
        title: text,
        description: text,
        subtitle: text,
        options: v.optional(
          v.array(v.object({ source: v.string(), text: v.string(), option: text })),
        ),
      }),
    ),
  ),
}
export const details = v.optional(v.object(detailFields))
export const rules = v.optional(
  v.object({
    position: amount,
    parameters,
    weightGrams: amount,
    requiresShipping: flag,
    minimum: amount,
    maximum: amount,
    increment: amount,
    tiers: v.optional(v.array(v.object({ minimum: v.int64(), priceMinor }))),
    unit: text,
    unitQuantity: amount,
    tracked: flag,
    allowBackorder: flag,
    taxable: flag,
    origin: text,
    hsCode: text,
    bundle: v.optional(
      v.array(v.object({ variantId: v.id("productVariants"), quantity: v.int64() })),
    ),
    offers: v.optional(v.array(v.object({ locationId, priceMinor, pickup: text }))),
    routes: v.optional(
      v.array(
        v.object({
          locationId,
          country: v.string(),
          service: v.string(),
          firstMinor: v.int64(),
          additionalMinor: v.int64(),
          days: v.string(),
        }),
      ),
    ),
    markets: v.optional(
      v.array(
        v.object({ country: v.string(), currency: v.string(), priceMinor, taxBps: v.int64() }),
      ),
    ),
  }),
)
export const privateTerms = v.optional(
  v.object({
    costMinor: amount,
    supplier: text,
    customerPrices: v.optional(
      v.array(
        v.object({ customerId: v.id("customers"), priceMinor, locationId: v.optional(locationId) }),
      ),
    ),
  }),
)
export const categoryArgs = { path: v.string(), definitions }
export const saveArgs = {
  productId: v.optional(v.id("products")),
  title: v.string(),
  handle: text,
  description: v.string(),
  status: v.union(v.literal("active"), v.literal("draft"), v.literal("archived")),
  details: v.optional(v.object({ ...detailFields, tags: v.optional(v.array(v.string())) })),
  options,
  collectionIds: v.array(v.id("collections")),
  variants: v.array(
    v.object({
      variantId: v.optional(v.id("productVariants")),
      sku: v.string(),
      barcode: text,
      imageUrl: text,
      selectedOptions: selected,
      priceMinor,
      compareAtMinor: amount,
      active: v.boolean(),
      rules,
      privateTerms,
      stock: v.optional(
        v.array(v.object({ locationId, onHand: v.int64(), expectedOnHand: amount })),
      ),
    }),
  ),
}
