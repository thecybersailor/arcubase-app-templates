import { v } from "arcubase/values"
export const attachment = v.object({ name: v.string(), data: v.string() })
export const address = v.object({
  recipient: v.string(),
  phone: v.string(),
  countryCode: v.string(),
  region: v.optional(v.string()),
  city: v.string(),
  line1: v.string(),
  line2: v.optional(v.string()),
  postalCode: v.optional(v.string()),
})
export const options = v.array(v.object({ name: v.string(), values: v.array(v.string()) }))
export const selected = v.array(v.object({ name: v.string(), value: v.string() }))
export const components = v.array(
  v.object({
    step: v.string(),
    version: v.string(),
    stage: v.union(
      v.literal("base"),
      v.literal("discount"),
      v.literal("shipping"),
      v.literal("tax"),
    ),
    basisJson: v.string(),
    basisMinor: v.int64(),
    deltaMinor: v.int64(),
  }),
)
export const discountRule = v.union(
  v.object({ kind: v.literal("fixed"), amountMinor: v.int64() }),
  v.object({ kind: v.literal("percentage"), basisPoints: v.int64() }),
)
