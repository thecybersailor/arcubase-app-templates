import {notifyStaff} from "./notifications.js"
import { activeBanners } from "./experience.js"
import {enqueueEvent} from "./integrations.js"
import { orderCard, claimsFor, claimedUnits } from "./lib/aftercare.js"
import { applyBenefits, lockBenefits, memberSummary, validateCampaign } from "./lib/benefits.js"
import { attachment, checkAttachment } from "./lib/attachments.js"
import { ownTicket } from "./lib/care.js"
import { internal } from "./_generated/api.js"
import { v, type ObjectType } from "arcubase/values"
import { selection as saleSelection } from "./schema/checkout.js"
import { isOnline, productDetails } from "./lib/catalog.js"
import { availableFor, offerFor } from "./lib/offer.js"
import { mutation, query, type QueryCtx, type MutationCtx } from "./_generated/server.js"
import type { Doc, Id } from "./_generated/dataModel.js"
import { address } from "./schema/values.js"
import {
  check,
  identity,
  credential,
  customer,
  ownCart,
  ownOrder,
  shop,
  digest,
} from "./lib/access.js"
import {
  assertAmount,
  allocateStock,
  runPricing,
  runCheckout,
  type SaleQuote,
} from "./lib/commerce/index.js"
import { calculators, checkoutSteps, pricingVersion } from "./extensions/registry.js"
import { requestReturnArgs, requestReturnHandler } from "./lib/fulfillment.js"

