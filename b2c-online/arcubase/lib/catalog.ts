import { setProductTags, targetTags } from "../labels.js"
import type { QueryCtx } from "../_generated/server.js"
import { setStockHandler } from "./stockAdmin.js"
import type { ObjectType } from "arcubase/values"
import type { Doc, Id } from "../_generated/dataModel.js"
import type { MutationCtx } from "../_generated/server.js"
import type { categoryArgs, saveArgs } from "../schema/catalog.js"
import { check, staff, digest } from "./access.js"
import { canSupply } from "./offer.js"
import { optionKey } from "./commerce/rules.js"

type Draft = ObjectType<typeof saveArgs>
type Variant = Draft["variants"][number]
type Category = ObjectType<typeof categoryArgs>
type Definitions = Category["definitions"]
export function isOnline(product: Doc<"products">) {
  return (
    product.status === "active" &&
    !product.details?.channels?.some(
      (c) => c.name.trim().toLowerCase() === "online" && !c.published,
    )
  )
}
function unique(keys: string[], field: string) {
  check(
    keys.every((k) => k.trim()) && new Set(keys).size === keys.length,
    "Invalid or duplicate " + field,
  )
}
function parameters(values: { name: string; value: string }[] = [], definitions: Definitions) {
  unique(
    values.map((p) => p.name),
    "parameter",
  )
  for (const { name, value } of values) {
    const definition = definitions.find((d) => d.name === name)
    check(value.trim() && (!definitions.length || definition), "Invalid parameter")
    if (definition?.kind === "choice")
      check(definition.choices?.includes(value), "Invalid parameter choice")
    if (definition?.kind === "number")
      check(
        /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()) && Number.isFinite(Number(value)),
        "Invalid numeric parameter",
      )
  }
}
export async function saveCategoryHandler(ctx: MutationCtx, a: Category) {
  await staff(ctx)
  const path = a.path.trim()
  check(
    path.split("/").every((part) => part.trim()),
    "Invalid category path",
  )
  unique(
    a.definitions.map((d) => d.name),
    "parameter definition",
  )
  for (const d of a.definitions) {
    if (d.kind === "choice") {
      check(d.choices?.length, "Missing parameter choices")
      unique(d.choices, "choice")
    }
  }
  const existing = await ctx.db
    .query("productCategories")
    .withIndex("by_path", (q) => q.eq("path", path))
    .unique()
  if (!existing) return ctx.db.insert("productCategories", { path, definitions: a.definitions })
  const products = (await ctx.db.query("products").collect()).filter(
    (p) => p.details?.category === path,
  )
  const ids = new Set(products.map((p) => p._id))
  for (const p of products) parameters(p.details?.parameters, a.definitions)
  for (const v of await ctx.db.query("productVariants").collect())
    if (ids.has(v.productId)) parameters(v.rules?.parameters, a.definitions)
  await ctx.db.patch("productCategories", existing._id, { definitions: a.definitions })
  return existing._id
}
export function validateUrl(url: string, video = false) {
  check(
    !/[\s\\]/.test(url) &&
      (/^(?:https?:\/\/[^/]|\/(?!\/))/.test(url) ||
        (!video &&
          /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(url) &&
          url.length <= 524288)),
    "Invalid media URL",
  )
}
async function validateDetails(ctx: MutationCtx, a: Draft) {
  const d = a.details ?? {}
  const category = d.category
    ? await ctx.db
        .query("productCategories")
        .withIndex("by_path", (q) => q.eq("path", d.category!))
        .unique()
    : null
  check(!d.category || category, "Unknown category")
  const defs = category?.definitions ?? []
  parameters(d.parameters, defs)
  unique(
    (d.channels ?? []).map((c) => c.name.trim().toLowerCase()),
    "channel",
  )
  unique(
    (d.translations ?? []).map((c) => c.locale),
    "locale",
  )
  const shared = d.sharedContent ?? []
  unique(
    shared.map((c) => JSON.stringify([c.contentId, c.placement])),
    "shared content",
  )
  check(
    shared.filter((c) => c.placement === "sizeGuide").length + (d.sizeGuide?.trim() ? 1 : 0) <= 1,
    "Select one size guide",
  )
  for (const ref of shared)
    check(await ctx.db.get("sharedContents", ref.contentId), "Unknown shared content")
  for (const translation of d.translations ?? []) {
    const rows = translation.options ?? []
    unique(
      rows.map((row) => JSON.stringify([row.option, row.source])),
      "option translation",
    )
    for (const row of rows)
      check(
        row.source.trim() &&
          row.text.trim() &&
          a.options.some((o) =>
            row.option
              ? o.name === row.option && o.values.includes(row.source)
              : o.name === row.source || o.values.includes(row.source),
          ),
        "Invalid option translation",
      )
  }
  unique(d.relatedIds ?? [], "recommendation")
  for (const id of d.relatedIds ?? [])
    check(id !== a.productId && (await ctx.db.get("products", id)), "Invalid related product")
  const match = (name?: string, value?: string) =>
    a.options.some((o) => o.name === name && o.values.includes(value ?? ""))
  for (const m of d.media ?? []) {
    validateUrl(m.url, m.kind === "video")
    if (m.poster) validateUrl(m.poster)
    if (m.option || m.value) check(match(m.option, m.value), "Invalid media option")
    if (m.storageId)
      check(
        (await ctx.getPublicStorage("media").getPublicUrl(m.storageId)) === m.url,
        "Invalid uploaded media",
      )
  }
  for (const s of d.swatches ?? []) {
    check(match(s.option, s.value), "Invalid swatch")
    if (s.image) validateUrl(s.image)
  }
  return defs
}
export function validatePublishedVariant(
  variant: Pick<Variant, "active" | "rules" | "priceMinor">,
  locations: ReadonlySet<string>,
) {
  check(variant.priceMinor > 0n, "Invalid variant price")
  const rules = variant.rules
  if (!variant.active || rules?.requiresShipping === false) return
  if (rules?.offers?.length || rules?.routes?.length)
    check(
      [...locations].some((id) => canSupply(rules, id)),
      "No available shipping route or pickup",
    )
}

