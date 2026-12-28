import type { QueryCtx, MutationCtx } from "../_generated/server.js"
import type { Doc, Id } from "../_generated/dataModel.js"
import { check } from "./access.js"
import {
  orderDiscount,
  runPricing,
  type PriceCalculator,
  type SaleQuote,
} from "./commerce/index.js"

type Customer = Id<"customers">
type Order = Doc<"orders">
export function getProgram(ctx: QueryCtx) {
  return ctx.db
    .query("benefitPrograms")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique()
}
function membership(ctx: QueryCtx, customerId: Customer) {
  return ctx.db
    .query("memberships")
    .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
    .unique()
}
export function validCampaign(discount: Doc<"discounts">) {
  return (
    discount.active &&
    !!discount.campaign &&
    (discount.campaign.expiresAt === undefined || discount.campaign.expiresAt > Date.now())
  )
}
export function findCoupon(ctx: QueryCtx, customerId: Customer, discountId: Id<"discounts">) {
  return ctx.db
    .query("coupons")
    .withIndex("by_customerId_discountId", (q) =>
      q.eq("customerId", customerId).eq("discountId", discountId),
    )
    .unique()
}
export async function firstOrder(ctx: QueryCtx, customerId: Customer) {
  const orders = await ctx.db
    .query("orders")
    .withIndex("by_customerId_placedAt", (q) => q.eq("customerId", customerId))
    .collect()
  return !orders.some((o) => o.status !== "cancelled")
}
export async function validateCampaign(
  ctx: QueryCtx,
  customerId: Customer | undefined,
  discount: Doc<"discounts">,
) {
  if (!discount.campaign) return
  check(customerId, "Sign in to use this discount")
  check(validCampaign(discount), "Invalid discount")
  if (discount.campaign.audience === "first") {
    check(await firstOrder(ctx, customerId), "First order only")
    return
  }
  const coupon = await findCoupon(ctx, customerId, discount._id)
  check(coupon?.status === "available", "Coupon unavailable")
  return coupon._id
}
export async function ownedCoupons(ctx: QueryCtx, customerId: Customer) {
  const owned = await ctx.db
    .query("coupons")
    .withIndex("by_customerId_discountId", (q) => q.eq("customerId", customerId))
    .collect()
  return Promise.all(
    owned.map(async (coupon) => {
      const discount = await ctx.db.get("discounts", coupon.discountId)
      check(discount?.campaign, "Missing campaign")
      const status =
        coupon.status === "available" && !validCampaign(discount)
          ? ("inactive" as const)
          : coupon.status
      return { discount, status }
    }),
  )
}
export async function memberSummary(
  ctx: QueryCtx,
  customerId: Customer,
  current?: { program: Doc<"benefitPrograms">; coupons: Awaited<ReturnType<typeof ownedCoupons>> },
) {
  const program = current?.program ?? (await getProgram(ctx))
  if (!program) return
  const member = await membership(ctx, customerId)
  const spendMinor = member?.spendMinor ?? 0n
  const tier = program.tiers.filter((t) => t.fromMinor <= spendMinor).at(-1)?.name
  const usable = (current?.coupons ?? (await ownedCoupons(ctx, customerId)))
    .filter((c) => c.status === "available")
    .map((c) => c.discount)
  return { tier, points: member?.points ?? 0n, spendMinor, availableCoupons: usable.length, usable }
}

type Options = { deliveryMode?: Order["deliveryMode"]; usePoints?: boolean }
export async function applyBenefits(
  ctx: QueryCtx,
  quote: SaleQuote,
  calculators: readonly PriceCalculator[],
  settings: Doc<"shops">,
  flat: boolean,
  customerId: Customer | undefined,
  discount: Doc<"discounts"> | null,
  options: Options,
) {
  const program = quote.currency === settings.currency ? await getProgram(ctx) : null
  check(!discount?.campaign || program, "Discount currency mismatch")
  check(!options.deliveryMode || (program && flat), "Delivery option unavailable")
  check(!options.usePoints || (program && customerId), "Points unavailable")
  if (!program) return { calculators }
  const couponId = discount && (await validateCampaign(ctx, customerId, discount))
  const base = await runPricing(quote, calculators)
  check(
    !discount?.campaign || base.itemsMinor >= discount.campaign.minimumMinor,
    "Coupon minimum not reached",
  )
  const net = base.itemsMinor - base.discountMinor
  const standardMinor = net >= program.freeFromMinor ? 0n : settings.shippingMinor
  const deliveryMode = flat ? (options.deliveryMode ?? "standard") : undefined
  const fee = deliveryMode === "express" ? program.expressMinor : standardMinor
  const balance = customerId ? ((await membership(ctx, customerId))?.points ?? 0n) : 0n
  const available = balance > 0n ? balance / program.pointsPerUnit : 0n
  const limit = (net * program.capPercent) / 10000n
  const units = available < limit ? available : limit
  const pointsSpent = options.usePoints ? units * program.pointsPerUnit : 0n
  const pointsMinor = options.usePoints ? units * 100n : 0n
  const terms = {
    deliveryMode,
    couponId: couponId ?? undefined,
    earnPerUnit: customerId ? program.earnPerUnit : undefined,
    pointsSpent,
    pointsMinor,
  }
  // Bind the selected service and conversion rate to the checkout confirmation, even at equal prices.
  const lines = quote.lines.map((line) => ({
    ...line,
    benefits: terms,
    shippingBasis:
      flat && line.shippingBasis?.source === "flat"
        ? { ...line.shippingBasis, flatMinor: fee }
        : line.shippingBasis,
  }))
  const pointsCalculator: PriceCalculator = {
    ...orderDiscount,
    code: "loyaltyPoints",
    priority: orderDiscount.priority + 1,
    calculate(input) {
      return orderDiscount.calculate({
        ...input,
        discount: { kind: "fixed", code: "POINTS", amountMinor: pointsMinor },
      })
    },
  }
  return {
    quote: {
      ...quote,
      lines,
      shippingMinor: flat
        ? quote.shippingMinor - settings.shippingMinor + fee
        : quote.shippingMinor,
    },
    calculators: pointsSpent ? [...calculators, pointsCalculator] : calculators,
    terms,
    choices: {
      standardMinor: flat ? standardMinor : undefined,
      expressMinor: flat ? program.expressMinor : undefined,
      balance,
      maxPoints: units * program.pointsPerUnit,
      maxMinor: units * 100n,
      pointsMinor,
      pointsSpent,
    },
  }
}