const guestToken = v.optional(v.string())
const cart = { cartId: v.id("carts"), guestToken }
const contact = { displayName: v.string(), email: v.string() }
export const profile = query({
  args: {},
  handler: async (ctx) => {
    const key = await identity(ctx)
    const row = await ctx.db
      .query("customers")
      .withIndex("by_identity", (q) => q.eq("identity", key))
      .unique()
    return row ? { displayName: row.displayName, email: row.email } : null
  },
})
export const updateProfile = mutation({
  args: contact,
  handler: async (ctx, a) => {
    const row = await customer(ctx)
    check(a.displayName.trim() && a.email.includes("@"), "Invalid contact")
    await ctx.db.patch("customers", row._id, a)
  },
})
export const register = mutation({
  args: contact,
  handler: async (ctx, a) => {
    const key = await identity(ctx)
    const existing = await ctx.db
      .query("customers")
      .withIndex("by_identity", (q) => q.eq("identity", key))
      .unique()
    if (existing) return existing._id
    check(a.displayName.trim() && a.email.includes("@"), "Invalid contact")
    const customerId = await ctx.db.insert("customers", { ...a, identity: key })
    await ctx.db.insert("wallets", {
      customerId,
      currency: (await shop(ctx)).currency,
      balanceMinor: 0n,
      heldMinor: 0n,
      sequence: 0n,
    })
    return customerId
  },
})
export const saveAddress = mutation({
  args: { address },
  handler: async (ctx, a) => {
    const customerId = (await customer(ctx))._id
    const existing=await ctx.db.query("customerAddresses").withIndex("by_customerId",q=>q.eq("customerId",customerId)).first()
    return ctx.db.insert("customerAddresses", {customerId, address:a.address,preferred:!existing})
  },
})
async function ownAddress(ctx: QueryCtx, addressId: Id<"customerAddresses">) {
  const owner = await customer(ctx)
  const row = await ctx.db.get("customerAddresses", addressId)
  check(row?.customerId === owner._id, "Address unavailable")
  return row
}
export const preferAddress=mutation({
  args:{addressId:v.id("customerAddresses")},
  handler:async(ctx,{addressId})=>{
    const {customerId}=await ownAddress(ctx,addressId)
    const rows=await ctx.db.query("customerAddresses").withIndex("by_customerId",q=>q.eq("customerId",customerId)).collect()
    for(const row of rows)if(!!row.preferred !== (row._id===addressId))
      await ctx.db.patch("customerAddresses",row._id,{preferred:row._id===addressId})
  }
})
export const updateAddress = mutation({
  args: { addressId: v.id("customerAddresses"), address },
  handler: async (ctx, { addressId, address }) => {
    await ownAddress(ctx, addressId)
    await ctx.db.patch("customerAddresses", addressId, { address })
  },
})
export const deleteAddress = mutation({
  args: { addressId: v.id("customerAddresses") },
  handler: async (ctx, { addressId }) => {
    const {preferred,customerId}=await ownAddress(ctx, addressId)
    await ctx.db.delete("customerAddresses", addressId)
    if(preferred){
      const next=await ctx.db.query("customerAddresses").withIndex("by_customerId",q=>q.eq("customerId",customerId)).first()
      if(next)await ctx.db.patch("customerAddresses",next._id,{preferred:true})
    }
  },
})
function serviceNotes(actions: Doc<"serviceActions">[]) {
  return actions.flatMap(({ _id, _creationTime, publicNote }) =>
    publicNote ? [{ _id, _creationTime, publicNote }] : [],
  )
}
export const account = query({
  args: {},
  handler: async (ctx) => {
    const { _id, displayName, email } = await customer(ctx)
    const avatar = await ctx.db.query("customerAvatars").withIndex("by_customerId",q=>q.eq("customerId",_id)).unique()
    const identity = await ctx.auth.getUserIdentity()
    const addresses = await ctx.db
      .query("customerAddresses")
      .withIndex("by_customerId", (q) => q.eq("customerId", _id))
      .collect()
    const orders = await ctx.db
      .query("orders")
      .withIndex("by_customerId_placedAt", (q) => q.eq("customerId", _id))
      .order("desc")
      .collect()
    const reviewed = new Set((await ctx.db.query("reviews").withIndex("by_customerId", q => q.eq("customerId", _id)).collect()).map(r => r.orderLineId))
    const wallet = await ctx.db
      .query("wallets")
      .withIndex("by_customerId", (q) => q.eq("customerId", _id))
      .unique()
    const entries = wallet
      ? await ctx.db
          .query("walletEntries")
          .withIndex("by_walletId_sequence", (q) => q.eq("walletId", wallet._id))
          .order("desc")
          .collect()
      : []
    const topUps = wallet
      ? await ctx.db
          .query("walletTopUps")
          .withIndex("by_walletId", (q) => q.eq("walletId", wallet._id))
          .order("desc")
          .collect()
      : []
    const actions = await ctx.db
      .query("serviceActions")
      .withIndex("by_customerId", (q) => q.eq("customerId", _id))
      .order("desc")
      .collect()
    return {
      displayName,
      benefits: await memberSummary(ctx, _id),
      email,
      avatar: avatar?.file.data,
      verifiedPhone: identity?.phoneNumberVerified ? identity.phoneNumber : undefined,
      addresses: addresses.sort((a,b)=>Number(!!b.preferred)-Number(!!a.preferred)),
      serviceNotes: serviceNotes(actions.filter((action) => !action.orderId)),
      orders: await Promise.all(orders.map(order => orderCard(ctx, order, reviewed))),
      wallet,
      walletEntries: entries.map(
        ({ _id, _creationTime, kind, sequence, deltaMinor, afterMinor }) => ({
          _id,
          _creationTime,
          kind,
          sequence,
          deltaMinor,
          afterMinor,
        }),
      ),
      topUps: topUps.map(({ _id, _creationTime, amountMinor, status }) => ({
        _id,
        _creationTime,
        amountMinor,
        status,
      })),
    }
  },
})
export const favorite = mutation({
  args: { productId: v.id("products"), enabled: v.boolean() },
  handler: async (ctx, { productId, enabled }) => {
    const { _id: customerId } = await customer(ctx)
    const row = await ctx.db
      .query("favorites")
      .withIndex("by_customerId_productId", (q) =>
        q.eq("customerId", customerId).eq("productId", productId),
      )
      .unique()
    if (enabled) {
      const p = await ctx.db.get("products", productId)
      check(p && isOnline(p), "Product unavailable")
      if (!row) await ctx.db.insert("favorites", { customerId, productId })
    } else if (row) await ctx.db.delete("favorites", row._id)
    return enabled
  },
})
export const catalog = query({
  args: {},
  handler: async (ctx) => {
    const key = (await ctx.auth.getUserIdentity())?.tokenIdentifier
    const owner = key
      ? await ctx.db
          .query("customers")
          .withIndex("by_identity", (q) => q.eq("identity", key))
          .unique()
      : null
    const published = (
      await ctx.db
        .query("products")
        .withIndex("by_status", (q) => q.eq("status", "active"))
        .collect()
    ).filter(isOnline)
    const ids = new Set(published.map((p) => p._id))
    const products = (await productDetails(ctx,published)).map((p) => {
      if (!p.details) return { ...p, details: undefined }
      const { channels, ...details } = p.details
      return {
        ...p,
        details: {
          ...details,
          sections: details.sections?.filter((s) => !s.hidden),
          relatedIds: details.relatedIds?.filter((id) => ids.has(id)),
        },
      }
    })
    const collections = await ctx.db
      .query("collections")
      .withIndex("by_published", (q) => q.eq("published", true))
      .collect()
    const members = (await ctx.db.query("collectionProducts").collect()).filter(
      (m) => ids.has(m.productId) && collections.some((c) => c._id === m.collectionId),
    )
    const variants = (await ctx.db.query("productVariants").collect())
      .filter((v) => v.active && ids.has(v.productId))
      .sort((a, b) => Number((a.rules?.position ?? 0n) - (b.rules?.position ?? 0n)))
    const locations = (await ctx.db.query("locations").collect())
      .filter((l) => l.active)
      .map(({ _id, name, code }) => ({ _id, name, code }))
    const active = new Set(locations.map((l) => l._id))
    const levels = (await ctx.db.query("inventoryLevels").collect())
      .filter((l) => active.has(l.locationId))
      .map((l) => {
        const n = l.onHand - l.committed - (l.backordered ?? 0n)
        return { variantId: l.variantId, locationId: l.locationId, available: n > 0n ? n : 0n }
      })
    const favorites = owner
      ? (
          await ctx.db
            .query("favorites")
            .withIndex("by_customerId_productId", (q) => q.eq("customerId", owner._id))
            .collect()
        )
          .map((f) => f.productId)
          .filter((id) => ids.has(id))
      : []
    const categories = (await ctx.db.query("productCategories").collect()).filter((c) =>
      products.some((p) => p.details?.category === c.path),
    )
    return {
      shop: await shop(ctx),
      banners: await activeBanners(ctx),
      products,
      collections,
      members,
      locations,
      favorites,
      sharedContents: (await ctx.db.query("sharedContents").collect()).filter((c) =>
        products.some((p) => p.details?.sharedContent?.some((r) => r.contentId === c._id)),
      ),
      categories,
      variants: variants.map(({ privateTerms, ...v }) => ({
        ...v,
        personalPrices: owner
          ? (privateTerms?.customerPrices ?? [])
              .filter((p) => p.customerId === owner._id)
              .map(({ priceMinor, locationId }) => ({ priceMinor, locationId }))
          : [],
        available: availableFor(v, variants, levels, active),
        stocks: locations.map(({ _id: locationId }) => ({
          locationId,
          available: availableFor(v, variants, levels, active, locationId),
        })),
      })),
    }
  },
})
const createCartArgs = { guestToken, discountCode: v.optional(v.string()) }
export const createCart = mutation({
  args: createCartArgs,
  handler: createCartHandler,
})
export async function createCartHandler(ctx: MutationCtx, a: ObjectType<typeof createCartArgs>) {
  const guestDigest = a.guestToken === undefined ? undefined : credential(a.guestToken)
  if (guestDigest)
    check(
      !(await ctx.db
        .query("carts")
        .withIndex("by_guestDigest", (q) => q.eq("guestDigest", guestDigest))
        .first()),
      "Guest token already used",
    )
  return ctx.db.insert("carts", {
    guestDigest,
    customerId: guestDigest ? undefined : (await customer(ctx))._id,
    version: 0n,
    status: "open",
    discountCode: a.discountCode?.trim().toUpperCase(),
  })
}
export const getCart = query({
  args: cart,
  handler: async (ctx, { cartId, guestToken }) => {
    const { status, version, discountCode } = await ownCart(ctx, cartId, guestToken)
    const lines = await ctx.db
      .query("cartLines")
      .withIndex("by_cartId_variantId", (q) => q.eq("cartId", cartId))
      .collect()
    const order =
      status === "converted"
        ? await ctx.db
            .query("orders")
            .withIndex("by_cartId", (q) => q.eq("cartId", cartId))
            .unique()
        : null
    return {
      status,
      version,
      discountCode,
      orderId: order?._id,
      lines: lines.map(({ _id, variantId, quantity, selection }) => ({
        _id,
        variantId,
        quantity,
        selection,
      })),
    }
  },
})
export const claimCart = mutation({
  args: { cartId: v.id("carts"), guestToken: v.string() },
  handler: async (ctx, { cartId, guestToken }) => {
    const owner = await customer(ctx)
    const row = await ownCart(ctx, cartId, guestToken)
    check(row.status === "open" && row.guestDigest === credential(guestToken), "Cart unavailable")
    // Keep the digest reserved against reuse. Once bound, ownCart checks only the customer.
    if (!row.customerId)
      await ctx.db.patch("carts", cartId, {
        customerId: owner._id,
        version: row.version + 1n,
      })
    return cartId
  },
})
export const setDiscount = mutation({
  args: { ...cart, discountCode: v.string() },
  handler: async (ctx, { cartId, guestToken, discountCode }) => {
    const row = await ownCart(ctx, cartId, guestToken)
    check(row.status === "open", "Cart converted")
    const code = discountCode.trim().toUpperCase() || undefined
    if (code) {
      const discount = await ctx.db
        .query("discounts")
        .withIndex("by_code", (q) => q.eq("code", code))
        .unique()
      check(discount?.active, "Invalid discount")
      await validateCampaign(ctx, row.customerId, discount)
    }
    if (code === row.discountCode) return row.version
    await ctx.db.patch("carts", cartId, { discountCode: code, version: row.version + 1n })
    return row.version + 1n
  },
})
async function saleLine(
  ctx: QueryCtx,
  row: Doc<"carts">,
  settings: Doc<"shops">,
  line: Pick<Doc<"cartLines">, "variantId" | "quantity" | "selection">,
  countryCode?: string,
) {
  const { variantId, quantity, selection } = line
  const variant = await ctx.db.get("productVariants", variantId)
  check(variant?.active, "Variant inactive")
  const product = await ctx.db.get("products", variant.productId)
  check(product && isOnline(product), "Product no longer available")
  const rules = variant.rules
  const bundle = rules?.bundle?.length
    ? await Promise.all(
        rules.bundle.map(async (part) => {
          const item = await ctx.db.get("productVariants", part.variantId)
          check(
            item?.active &&
              item.rules?.tracked !== false &&
              !item.rules?.bundle?.length &&
              !item.rules?.allowBackorder,
            "Bundle item unavailable",
          )
          const source = await ctx.db.get("products", item.productId)
          check(source && isOnline(source), "Bundle item unavailable")
          return { ...part, sku: item.sku }
        }),
      )
    : undefined
  if (selection?.locationId)
    check((await ctx.db.get("locations", selection.locationId))?.active, "Inactive location")
  const country = countryCode?.trim().toUpperCase()
  const selected = selection?.country?.trim().toUpperCase()
  if (
    country !== undefined &&
    (selection?.service ||
      rules?.markets?.some((m) => m.country === selected || m.country === country))
  )
    check(selected === country, "Destination differs from selected market or route")
  const personalPrices = row.customerId
    ? variant.privateTerms?.customerPrices?.filter((p) => p.customerId === row.customerId)
    : undefined
  const { priceMinor, ...terms } = offerFor(
    { ...variant, personalPrices },
    quantity,
    selection,
    settings,
  )
  return {
    variantId,
    quantity,
    selection,
    bundle,
    sku: variant.sku,
    title: product.title,
    selectedOptions: variant.selectedOptions,
    unitPriceMinor: priceMinor,
    currentMinor: 0n,
    ...terms,
    untracked: !bundle && rules?.tracked === false,
    allowBackorder: !bundle && rules?.allowBackorder === true,
    weightGrams: rules?.weightGrams,
    origin: rules?.origin,
    hsCode: rules?.hsCode,
  }
}
const setLineArgs = {
  ...cart,
  variantId: v.id("productVariants"),
  quantity: v.int64(),
  selection: saleSelection,
}
export const setLine = mutation({
  args: setLineArgs,
  handler: setLineHandler,
})
export async function setLineHandler(
  ctx: MutationCtx,
  { cartId, guestToken, variantId, quantity, selection }: ObjectType<typeof setLineArgs>,
) {
  const row = await ownCart(ctx, cartId, guestToken)
  check(row.status === "open" && quantity >= 0n, "Invalid cart change")
  const current = await ctx.db
    .query("cartLines")
    .withIndex("by_cartId_variantId", (q) => q.eq("cartId", cartId).eq("variantId", variantId))
    .unique()
  if (quantity) {
    const change = { quantity, selection: selection ?? current?.selection }
    await saleLine(ctx, row, await shop(ctx), { variantId, ...change })
    if (current) await ctx.db.patch("cartLines", current._id, change)
    else await ctx.db.insert("cartLines", { cartId, variantId, ...change })
  } else if (current) await ctx.db.delete("cartLines", current._id)
  await ctx.db.patch("carts", cartId, { version: row.version + 1n })
  return row.version + 1n
}
async function prepare(
  ctx: QueryCtx,
  row: Doc<"carts">,
  destination: Doc<"orders">["shippingAddress"],
  options: ObjectType<typeof benefitArgs>,
) {
  check(row.status === "open", "Cart converted")
  const settings = await shop(ctx)
  const lines = await ctx.db
    .query("cartLines")
    .withIndex("by_cartId_variantId", (q) => q.eq("cartId", row._id))
    .collect()
  check(lines.length, "Empty cart")
  const entries = await Promise.all(
    lines.map(async (l) => ({
      key: l._id,
      ...(await saleLine(ctx, row, settings, l, destination.countryCode)),
    })),
  )
  const currency = entries[0].currency
  check(
    entries.every((e) => e.currency === currency),
    "Mixed currencies in cart",
  )
  let shippingMinor = 0n
  let flat = false
  for (const entry of entries) {
    if (entry.selection?.service) shippingMinor += entry.shippingMinor
    else if (entry.requiresShipping) flat = true
  }
  if (flat) shippingMinor += settings.shippingMinor
  const discount = row.discountCode
    ? await ctx.db
        .query("discounts")
        .withIndex("by_code", (q) => q.eq("code", row.discountCode!))
        .unique()
    : null
  check(!row.discountCode || discount?.active, "Invalid discount")
  check(
    currency === settings.currency || discount?.rule.kind !== "fixed",
    "Discount currency mismatch",
  )
  const quote: SaleQuote = {
    currency,
    shippingMinor,
    lines: entries,
    destination: {
      countryCode: destination.countryCode,
      region: destination.region,
      postalCode: destination.postalCode,
    },
    discount: discount ? { code: discount.code, ...discount.rule } : undefined,
  }
  const active = await ctx.db
    .query("locations")
    .withIndex("by_active_priority_code", (q) => q.eq("active", true))
    .collect()
  check(active.length, "No active fulfillment location")
  const benefits = await applyBenefits(ctx, quote, calculators, settings, flat, row.customerId, discount, options)
  return { entries, quote: benefits.quote ?? quote, discount, active, benefits }
}
type Entries = Awaited<ReturnType<typeof prepare>>["entries"]
async function inventoryLevels(ctx: QueryCtx, entries: Entries) {
  const variants = new Set(
    entries.flatMap((e) => e.bundle?.map((p) => p.variantId) ?? [e.variantId]),
  )
  const levels = (
    await Promise.all(
      [...variants].map((variantId) =>
        ctx.db
          .query("inventoryLevels")
          .withIndex("by_variantId_locationId", (q) => q.eq("variantId", variantId))
          .collect(),
      ),
    )
  ).flat()
  return levels
}
function inventoryFor(levels: Doc<"inventoryLevels">[], locations: Map<string, Doc<"locations">>) {
  const inventory = levels.flatMap((level) => {
    const location = locations.get(level.locationId)
    if (!location) return []
    const demand = level.committed + (level.backordered ?? 0n)
    return [
      {
        ...level,
        committed: demand > level.onHand ? level.onHand : demand,
        inventoryLevelId: level._id,
        priority: location.priority,
        code: location.code,
        active: true,
      },
    ]
  })
  return inventory
}

