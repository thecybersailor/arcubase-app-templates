import { checkDispatch } from "./lib/aftercare.js"
import { v } from "arcubase/values"
import { mutation, internalMutation, internalAction } from "./_generated/server.js"
import { internal } from "./_generated/api.js"
import { ownOrder, staff, check, digest } from "./lib/access.js"
import {
  lookupPending,
  startPayment,
  startTopUp,
  cancel as cancelOrder,
  reconcile as applyResult,
  retry,
  voidRefund as stopRefund,
  expire as expireOrder,
} from "./lib/funds.js"
import { gateway, requestGateway } from "./extensions/gateways.js"

const order = {
  orderId: v.id("orders"),
  guestToken: v.optional(v.string()),
  requestKey: v.string(),
}
export const topUp = mutation({
  args: { amountMinor: v.int64(), requestKey: v.string() },
  handler: startTopUp,
})
export const pay = mutation({ args: { ...order, walletMinor: v.int64() }, handler: startPayment })
export const cancel = mutation({
  args: order,
  async handler(ctx, args) {
    const row = await ownOrder(ctx, args.orderId, args.guestToken)
    check(args.requestKey.trim(), "Missing request key")
    const requestKey = "buyer:" + digest([row._id, args.requestKey])
    if (row.status === "cancelled") {
      const previous = await ctx.db
        .query("refunds")
        .withIndex("by_orderId_requestKey", (q) =>
          q.eq("orderId", row._id).eq("requestKey", requestKey),
        )
        .unique()
      if (previous)
        return {
          refundId: previous._id,
          status: previous.status === "reserved" ? ("pending" as const) : ("succeeded" as const),
        }
      return { status: "succeeded" as const }
    }
    await checkDispatch(ctx, row._id)
    return cancelOrder(ctx, row, requestKey, "Customer cancellation")
  },
})

const operation = {
  provider: v.string(),
  kind: v.union(v.literal("sale"), v.literal("refund"), v.literal("topUp")),
  operationKey: v.string(),
  amountMinor: v.int64(),
  currency: v.string(),
}
const notice = {
  ...operation,
  status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
  externalId: v.optional(v.string()),
}
export const resolve = mutation({
  args: notice,
  async handler(ctx, args) {
    const member = await staff(ctx)
    check(args.provider === "manual", "Only manual payments can be reconciled by staff")
    return applyResult(ctx, args, member._id)
  },
})
export const lookup = mutation({
  args: { operationKey: v.string() },
  handler: (ctx, { operationKey }) => lookupPending(ctx, operationKey),
})
export const voidRefund = mutation({
  args: { refundId: v.id("refunds") },
  handler: (ctx, args) => stopRefund(ctx, args.refundId),
})
export const retryRefund = mutation({
  args: { refundAllocationId: v.id("refundAllocations") },
  handler: (ctx, args) => retry(ctx, args.refundAllocationId),
})
export const reconcile = internalMutation({
  args: notice,
  handler: (ctx, args) => applyResult(ctx, args),
})
export const dispatch = internalAction({
  args: { ...operation, originalExternalId: v.optional(v.string()), lookup: v.boolean() },
  async handler(ctx, args): Promise<void> {
    const result = await requestGateway(args, args.lookup)
    await ctx.runMutation(internal.payments.reconcile, result)
  },
})

// The provider code must come from the configured route, never the notice body.
export const notification = internalAction({
  args: { provider: v.string(), body: v.bytes(), headers: v.record(v.string(), v.string()) },
  async handler(ctx, { provider, body, headers }): Promise<void> {
    const { operationKey, kind, currency, amountMinor, status, externalId } = await gateway(
      provider,
    ).verifyAndParse({ body: new Uint8Array(body), headers: headers as Record<string, string> })
    await ctx.runMutation(internal.payments.reconcile, {
      provider,
      operationKey,
      kind,
      currency,
      amountMinor,
      status,
      externalId,
    })
  },
})

export const expire = internalMutation({
  args: { orderId: v.id("orders") },
  handler: (ctx, args) => expireOrder(ctx, args.orderId),
})