async function validateVariant(
  ctx: MutationCtx,
  v: Variant,
  defs: Definitions,
  all: Doc<"productVariants">[],
  locations: Set<string>,
  unpriced: boolean,
) {
  const r = v.rules ?? {}
  check(
    (v.priceMinor > 0n || (unpriced && v.priceMinor === 0n)) &&
      (v.compareAtMinor === undefined || v.compareAtMinor > v.priceMinor) &&
      (v.privateTerms?.costMinor ?? 0n) >= 0n,
    "Invalid variant price",
  )
  if (v.imageUrl) validateUrl(v.imageUrl)
  parameters(r.parameters, defs)
  const min = r.minimum ?? 1n
  check(
    min > 0n &&
      (r.increment ?? 1n) > 0n &&
      (r.maximum === undefined || r.maximum >= min) &&
      (r.unitQuantity ?? 1n) > 0n &&
      (r.weightGrams ?? 0n) >= 0n,
    "Invalid measurement or quantity",
  )
  unique(
    (r.tiers ?? []).map((t) => String(t.minimum)),
    "tier",
  )
  for (const tier of r.tiers ?? []) check(tier.minimum > 0n && tier.priceMinor > 0n, "Invalid tier")
  unique(
    (r.markets ?? []).map((m) => m.country),
    "market",
  )
  for (const m of r.markets ?? [])
    check(
      /^[A-Z]{2}$/.test(m.country) &&
        /^[A-Z]{3}$/.test(m.currency) &&
        m.priceMinor > 0n &&
        m.taxBps >= 0n &&
        m.taxBps <= 10000n,
      "Invalid market",
    )
  unique(
    (r.offers ?? []).map((o) => o.locationId),
    "source",
  )
  for (const o of r.offers ?? [])
    check(locations.has(o.locationId) && o.priceMinor > 0n, "Invalid source")
  unique(
    (r.routes ?? []).map((o) => JSON.stringify([o.locationId, o.country, o.service])),
    "route",
  )
  for (const o of r.routes ?? [])
    check(
      locations.has(o.locationId) &&
        o.service.trim() &&
        o.firstMinor >= 0n &&
        o.additionalMinor >= 0n &&
        /^[A-Z]{2}$/.test(o.country),
      "Invalid route",
    )
  const prices = v.privateTerms?.customerPrices ?? []
  unique(
    prices.map((p) => JSON.stringify([p.customerId, p.locationId])),
    "customer price",
  )
  for (const p of prices)
    check(
      p.priceMinor > 0n &&
        (!p.locationId || locations.has(p.locationId)) &&
        (await ctx.db.get("customers", p.customerId)),
      "Invalid customer price",
    )
  unique(
    (r.bundle ?? []).map((b) => b.variantId),
    "component",
  )
  const isPart =
    v.variantId && all.some((o) => o.rules?.bundle?.some((b) => b.variantId === v.variantId))
  if (isPart || r.bundle?.length)
    check(
      !r.allowBackorder && r.tracked !== false && !(isPart && r.bundle?.length),
      "Invalid bundle inventory policy",
    )
  for (const b of r.bundle ?? []) {
    const target = all.find((o) => o._id === b.variantId)
    check(
      target &&
        target._id !== v.variantId &&
        !target.rules?.bundle?.length &&
        target.rules?.tracked !== false &&
        !target.rules?.allowBackorder &&
        b.quantity > 0n,
      "Invalid bundle component",
    )
  }
  unique(
    (v.stock ?? []).map((s) => s.locationId),
    "stock location",
  )
  for (const s of v.stock ?? [])
    check(locations.has(s.locationId) && s.onHand >= 0n, "Invalid stock")
}
async function writeStock(ctx: MutationCtx, variantId: Id<"productVariants">, v: Variant) {
  for (const s of v.stock ?? [])
    await setStockHandler(ctx, { ...s, variantId, expectedOnHand: s.expectedOnHand ?? 0n })
}
async function memberships(
  ctx: MutationCtx,
  productId: Id<"products">,
  ids: Draft["collectionIds"],
) {
  unique(ids, "collection")
  const members = await ctx.db
    .query("collectionProducts")
    .withIndex("by_productId", (q) => q.eq("productId", productId))
    .collect()
  for (const m of members)
    if (!ids.includes(m.collectionId)) await ctx.db.delete("collectionProducts", m._id)
  for (const collectionId of ids) {
    if (members.some((m) => m.collectionId === collectionId)) continue
    check(await ctx.db.get("collections", collectionId), "Invalid collection")
    const last = await ctx.db
      .query("collectionProducts")
      .withIndex("by_collectionId_position", (q) => q.eq("collectionId", collectionId))
      .order("desc")
      .first()
    await ctx.db.insert("collectionProducts", {
      collectionId,
      productId,
      position: (last?.position ?? -1n) + 1n,
    })
  }
}
export function saveImportedDraft(
  ctx: MutationCtx,
  input: { sku: string; title: string; description: string },
) {
  return saveProduct(
    ctx,
    {
      title: input.title,
      description: input.description,
      status: "draft",
      collectionIds: [],
      options: [],
      variants: [{ sku: input.sku, selectedOptions: [], priceMinor: 0n, active: true }],
    },
    true,
  )
}
export function saveProductHandler(ctx: MutationCtx, a: Draft) {
  return saveProduct(ctx, a, false)
}
async function saveProduct(ctx: MutationCtx, a: Draft, unpriced: boolean) {
  await staff(ctx)
  const existing = a.productId ? await ctx.db.get("products", a.productId) : null
  check((!a.productId || existing) && a.title.trim() && a.variants.length, "Invalid product")
  const handle =
    a.handle?.trim() ||
    existing?.handle ||
    encodeURIComponent(a.variants[0].sku.trim().toLowerCase())
  const duplicate = await ctx.db
    .query("products")
    .withIndex("by_handle", (q) => q.eq("handle", handle))
    .first()
  check(
    handle &&
      !/[/?#\\\s]/.test(handle) &&
      handle !== "." &&
      handle !== ".." &&
      (!duplicate || duplicate._id === a.productId),
    "Invalid or duplicate handle",
  )
  const defs = await validateDetails(ctx, a)
  const all = await ctx.db.query("productVariants").collect()
  const own = all.filter((v) => v.productId === a.productId)
  const ids = a.variants.flatMap((v) => (v.variantId ? [v.variantId] : []))
  unique(ids, "variant")
  check(ids.length === own.length && own.every((v) => ids.includes(v._id)), "Variant list changed")
  unique(
    [
      ...all.filter((v) => v.productId !== a.productId).map((v) => v.sku),
      ...a.variants.map((v) => v.sku.trim().toUpperCase()),
    ],
    "SKU",
  )
  const keys = a.variants.map((v) => optionKey(a.options, v.selectedOptions))
  unique(keys, "combination")
  const locations = new Set(
    (await ctx.db.query("locations").collect()).filter((l) => l.active).map((l) => l._id),
  )
  for (const v of a.variants) {
    await validateVariant(ctx, v, defs, all, locations, unpriced)
    if (a.status === "active") validatePublishedVariant(v, locations)
    for (const b of v.rules?.bundle ?? [])
      check(!ids.includes(b.variantId), "Bundle components must belong to another product")
  }
  const images = (a.details?.media ?? []).filter((m) => m.kind === "image").map((m) => m.url)
  const { tags = [], ...stored } = a.details ?? {}
  const doc = {
    title: a.title.trim(),
    description: a.description,
    details: a.details?.channels
      ? {
          ...stored,
          channels: a.details.channels.map(({ name, published, externalId }) => {
            // Sync errors are provider receipts. A product edit must not overwrite them.
            const prior = existing?.details?.channels?.find(
              (c) => c.name.trim().toLowerCase() === name.trim().toLowerCase(),
            )
            return {
              name: name.trim(),
              published,
              externalId:
                externalId === undefined ? prior?.externalId : externalId.trim() || undefined,
              error: prior?.error,
            }
          }),
        }
      : a.details
        ? stored
        : undefined,
    handle,
    status: a.status,
    options: a.options,
    imageUrls: images,
  }
  const productId = a.productId ?? (await ctx.db.insert("products", doc))
  if (a.productId) await ctx.db.patch("products", productId, doc)
  if (a.productId || tags.length) await setProductTags(ctx, productId, tags)
  const mediaIds = (d: Draft["details"]) =>
    new Set(d?.media?.flatMap((m) => (m.storageId ? [m.storageId] : [])) ?? [])
  const before = mediaIds(existing?.details),
    after = mediaIds(a.details)
  for (const id of after) if (!before.has(id)) await ctx.getPublicStorage("media").addRef(id)
  for (const id of before) if (!after.has(id)) await ctx.getPublicStorage("media").removeRef(id)
  const saved: Id<"productVariants">[] = []
  for (const [i, v] of a.variants.entries()) {
    const record = {
      productId,
      sku: v.sku.trim().toUpperCase(),
      barcode: v.barcode?.trim() || undefined,
      selectedOptions: v.selectedOptions,
      optionKey: keys[i],
      priceMinor: v.priceMinor,
      compareAtMinor: v.compareAtMinor,
      active: v.active,
      imageUrl: v.imageUrl || undefined,
      rules: v.rules,
      privateTerms: v.privateTerms,
    }
    const variantId = v.variantId ?? (await ctx.db.insert("productVariants", record))
    if (v.variantId) await ctx.db.patch("productVariants", variantId, record)
    await writeStock(ctx, variantId, v)
    saved.push(variantId)
  }
  await memberships(ctx, productId, a.collectionIds)
  return { productId, variantId: saved[0] }
}

export async function productDetails(ctx: QueryCtx, rows: Doc<"products">[]) {
  const assigned = await targetTags(
    ctx,
    "products",
    rows.map((p) => p._id),
  )
  return rows.map((p, i) => ({
    ...p,
    details: assigned[i].length ? { ...p.details, tags: assigned[i] } : p.details,
  }))
}

// A channel integration reads one projection and acknowledges that exact revision.
export function channelListing(
  product: Doc<"products">,
  all: Doc<"productVariants">[],
  name: string,
  contents: Doc<"sharedContents">[],
) {
  const channel = product.details?.channels?.find(
    (c) => c.name.trim().toLowerCase() === name.trim().toLowerCase(),
  )
  if (!channel) return null
  const { channels, ...details } = product.details ?? {}
  const listing = {
    name: channel.name,
    productId: product._id,
    published: channel.published && product.status === "active",
    title: product.title,
    handle: product.handle,
    description: product.description,
    options: product.options,
    imageUrls: product.imageUrls,
    sharedContents: contents.filter((c) =>
      details.sharedContent?.some((r) => r.contentId === c._id),
    ),
    details: { ...details, sections: details.sections?.filter((s) => !s.hidden) },
    variants: all
      .filter((v) => v.productId === product._id && v.active)
      .sort((a, b) => (a._id < b._id ? -1 : 1))
      .map(({ privateTerms, ...variant }) => variant),
  }
  return {
    ...listing,
    externalId: channel.externalId,
    error: channel.error,
    revision: digest(listing),
  }
}