const benefitArgs = {
  deliveryMode: v.optional(v.union(v.literal("standard"),v.literal("express"))),
  usePoints: v.optional(v.boolean()),
}
const quoteArgs = { ...cart, address, ...benefitArgs }
export const quote = query({
  args: quoteArgs,
  handler: quoteHandler,
})
export async function quoteHandler(ctx: QueryCtx, a: ObjectType<typeof quoteArgs>) {
  const row = await ownCart(ctx, a.cartId, a.guestToken)
  const { quote, entries, active, benefits } = await prepare(ctx, row, a.address, a)
  const { items, ...result } = await runPricing(quote, benefits.calculators)
  check(result.totalMinor > 0n, "Expected a positive order total")
  // Untracked and backorderable lines need no physical units at quote time.
  // Pickup always competes for stock. Checkout rechecks all lines atomically.
  const required = entries.filter((e) => !e.untracked && (!e.allowBackorder || e.selection?.pickup))
  if (required.length) {
    const levels = await inventoryLevels(ctx, required)
    const inventory = inventoryFor(levels, new Map(active.map((l) => [l._id, l])))
    allocateStock({ quote: { ...quote, lines: required }, inventory })
  }
  return {
    ...result,
    benefits: benefits.choices,
    cartVersion: row.version,
    items: items.map(({ kind, key, unitPriceMinor, netMinor }) => ({
      kind,
      key,
      unitPriceMinor,
      netMinor,
    })),
  }
}
const checkoutArgs = {
  ...quoteArgs,
  cartVersion: v.int64(),
  email: v.string(),
  confirmation: v.string(),
  checkoutKey: v.string(),
}
export const checkout = mutation({
  args: checkoutArgs,
  handler: checkoutHandler,
})
export async function checkoutHandler(ctx: MutationCtx, a: ObjectType<typeof checkoutArgs>) {
  const row = await ownCart(ctx, a.cartId, a.guestToken)
  check(
    a.checkoutKey.trim() &&
      a.email.includes("@") &&
      a.address.recipient.trim() &&
      a.address.countryCode.trim() &&
      a.address.phone.trim(),
    "Invalid checkout details",
  )
  const checkoutKey = digest({ ...a, guestToken: undefined })
  const prior = await ctx.db
    .query("orders")
    .withIndex("by_cartId", (q) => q.eq("cartId", a.cartId))
    .unique()
  if (prior) {
    check(prior.checkoutKey === checkoutKey, "Checkout conflict")
    return prior._id
  }
  const { entries, quote, discount, active, benefits } = await prepare(ctx, row, a.address, a)
  if (entries.some((e) => e.requiresShipping))
    check(a.address.city.trim() && a.address.line1.trim(), "Missing delivery address")
  const levels = await inventoryLevels(ctx, entries)
  const locations = new Map(active.map((l) => [l._id, l]))
  for (const entry of entries) {
    if (!entry.untracked && !entry.allowBackorder) continue
    const { variantId } = entry
    const locationId = entry.selection?.locationId ?? active[0]._id
    if (
      levels.some(
        (l) =>
          l.variantId === variantId &&
          locations.has(l.locationId) &&
          (!entry.selection?.locationId || l.locationId === locationId),
      )
    )
      continue
    const id = await ctx.db.insert("inventoryLevels", {
      variantId,
      locationId,
      onHand: 0n,
      committed: 0n,
    })
    const level = await ctx.db.get("inventoryLevels", id)
    check(level, "Missing stock record")
    levels.push(level)
  }
  const inventory = inventoryFor(levels, locations)
  const { pricing, allocations } = await runCheckout(
    {
      quote,
      calculators: benefits.calculators,
      confirmation: a.confirmation,
      cartVersion: row.version,
      expectedVersion: a.cartVersion,
      inventory,
    },
    checkoutSteps,
  )
  const { items, confirmation, ...totals } = pricing
  const placedAt = Date.now()
  const orderId = await ctx.db.insert("orders", {
    ...totals,
    ...benefits.terms,
    cartId: a.cartId,
    customerId: row.customerId,
    checkoutKey,
    cartVersion: row.version,
    email: a.email,
    shippingAddress: a.address,
    pricingVersion,
    discountId: discount?._id,
    discountCode: discount?.code,
    discountRule: discount?.rule,
    placedAt,
    expiresAt: placedAt + 30 * 60 * 1000,
    status: "open",
    revision: 0n,
  })
  await lockBenefits(ctx, row.customerId, orderId, benefits.terms)
  const lineIds = new Map<string, Id<"orderLines">>()
  for (const [
    pos,
    {
      key,
      sku,
      title,
      quantity,
      selectedOptions,
      variantId,
      selection,
      requiresShipping,
      weightGrams,
      origin,
      hsCode,
      days,
      bundle,
      taxBps,
    },
  ] of entries.entries()) {
    lineIds.set(
      key,
      await ctx.db.insert("orderLines", {
        orderId,
        position: BigInt(pos),
        sku,
        title,
        quantity,
        selectedOptions,
        variantId,
        selection,
        requiresShipping,
        weightGrams,
        origin,
        hsCode,
        days,
        bundle,
        taxBps,
      }),
    )
  }
  for (const item of items)
    await ctx.db.insert("orderAmountItems", {
      ...item,
      orderId,
      orderLineId: lineIds.get(item.key),
      reservedMinor: 0n,
      refundedMinor: 0n,
    })
  const tasks = new Map<string, Id<"fulfillmentOrders">>()
  const stockById = new Map<string, Doc<"inventoryLevels">>(levels.map((l) => [l._id, l]))
  for (const {
    inventoryLevelId,
    quantity,
    key,
    locationId,
    parts,
    untracked,
    backordered,
  } of allocations) {
    const level = stockById.get(inventoryLevelId)
    const orderLineId = lineIds.get(key)
    check(level && orderLineId && level.locationId === locationId, "Invalid allocation")
    const claims = parts?.map((p) => {
      const source = stockById.get(p.inventoryLevelId)
      check(source?.locationId === locationId, "Invalid component allocation")
      return { inventoryLevelId: source._id, quantity: p.quantity }
    })
    if (!untracked)
      for (const claim of claims ?? [{ inventoryLevelId: level._id, quantity: 1n }]) {
        const source = stockById.get(claim.inventoryLevelId)!
        source.committed += claim.quantity * quantity - (backordered ?? 0n)
        check(source.committed <= source.onHand, "Invalid allocation")
        if (backordered) source.backordered = assertAmount((source.backordered ?? 0n) + backordered)
        await ctx.db.patch("inventoryLevels", source._id, {
          committed: source.committed,
          backordered: source.backordered,
        })
      }
    const entry = entries.find((l) => l.key === key)!
    const mode = entry.selection?.pickup ? "pickup" : entry.requiresShipping ? "shipping" : "none"
    const service = entry.selection?.service
    const taskKey = JSON.stringify([locationId, mode, service])
    let fulfillmentOrderId = tasks.get(taskKey)
    if (!fulfillmentOrderId) {
      fulfillmentOrderId = await ctx.db.insert("fulfillmentOrders", {
        orderId,
        locationId: level.locationId,
        status: "held",
        mode,
        service,
      })
      tasks.set(taskKey, fulfillmentOrderId)
    }
    await ctx.db.insert("fulfillmentOrderLines", {
      fulfillmentOrderId,
      orderLineId,
      inventoryLevelId: level._id,
      quantity,
      fulfilledQuantity: 0n,
      parts: claims,
      untracked,
      backordered,
    })
  }
  await enqueueEvent(ctx,"order.created",orderId)
  await ctx.db.patch("carts", row._id, { status: "converted" })
  await ctx.scheduler.runAfter(30 * 60 * 1000, internal.payments.expire, { orderId })
  return orderId
}
export const requestReturn = mutation({ args: requestReturnArgs, handler: requestReturnHandler })

