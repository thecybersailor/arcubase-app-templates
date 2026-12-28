import { v } from "arcubase/values"
import { mutation, query, type MutationCtx } from "./_generated/server.js"
import type { Id } from "./_generated/dataModel.js"
import { check, customer, shop, staff } from "./lib/access.js"
import { program, campaign } from "./schema/benefits.js"
import { discountRule } from "./schema/values.js"
import {
  getProgram,
  findCoupon,
  firstOrder,
  validCampaign,
  ownedCoupons,
  memberSummary,
} from "./lib/benefits.js"

export const settings = query({
  args: {},
  handler: async (ctx) => {
    await staff(ctx)
    const store = await shop(ctx)
    const campaigns = (await ctx.db.query("discounts").collect()).filter((d) => d.campaign)
    const customers = (await ctx.db.query("customers").collect()).map(
      ({ _id, displayName, email }) => ({ _id, displayName, email }),
    )
    return {
      currency: store.currency,
      standardMinor: store.shippingMinor,
      program: await getProgram(ctx),
      campaigns,
      customers,
    }
  },
})
export const configure = mutation({
  args: { standardMinor: v.int64(), ...program },
  handler: async (ctx, { standardMinor, ...terms }) => {
    await staff(ctx)
    const store = await shop(ctx)
    const { freeFromMinor, expressMinor, earnPerUnit, pointsPerUnit, capPercent, tiers } = terms
    check(
      standardMinor >= 0n && freeFromMinor >= 0n && expressMinor >= 0n,
      "Invalid delivery rates",
    )
    check(
      earnPerUnit >= 0n &&
        earnPerUnit <= 100n &&
        pointsPerUnit > 0n &&
        capPercent >= 0n &&
        capPercent <= 100n,
      "Invalid points rates",
    )
    check(
      tiers.length &&
        tiers.every(
          (t, i) =>
            t.name.trim() && (i ? t.fromMinor > tiers[i - 1].fromMinor : t.fromMinor === 0n),
        ) &&
        new Set(tiers.map((t) => t.name.trim())).size === tiers.length,
      "Invalid tiers",
    )
    const current = await getProgram(ctx)
    await ctx.db.patch("shops", store._id, { shippingMinor: standardMinor })
    if (current) await ctx.db.patch("benefitPrograms", current._id, terms)
    else await ctx.db.insert("benefitPrograms", { key: "default", ...terms })
  },
})
export const publish = mutation({
  args: { code: v.string(), rule: discountRule, ...campaign },
  handler: async (ctx, { code, rule, ...terms }) => {
    await staff(ctx)
    check(await getProgram(ctx), "Configure member benefits first")
    code = code.trim().toUpperCase()
    check(
      code &&
        terms.name.trim() &&
        terms.minimumMinor >= 0n &&
        (terms.expiresAt === undefined || Number.isFinite(terms.expiresAt)),
      "Invalid campaign",
    )
    check(
      rule.kind === "fixed"
        ? rule.amountMinor > 0n
        : rule.basisPoints > 0n && rule.basisPoints <= 10000n,
      "Invalid discount",
    )
    check(
      !(await ctx.db
        .query("discounts")
        .withIndex("by_code", (q) => q.eq("code", code))
        .first()),
      "Discount code already exists",
    )
    return ctx.db.insert("discounts", { code, rule, active: true, campaign: terms })
  },
})
async function grant(
  ctx: MutationCtx,
  discountId: Id<"discounts">,
  customerId: Id<"customers">,
  audience: "claim" | "issued",
) {
  const discount = await ctx.db.get("discounts", discountId)
  check(
    discount?.campaign?.audience === audience && validCampaign(discount),
    "Campaign unavailable",
  )
  check(await ctx.db.get("customers", customerId), "Unknown customer")
  const existing = await findCoupon(ctx, customerId, discountId)
  return existing
    ? existing._id
    : ctx.db.insert("coupons", { customerId, discountId, status: "available" })
}
export const claim = mutation({
  args: { discountId: v.id("discounts") },
  handler: async (ctx, { discountId }) =>
    grant(ctx, discountId, (await customer(ctx))._id, "claim"),
})
export const issue = mutation({
  args: { discountId: v.id("discounts"), customerId: v.id("customers") },
  handler: async (ctx, { discountId, customerId }) => {
    await staff(ctx)
    return grant(ctx, discountId, customerId, "issued")
  },
})
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const { _id } = await customer(ctx)
    const program = await getProgram(ctx)
    if (!program) return null
    const coupons = await ownedCoupons(ctx, _id)
    const first = await firstOrder(ctx, _id)
    const available = (await ctx.db.query("discounts").collect()).filter(
      (d) =>
        validCampaign(d) &&
        (d.campaign?.audience === "claim" || (d.campaign?.audience === "first" && first)) &&
        !coupons.some((c) => c.discount._id === d._id),
    )
    const entries = await ctx.db
      .query("pointEntries")
      .withIndex("by_customerId", (q) => q.eq("customerId", _id))
      .order("desc")
      .collect()
    return {
      program,
      summary: await memberSummary(ctx, _id, { program, coupons }),
      coupons,
      available,
      entries,
    }
  },
})