async function post(
  ctx: MutationCtx,
  customerId: Customer,
  orderId: Id<"orders">,
  kind: Doc<"pointEntries">["kind"],
  delta: bigint,
  spendDelta = 0n,
) {
  if (!delta && !spendDelta) return
  const member = await membership(ctx, customerId)
  const points = (member?.points ?? 0n) + delta
  const spendMinor = (member?.spendMinor ?? 0n) + spendDelta
  check(kind !== "spend" || points >= 0n, "Insufficient points")
  if (member) await ctx.db.patch("memberships", member._id, { points, spendMinor })
  else await ctx.db.insert("memberships", { customerId, points, spendMinor })
  if (delta)
    await ctx.db.insert("pointEntries", { customerId, orderId, kind, delta, after: points })
}
export async function lockBenefits(
  ctx: MutationCtx,
  customerId: Customer | undefined,
  orderId: Id<"orders">,
  terms?: { couponId?: Id<"coupons">; pointsSpent: bigint },
) {
  if (!customerId || !terms) return
  if (terms.couponId) await ctx.db.patch("coupons", terms.couponId, { status: "locked", orderId })
  if (terms.pointsSpent) await post(ctx, customerId, orderId, "spend", -terms.pointsSpent)
}
export async function paidBenefits(ctx: MutationCtx, order: Order) {
  if (!order.customerId || order.earnPerUnit === undefined || order.spendMinor !== undefined) return
  if (order.couponId) await ctx.db.patch("coupons", order.couponId, { status: "used" })
  const spendMinor = order.itemsMinor - order.discountMinor
  await post(ctx, order.customerId, order._id, "reward", 0n, spendMinor)
  await ctx.db.patch("orders", order._id, { spendMinor })
}
export async function rewardReceipt(ctx: MutationCtx, order: Order) {
  if (!order.customerId || order.earnPerUnit === undefined || order.pointsEarned !== undefined)
    return
  check(order.spendMinor !== undefined && order.status !== "cancelled", "Payment required")
  const pointsEarned = (order.spendMinor / 100n) * order.earnPerUnit
  await post(ctx, order.customerId, order._id, "reward", pointsEarned)
  await ctx.db.patch("orders", order._id, { pointsEarned })
}
export async function releaseBenefits(ctx: MutationCtx, order: Order) {
  if (!order.customerId || order.earnPerUnit === undefined) return
  if (order.couponId)
    await ctx.db.patch("coupons", order.couponId, { status: "available", orderId: undefined })
  const pointsReturned = order.pointsSpent ?? 0n
  await post(
    ctx,
    order.customerId,
    order._id,
    "release",
    pointsReturned - (order.pointsReturned ?? 0n),
    -(order.spendMinor ?? 0n),
  )
  await ctx.db.patch("orders", order._id, { pointsReturned, spendMinor: 0n })
}
export async function refundBenefits(ctx: MutationCtx, orderId: Id<"orders">) {
  const order = await ctx.db.get("orders", orderId)
  if (
    !order?.customerId ||
    order.status === "cancelled" ||
    order.spendMinor === undefined ||
    order.earnPerUnit === undefined
  )
    return
  const items = await ctx.db
    .query("orderAmountItems")
    .withIndex("by_orderId_key", (q) => q.eq("orderId", orderId))
    .collect()
  const paid = order.itemsMinor - order.discountMinor
  if (!paid) return
  // Exclude shipping and tax. Recompute from cumulative settlements to avoid per-refund rounding drift.
  const refunded = items.reduce((sum, i) => {
    if (i.kind !== "merchandise" || !i.netMinor) return sum
    const tax = i.components.reduce((a, c) => a + (c.stage === "tax" ? c.deltaMinor : 0n), 0n)
    return sum + (i.refundedMinor * (i.netMinor - tax)) / i.netMinor
  }, 0n)
  const spendMinor = paid - refunded
  const pointsReturned = ((order.pointsSpent ?? 0n) * refunded) / paid
  await post(
    ctx,
    order.customerId,
    orderId,
    "refund",
    pointsReturned - (order.pointsReturned ?? 0n),
    spendMinor - order.spendMinor,
  )
  let pointsEarned = order.pointsEarned
  if (pointsEarned !== undefined && spendMinor < order.spendMinor) {
    const balance = (await membership(ctx, order.customerId))?.points ?? 0n
    const excess = pointsEarned - (spendMinor / 100n) * order.earnPerUnit
    const reversal = excess > balance ? balance : excess
    await post(ctx, order.customerId, orderId, "reverse", -reversal)
    pointsEarned -= reversal
  }
  await ctx.db.patch("orders", orderId, { spendMinor, pointsReturned, pointsEarned })
}
