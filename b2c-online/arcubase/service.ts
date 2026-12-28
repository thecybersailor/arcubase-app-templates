import { v } from "arcubase/values"
import { mutation } from "./_generated/server.js"
import { executeService } from "./lib/funds.js"

const request = {
  reason: v.string(),
  requestKey: v.string(),
  publicNote: v.optional(v.string()),
}
const byOrder = { ...request, orderId: v.id("orders") }
const byCustomer = { ...request, customerId: v.id("customers") }
export const cancel = mutation({
  args: byOrder,
  handler: (ctx, args) => executeService(ctx, "cancel", args),
})
export const refund = mutation({
  args: {
    ...byOrder,
    lines: v.array(
      v.object({
        amountItemId: v.id("orderAmountItems"),
        quantity: v.optional(v.int64()),
        amountMinor: v.optional(v.int64()),
        returnLineId: v.optional(v.id("returnLines")),
      }),
    ),
  },
  handler: (ctx, args) => executeService(ctx, "refund", args),
})
export const freeze = mutation({
  args: { ...byCustomer, amountMinor: v.int64() },
  handler: (ctx, args) => executeService(ctx, "freeze", args),
})
export const release = mutation({
  args: { ...byCustomer, holdId: v.id("walletHolds") },
  handler: (ctx, args) => executeService(ctx, "release", args),
})
