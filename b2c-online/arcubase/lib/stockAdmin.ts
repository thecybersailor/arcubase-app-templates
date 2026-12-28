import type { MutationCtx } from "../_generated/server.js"
import type { Id } from "../_generated/dataModel.js"
import { components } from "../_generated/api.js"
import { check, staff } from "./access.js"

type StockChange = {
  variantId: Id<"productVariants">
  locationId: Id<"locations">
  onHand: bigint
  expectedOnHand: bigint
}

export async function setStockHandler(
  ctx: MutationCtx,
  { variantId, locationId, onHand, expectedOnHand }: StockChange,
) {
  const actor = await staff(ctx)
  const item = await ctx.db.get("productVariants", variantId)
  const location = await ctx.db.get("locations", locationId)
  check(item && location?.active, "Invalid inventory item")
  const row = await ctx.db
    .query("inventoryLevels")
    .withIndex("by_variantId_locationId", (q) =>
      q.eq("variantId", variantId).eq("locationId", locationId),
    )
    .unique()
  check(
    (row?.onHand ?? 0n) === expectedOnHand && onHand >= (row?.committed ?? 0n),
    "Stock changed or below committed quantity",
  )
  if (row) await ctx.db.patch("inventoryLevels", row._id, { onHand })
  else await ctx.db.insert("inventoryLevels", { variantId, locationId, onHand, committed: 0n })
  if (expectedOnHand !== onHand)
    await ctx.runMutation(components.auditlog.api.record, {
      actor: { type: "user", id: actor._id },
      source: "admin",
      result: "success",
      action: "inventory.adjusted",
      summary: item.sku,
      targets: [
        { type: "variant", id: variantId },
        { type: "location", id: locationId },
      ],
      details: { location: location.code, before: expectedOnHand, after: onHand },
    })
}