export const order = query({
  args: { orderId: v.id("orders"), guestToken },
  handler: async (ctx, { orderId, guestToken }) => {
    const o = await ownOrder(ctx, orderId, guestToken)
    const lines = await ctx.db
      .query("orderLines")
      .withIndex("by_orderId_position", (q) => q.eq("orderId", orderId))
      .collect()
    const amounts = await ctx.db
      .query("orderAmountItems")
      .withIndex("by_orderId_key", (q) => q.eq("orderId", orderId))
      .collect()
    const tasks = await ctx.db
      .query("fulfillmentOrders")
      .withIndex("by_orderId_locationId", (q) => q.eq("orderId", orderId))
      .collect()
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
      .collect()
    const requests = await ctx.db
      .query("returns")
      .withIndex("by_orderId_requestKey", (q) => q.eq("orderId", orderId))
      .collect()
    const claims = await claimsFor(ctx, orderId)
    const returned = await claimedUnits(ctx, claims)
    const receipts = await ctx.db.query("receipts").withIndex("by_orderId", q=>q.eq("orderId",orderId)).collect()
    const returns = []
    for (const { _id, _creationTime, status, receivedAt, evidence } of requests) {
      const items = await ctx.db
        .query("returnLines")
        .withIndex("by_returnId_fulfillmentLineId", (q) => q.eq("returnId", _id))
        .collect()
      for (const { fulfillmentLineId, quantity } of items) {
        if (status !== "rejected" && status !== "withdrawn") {
          returned.set(fulfillmentLineId, (returned.get(fulfillmentLineId) ?? 0n) + quantity)
        }
      }
      returns.push({
        _id,
        _creationTime,
        status,
        receivedAt,
        evidence,
        lines: items.map(({ fulfillmentLineId, quantity, reason }) => ({
          fulfillmentLineId,
          quantity,
          reason,
        })),
      })
    }
    const refunds = await ctx.db
      .query("refunds")
      .withIndex("by_orderId_requestKey", (q) => q.eq("orderId", orderId))
      .collect()
    const tickets = await ctx.db
      .query("supportTickets")
      .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
      .order("desc")
      .collect()
    const shipments = []
    for (const task of tasks) {
      const batches = await ctx.db
        .query("fulfillments")
        .withIndex("by_fulfillmentOrderId_requestKey", (q) => q.eq("fulfillmentOrderId", task._id))
        .collect()
      for (const batch of batches) {
        const events = await ctx.db
          .query("trackingEvents")
          .withIndex("by_fulfillmentId_occurredAt", (q) => q.eq("fulfillmentId", batch._id))
          .collect()
        const items = await ctx.db
          .query("fulfillmentLines")
          .withIndex("by_fulfillmentId_fulfillmentOrderLineId", (q) =>
            q.eq("fulfillmentId", batch._id),
          )
          .collect()
        const details = await Promise.all(
          items.map(async (item) => ({
            fulfillmentLineId: item._id,
            returnableQuantity: item.quantity - (returned.get(item._id) ?? 0n),
            quantity: item.quantity,
            orderLineId: (await ctx.db.get("fulfillmentOrderLines", item.fulfillmentOrderLineId))
              ?.orderLineId,
          })),
        )
        const receipt = receipts.find(r => r.fulfillmentId === batch._id)
        shipments.push({
          fulfillmentId: batch._id,
          confirmedAt: receipt?.confirmedAt,
          automatic: receipt?.automatic,
          mode: task.mode,
          carrier: batch.carrier,
          trackingNumber: batch.trackingNumber,
          shippedAt: batch.shippedAt,
          lines: details,
          events: events.map(({ occurredAt, status, description, place }) => ({
            occurredAt,
            status,
            description,
            place,
          })),
        })
      }
    }
    const actions = await ctx.db
      .query("serviceActions")
      .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
      .order("desc")
      .collect()
    return {
      serviceNotes: serviceNotes(actions),
      number: o.number,
      email: o.email,
      shippingAddress: o.shippingAddress,
      placedAt: o.placedAt,
      expiresAt: o.expiresAt,
      itemsMinor: o.itemsMinor,
      returns,
      claims: claims.map(({_id, _creationTime, line, reason, evidence, status, refundId}) => ({_id, _creationTime, line, reason, evidence, status, refundId})),
      canRequestCancellation: o.status === "open" && payments.some(p=>p.status==="succeeded") && !shipments.length && !claims.some(c=>c.status==="requested") && amounts.every(a=>!a.reservedMinor && !a.refundedMinor),
      refunds: refunds.map(({ _id, _creationTime, totalMinor, status }) => ({
        _id,
        _creationTime,
        totalMinor,
        status,
      })),
      tickets: tickets.map(({ _id, _creationTime, subject, status }) => ({
        _id,
        _creationTime,
        subject,
        status,
      })),
      status: o.status,
      totalMinor: o.totalMinor,
      currency: o.currency,
      shippingMinor: o.shippingMinor,
      taxMinor: o.taxMinor ?? 0n,
      discountMinor: o.discountMinor,
      deliveryMode: o.deliveryMode,
      pointsSpent: o.pointsSpent,
      pointsMinor: o.pointsMinor,
      pointsEarned: o.pointsEarned,
      pointsReturned: o.pointsReturned,
      refundedMinor: amounts.reduce((n, a) => n + a.refundedMinor, 0n),
      payments: payments.map((p) => p.status),
      shipments,
      lines: lines.map((l) => ({
        ...l,
        netMinor: amounts.find((i) => i.orderLineId === l._id)?.netMinor,
        refundable: amounts.some(i=>i.orderLineId===l._id && i.netMinor > i.reservedMinor + i.refundedMinor),
      })),
    }
  },
})
export const openTicket = mutation({
  args: {
    orderId: v.optional(v.id("orders")), guestToken, productId: v.optional(v.id("products")),
    returnId: v.optional(v.id("returns")), claimId: v.optional(v.id("refundClaims")), subject: v.string(), body: v.string(), photo: v.optional(attachment)
  },
  handler: async (ctx, { orderId, guestToken, subject, body, productId, returnId, claimId, photo }) => {
    check(subject.trim() && (body.trim() || photo), "Describe the issue")
    check(!orderId || !productId, "Choose one conversation context")
    const customerId = orderId ? (await ownOrder(ctx, orderId, guestToken)).customerId : (await customer(ctx))._id
    if (productId) {
      const product = await ctx.db.get("products", productId)
      check(product && isOnline(product), "Product unavailable")
    }
    if (claimId) check(orderId && !returnId && (await ctx.db.get("refundClaims", claimId))?.orderId === orderId, "Claim unavailable")
    if (returnId) check(orderId && (await ctx.db.get("returns", returnId))?.orderId === orderId, "Return unavailable")
    if (photo) checkAttachment(photo,"image")
    const ticketId=await ctx.db.insert("supportTickets", {
      orderId, customerId, subject, body, productId, returnId, claimId, photo, status: "open", staffUnread: 1, messageVersion: 1,
    })
    await notifyStaff(ctx,"ticket",ticketId)
    return ticketId
  },
})
export const ticket = query({
  args: { ticketId: v.id("supportTickets"), guestToken },
  handler: async (ctx, { ticketId, guestToken }) => {
    const ticket = await ownTicket(ctx, ticketId, guestToken)
    const replies = await ctx.db
      .query("ticketReplies")
      .withIndex("by_ticketId", (q) => q.eq("ticketId", ticketId))
      .collect()
    return {
      subject: ticket.subject,
      photo: ticket.photo,
      unread: ticket.customerUnread,
      at: ticket._creationTime,
      body: ticket.body,
      status: ticket.status,
      replies: replies
        .filter((r) => r.visibleToCustomer)
        .map(({ body, _creationTime, photo, staffId }) => ({ body, at: _creationTime, photo, merchant: !!staffId })),
    }
  },
})
