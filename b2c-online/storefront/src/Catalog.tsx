"use client"
import { SelectField, SelectItem } from "./components/ui/select"
import { Fragment, useEffect, useState, useRef } from "react"
import Link from "next/link"
import {
  ArrowUpRight,
  Plus,
  Heart,
  Share2,
  X,
  ChevronLeft,
  ChevronRight,
  Search,
  ImageIcon,
  ArrowRight,
} from "lucide-react"
import type { Store, Variant, Product } from "./store"
import "./catalog.css"
import { useSearchParams } from "next/navigation"
import {
  collectionLabel,
  categoryPaths,
  mediaUrl,
  localize,
  variantImage,
  summary,
  optionVariant,
} from "./merchandising"
import { Gallery, RichText, Specifications } from "./ProductContent"
import { Purchase } from "./Purchase"
import { ProductSupport } from "./Care"
import { api } from "../../arcubase/_generated/api"
import { sf } from "./session"
import type { Selection } from "../../arcubase/lib/offer"
import { catalogOffers, displayPrice } from "./pricing"

export type Props = {
  store: Store
  slug?: string
  add: (v: Variant, n: bigint, buy?: boolean, selection?: Selection) => void
  saving: boolean
}

function variants(store: Store, p: Product) {
  return store.catalog.variants.filter((v) => v.productId === p._id)
}
function matches(store: Store, p: Product, q: string) {
  const words = [
    p.title,
    ...store.catalog.collections
      .filter((c) => store.catalog.members.some((m) => m.productId === p._id && m.collectionId === c._id))
      .flatMap((c) => [c.title, collectionLabel(c.title, store.t)]),
    summary(p.description),
    p.details?.brand,
    p.details?.productType,
    p.details?.category,
    p.details?.subtitle,
    ...(p.details?.translations?.flatMap((row) => [
      row.title,
      summary(row.description ?? ""),
      row.subtitle,
      ...(row.options?.map((o) => o.text) ?? []),
    ]) ?? []),
    ...variants(store, p).flatMap((v) => [v.sku, ...v.selectedOptions.map((o) => o.value)]),
  ]
    .join(" ")
    .toLowerCase()
  return q
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((term) => words.includes(term))
}
type Offers = ReturnType<typeof catalogOffers>
function offersFor(store: Store, p: Product) {
  return variants(store, p).flatMap((v) => catalogOffers(v, store.catalog.shop))
}
function priceLabel(store: Store, offers: Offers) {
  const price = displayPrice(offers)
  if (!price)
    return offers.length
      ? store.t("Select options for price", "选择购买条件查看价格")
      : store.t("Sold out", "已售罄")
  return (price.from ? store.t("From ", "起价 ") : "") + store.money(price.priceMinor, price.currency)
}
function productUrl(p: Product) {
  return "/products/" + encodeURIComponent(p.handle)
}
function byHandle(handle: string, slug?: string) {
  return handle === slug || encodeURIComponent(handle) === slug
}
function Picture({ src, alt = "" }: { src?: string; alt?: string }) {
  return src ? <img src={mediaUrl(src)} alt={alt} /> : <ImageIcon size={34} strokeWidth={1} />
}

function Grid({
  products,
  store,
  add,
  saving,
  offers,
}: Props & { products: Product[]; offers?: Map<Product, Offers> }) {
  const { t, lines } = store
  const arrivals = store.catalog.collections.find(
    (c) => collectionLabel(c.title, t) === t("New Arrivals", "新品上架"),
  )
  const newIds = new Set(
    store.catalog.members.filter((m) => m.collectionId === arrivals?._id).map((m) => m.productId),
  )
  const [selected, select] = useState<Record<string, string>>({})
  return (
    <div className="fs-grid">
      {products.map((p) => {
        const vs = variants(store, p)
        const { title, option } = localize(p, store.zh)
        const swatches =
          p.options.length === 1
            ? p.options[0].values.flatMap((value) => {
                const swatch = p.details?.swatches?.find(
                  (s) => s.option === p.options[0].name && s.value === value,
                )
                const variant = vs.find((v) =>
                  v.selectedOptions.some((o) => o.name === p.options[0].name && o.value === value),
                )
                return (swatch?.image || swatch?.color) && variant ? [{ swatch, variant }] : []
              })
            : []
        const active = swatches.find((s) => s.variant._id === selected[p._id])?.variant
        const allOffers = offers?.get(p) ?? offersFor(store, p)
        const lowest = displayPrice(allOffers)
        const first =
          active ??
          swatches.find((s) => s.variant._id === lowest?.variantId)?.variant ??
          swatches[0]?.variant ??
          vs[0]
        const choices = active ? allOffers.filter((o) => o.variantId === active._id) : allOffers
        const soldOut = !choices.length
        const href = productUrl(p) + (active ? "?variant=" + encodeURIComponent(active._id) : "")
        const cover = p.details?.media?.[0]
        const image = swatches.length
          ? variantImage(p, first)
          : cover?.poster || p.imageUrls[0] || first?.imageUrl
        const quick =
          first &&
          (vs.length === 1 || active || (swatches.length === vs.length && first._id === lowest?.variantId)) &&
          !first.rules &&
          !first.personalPrices.some((p) => p.locationId) &&
          lines.every((l) => l.currency === store.catalog.shop.currency) &&
          first.available > (lines.find((l) => l.variantId === first._id)?.quantity ?? 0n)
        return (
          <article className="fs-tile" key={p._id}>
            <Link href={href}>
              <div className="fs-pic">
                <Picture src={image} alt={cover?.alt || title} />
                {!swatches.length && p.imageUrls[1] && (
                  <img className="fs-alt" alt="" loading="lazy" src={mediaUrl(p.imageUrls[1])} />
                )}
                {soldOut ? (
                  <span>{t("Sold out", "已售罄")}</span>
                ) : !choices.some((o) => o.inStock) ? (
                  <span>{t("Backorder", "可预订")}</span>
                ) : newIds.has(p._id) ? (
                  <span>{t("New", "新品")}</span>
                ) : null}
              </div>
              <span className="fs-name">{title}</span>
            </Link>
            <div className="fs-meta">
              {!soldOut && <span>{priceLabel(store, choices)}</span>}
              {swatches.length > 0 && (
                <div className="fs-swatches">
                  {swatches.map(({ swatch, variant }) => {
                    const label = option(swatch.value, swatch.option)
                    return (
                      <button
                        key={variant._id}
                        aria-label={label}
                        title={label}
                        aria-pressed={first === variant}
                        style={{ backgroundColor: swatch.color }}
                        onClick={() => select((prev) => ({ ...prev, [p._id]: variant._id }))}
                      >
                        {swatch.image && <Picture src={swatch.image} />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            {!soldOut &&
              (quick ? (
                <button
                  className="fs-quick"
                  aria-label={t("Quick add ", "快速加购 ") + title}
                  disabled={saving}
                  onClick={() => add(first, 1n)}
                >
                  <Plus />
                </button>
              ) : (
                <Link className="fs-quick" aria-label={t("View options ", "查看规格 ") + title} href={href}>
                  <ArrowUpRight />
                </Link>
              ))}
          </article>
        )
      })}
    </div>
  )
}
function All({ store, href = "/collections/all" }: { store: Store; href?: string }) {
  return (
    <Link className="fs-all" href={href}>
      {store.t("View all", "查看全部")} <ArrowRight size={17} />
    </Link>
  )
}
function Home(props: Props) {
  const {
    store: {
      catalog: { products, collections, members },
      t,
    },
  } = props
  const [slide, showSlide] = useState(0)
  const hibi = products.some((p) => p.imageUrls.some((url) => url.startsWith("/hibi/")))
  const groups = collections.map((c) => {
    const items = members
      .filter((m) => m.collectionId === c._id)
      .sort((a, b) => Number(a.position - b.position))
      .flatMap((m) => products.filter((p) => p._id === m.productId))
    const cover = items.find((p) => p.imageUrls[0] || p.details?.media?.[0]?.poster)
    return {
      items,
      url: "/collections/" + encodeURIComponent(c.handle),
      title: collectionLabel(c.title, t),
      photo: cover?.details?.media?.[0]?.poster || cover?.imageUrls[0],
    }
  })
  const arrivals = groups.find((g) => g.title === t("New Arrivals", "新品上架"))
  const newest = arrivals?.items.length
    ? arrivals.items
    : [...products].sort((a, b) => b._creationTime - a._creationTime)
  const featured = newest.slice(0, 4)
  const more = products.filter((p) => !featured.includes(p)).slice(0, 8)
  const coffee = groups.find((g) => g.title === t("Coffee & Tea", "咖啡与茶"))
  const table = groups.find((g) => g.title === t("Tableware", "餐桌器皿"))
  const drink = groups.find((g) => g.title === t("Drinkware", "随行水具"))
  const tiles = groups
    .filter((g) => g !== arrivals)
    .map((g) => {
      const photo = g === coffee ? "tea" : g === table ? "table" : g === drink ? "travel" : undefined
      return { ...g, photo: hibi && photo ? "/hibi/" + photo + ".webp" : g.photo }
    })
  const defaults = hibi
    ? [
        ...(table
          ? [
              {
                photo: "/hibi/table.webp",
                caption: "MUI COLLECTION",
                title: t("A table for every season", "一日三餐，四季器物"),
                label: t("Explore tableware", "探索餐桌器皿"),
                url: table.url,
              },
            ]
          : []),
        ...(coffee
          ? [
              {
                photo: "/hibi/tea.webp",
                caption: "LUX COLLECTION",
                title: t("Slow sips, soft light", "光影之间，慢饮一杯"),
                label: t("Shop coffee & tea", "选购咖啡与茶"),
                url: coffee.url,
              },
            ]
          : []),
        {
          photo: "/hibi/travel.webp",
          caption: "DAILY ESSENTIALS",
          title: t("Everyday essentials", "日日相伴的器物"),
          label: t("Shop all products", "选购全部商品"),
          url: "/collections/all",
        },
      ]
    : [
        {
          photo: "/forma.webp",
          caption: "THE LIVING COLLECTION",
          title: t("Objects for slower living", "为日常，留一份从容"),
          label: t("Shop all products", "浏览全部商品"),
          url: "/collections/all",
        },
        ...groups
          .filter((g) => g.photo)
          .slice(0, 2)
          .map((g) => ({
            ...g,
            caption: t("COLLECTION", "系列精选"),
            label: t("Explore collection", "探索系列"),
          })),
      ]
  const custom = props.store.catalog.banners?.filter(
    (b) =>
      b.url === "/collections/all" ||
      groups.some((g) => g.url === b.url) ||
      products.some((p) => productUrl(p) === b.url),
  )
  const slides = custom?.length ? custom : defaults
  const index = slide % slides.length
  const current = slides[index]
  return (
    <>
      <section className="fs-scene" data-hibi={hibi} aria-label={t("Featured collections", "推荐系列")}>
        <Picture src={current.photo} />
        <div className="fs-heroCopy" aria-live="polite">
          <small>{current.caption}</small>
          <h1>{current.title}</h1>
          <Link className="btn" href={current.url}>
            {current.label}
            <ArrowRight size={19} />
          </Link>
        </div>
        {slides.length > 1 && (
          <>
            <div className="fs-pager">
              {slides.map((s, i) => (
                <button
                  key={s.url + i}
                  aria-label={t("Slide " + (i + 1), "第 " + (i + 1) + " 张")}
                  aria-pressed={index === i}
                  onClick={() => showSlide(i)}
                />
              ))}
            </div>
            <div className="fs-arrows">
              <button
                aria-label={t("Previous slide", "上一张")}
                onClick={() => showSlide((index + slides.length - 1) % slides.length)}
              >
                <ChevronLeft size={19} />
              </button>
              <button
                aria-label={t("Next slide", "下一张")}
                onClick={() => showSlide((index + 1) % slides.length)}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          </>
        )}
      </section>
      <section className="fs-wrap">
        <div className="fs-bar">
          <h2>{t("New arrivals", "新品上架")}</h2>
          <All store={props.store} href={arrivals?.url} />
        </div>
        {newest.length ? <Grid {...props} products={featured} /> : <p>{t("No products yet", "暂无商品")}</p>}
        {tiles.length > 0 && (
          <div className="fs-cats">
            {tiles.map((g) => (
              <Link key={g.url} href={g.url}>
                {g.photo && <Picture src={g.photo} />}
                <span>{g.title}</span>
                <ArrowRight />
              </Link>
            ))}
          </div>
        )}
        {!!more.length && (
          <>
            <div className="fs-bar">
              <h2>{t("More to explore", "更多好物")}</h2>
            </div>
            <Grid {...props} products={more} />
          </>
        )}
      </section>
    </>
  )
}
export function SearchPage(props: Props) {
  return <CatalogPage {...props} slug="all" home={false} search />
}
export function CatalogPage(props: Props & { home: boolean; search?: boolean }) {
  const search = props.search
  const params = useSearchParams()
  const { store, slug, home } = props
  const {
    catalog: { collections, products, members },
    t,
  } = store
  const [q, query] = useState(params.get("q") ?? ""),
    [stock, available] = useState(false),
    [sort, order] = useState("default")
  const [min, setMin] = useState(""),
    [max, setMax] = useState("")
  const [filtersOpen, toggleFilters] = useState(false)
  const category = params.get("category")
  const saved = params.get("favorites") === "1"
  if (home) return <Home {...props} />
  const all = slug === "all"
  const collection = collections.find((c) => byHandle(c.handle, slug))
  const list = all
    ? products
    : members
        .filter((m) => m.collectionId === collection?._id)
        .sort((a, b) => Number(a.position - b.position))
        .flatMap((m) => products.filter((p) => p._id === m.productId))
  const offers = new Map<Product, Offers>()
  const visible = list.filter((p) => {
    if (
      (saved && !store.catalog.favorites.includes(p._id)) ||
      (category && !categoryPaths(p.details?.category).includes(category)) ||
      !matches(store, p, q)
    )
      return false
    const choices = offersFor(store, p).filter(
      (o) =>
        (!stock || o.inStock) &&
        (!(min || max) || o.currency === store.catalog.shop.currency) &&
        (!min || Number(o.priceMinor) >= Math.round(Number(min) * 100)) &&
        (!max || Number(o.priceMinor) <= Math.round(Number(max) * 100)),
    )
    offers.set(p, choices)
    return !(stock || min || max) || !!choices.length
  })
  if (sort === "asc" || sort === "desc")
    visible.sort((a, b) => {
      const left = displayPrice(offers.get(a)!)
      const right = displayPrice(offers.get(b)!)
      if (!left || !right) return Number(!!right) - Number(!!left)
      return (
        left.currency.localeCompare(right.currency) ||
        Number(left.priceMinor - right.priceMinor) * (sort === "asc" ? 1 : -1)
      )
    })
  if (sort === "newest") visible.sort((a, b) => b._creationTime - a._creationTime)
  return (
    <section className="fs-wrap">
      <div className="fs-bar">
        <h1>
          {search
            ? t("Search", "搜索")
            : all
              ? saved
                ? t("Favorites", "我的收藏")
                : category || t("All products", "全部商品")
              : collection
                ? collectionLabel(collection.title, t)
                : t("Collection unavailable", "系列暂不可用")}
        </h1>
        {(!all || category || saved) && <All store={store} />}
      </div>
      {!search && !saved && collections.length > 0 && (
        <nav className="fs-tabs">
          <Link href="/collections/all" aria-current={all && !category ? "page" : undefined}>
            {t("All products", "全部商品")}
          </Link>
          {collections.map((c) => (
            <Link
              key={c._id}
              href={"/collections/" + encodeURIComponent(c.handle)}
              aria-current={c === collection ? "page" : undefined}
            >
              {collectionLabel(c.title, t)}
            </Link>
          ))}
        </nav>
      )}
      {search && (
        <form action="/search" className="fs-search fs-search-form">
          <input
            name="q"
            type="search"
            aria-label={t("Search products", "搜索商品")}
            placeholder={t("Search products, collections or colors", "搜索商品、系列或颜色")}
            autoFocus
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          <button aria-label={t("Search", "搜索")}>
            <Search size={19} />
          </button>
        </form>
      )}
      <div className="fs-filters">
        <span aria-live="polite">
          {t(visible.length === 1 ? "1 product" : visible.length + " products", visible.length + " 件商品")}
        </span>
        <button
          className="fs-filter-toggle"
          aria-controls="fs-refine"
          aria-expanded={filtersOpen}
          onClick={() => toggleFilters(!filtersOpen)}
        >
          {t("Filters", "筛选")}
          {stock || min || max || category || (!search && q) ? " •" : ""}
          <ChevronRight size={15} />
        </button>
        <SelectField aria-label={t("Sort by", "排序")} value={sort} onValueChange={(next) => order(next)}>
          <SelectItem value="default">{t("Featured", "默认排序")}</SelectItem>
          <SelectItem value="newest">{t("Newest", "最新上架")}</SelectItem>
          <SelectItem value="asc">{t("Price, low to high", "价格从低到高")}</SelectItem>
          <SelectItem value="desc">{t("Price, high to low", "价格从高到低")}</SelectItem>
        </SelectField>
        <div id="fs-refine" hidden={!filtersOpen}>
          {" "}
          {all && !saved && !!store.catalog.categories.length && (
            <label>
              {t("Category", "类目")}
              <SelectField
                value={category ? "category:" + category : "all"}
                onValueChange={(next) =>
                  store.go(
                    (search ? "/search" : "/collections/all") +
                      "?" +
                      new URLSearchParams({
                        ...(search && q ? { q } : {}),
                        ...(next !== "all" ? { category: next.slice(9) } : {}),
                      }).toString(),
                  )
                }
              >
                <SelectItem value="all">{t("All categories", "所有类目")}</SelectItem>
                {[...new Set(store.catalog.categories.flatMap((c) => categoryPaths(c.path)))]
                  .sort()
                  .map((path) => (
                    <SelectItem key={path} value={"category:" + path}>
                      {path}
                    </SelectItem>
                  ))}
              </SelectField>
            </label>
          )}
          {!search && (
            <label className="fs-search">
              <Search size={17} />
              <input
                type="search"
                aria-label={t("Search products", "搜索商品")}
                placeholder={t("Search products", "搜索商品")}
                value={q}
                onChange={(e) => query(e.target.value)}
              />
            </label>
          )}
          <label>
            <input type="checkbox" checked={stock} onChange={(e) => available(e.target.checked)} />
            {t("In stock", "仅看有货")}
          </label>
          <div className="fs-range">
            {store.catalog.shop.currency}
            <input
              type="number"
              aria-label={t("Minimum price", "最低价")}
              placeholder={t("Min price", "最低价")}
              value={min}
              min="0"
              step=".01"
              onChange={(e) => setMin(e.target.value)}
            />
            –
            <input
              type="number"
              aria-label={t("Maximum price", "最高价")}
              placeholder={t("Max price", "最高价")}
              value={max}
              min="0"
              step=".01"
              onChange={(e) => setMax(e.target.value)}
            />
          </div>
        </div>{" "}
      </div>
      {visible.length ? (
        <Grid {...props} products={visible} offers={offers} />
      ) : (
        <div className="fs-empty">
          <p>{t("No matching products", "没有符合条件的商品")}</p>
          <button
            className="btn secondary"
            onClick={() => {
              if (search) store.go("/search")
              else if (category || saved) store.go("/collections/all")
              query("")
              setMin("")
              setMax("")
              available(false)
              order("default")
            }}
          >
            {t("Reset filters", "清空筛选")}
          </button>
        </div>
      )}
    </section>
  )
}

export function ProductPage(props: Props) {
  const { store, slug } = props
  const { t, catalog, zh } = store
  const p = catalog.products.find((p) => byHandle(p.handle, slug))
  const identity = store.account?.email
  useEffect(() => {
    if (identity && p) void store.client.mutation(api.experience.visit, { productId: p._id }).catch(() => {})
  }, [identity, p?._id])
  const id = useSearchParams().get("variant")
  const guide = useRef<HTMLDialogElement>(null)
  const [status, notice] = useState("")
  const [pending, busy] = useState(false)
  if (!p)
    return (
      <section className="fs-wrap">
        <h1>{t("Product unavailable", "商品暂不可用")}</h1>
        <All store={store} />
      </section>
    )
  const vs = variants(store, p)
  const selected = vs.find((v) => v._id === id)
  const offers = new Map(vs.map((v) => [v, catalogOffers(v, catalog.shop)]))
  const inStock = (v: Variant) => offers.get(v)!.some((o) => o.inStock)
  const orderable = (v: Variant) => !!offers.get(v)!.length
  const v = selected ?? vs.find(inStock) ?? vs.find(orderable) ?? vs[0]
  const { title, subtitle, description, option, shared } = localize(p, zh, catalog.sharedContents)
  const sizeGuide = shared.sizeGuide[0]?.content || p.details?.sizeGuide
  const d = p.details
  const saved = catalog.favorites.includes(p._id)
  const category = categoryPaths(d?.category)
  const group = d?.group ? catalog.products.filter((item) => item.details?.group === d.group) : []
  const related = d?.relatedIds
    ? d.relatedIds.flatMap((id) =>
        catalog.products.filter((item) => item._id === id && variants(store, item).length),
      )
    : catalog.products.filter((item) => item._id !== p._id && variants(store, item).length).slice(0, 4)
  const variantLink = (item: Variant) => productUrl(p) + "?variant=" + encodeURIComponent(item._id)
  async function share() {
    const url = new URL(v ? variantLink(v) : productUrl(p!), location.href).href
    try {
      await navigator.clipboard.writeText(url)
      notice(t("Link copied", "链接已复制"))
    } catch {
      notice(url)
    }
  }
  async function favorite() {
    if (!store.account) {
      store.go("/account")
      return
    }
    busy(true)
    try {
      await store.client.mutation(sf.favorite, { productId: p!._id, enabled: !saved })
      await store.refresh()
      notice("")
    } catch {
      notice(t("Could not update favorites. Try again.", "收藏更新失败，请重试。"))
    } finally {
      busy(false)
    }
  }
  return (
    <section className="fs-wrap fs-product">
      <nav>
        <Link href="/">{t("Home", "首页")}</Link>
        <ChevronRight size={13} />
        <Link href="/collections/all">{t("All products", "全部商品")}</Link>
        {category.map((name, i) => (
          <Link key={i} href={"/collections/all?category=" + encodeURIComponent(name)}>
            <ChevronRight size={13} />
            {name.split(" / ").at(-1)}
          </Link>
        ))}
        <ChevronRight size={13} />
        {title}
      </nav>
      <div className="fs-detail">
        <Gallery key={v?._id} p={p} v={v} store={store} />
        <section className="fs-info">
          <div className="fs-tools">
            <small>{d?.brand || catalog.shop.name}</small>
            <button
              disabled={pending || props.saving}
              aria-label={
                saved
                  ? t("Remove from favorites", "取消收藏")
                  : store.account
                    ? t("Add to favorites", "收藏商品")
                    : t("Sign in to save", "登录后收藏")
              }
              aria-pressed={saved}
              onClick={favorite}
            >
              <Heart fill={saved ? "currentColor" : "none"} />
            </button>
            <button aria-label={t("Copy product link", "复制商品链接")} onClick={share}>
              <Share2 />
            </button>
          </div>
          {status && <p role="status">{status}</p>}
          <h1>{title}</h1>
          {subtitle && <p className="fs-subtitle">{subtitle}</p>}
          {id && !selected && (
            <p role="alert">
              {t(
                "The linked variant is no longer available. Please review your selection.",
                "链接中的规格已停售，请重新核对所选规格。",
              )}
            </p>
          )}
          {v ? (
            <Purchase {...props} key={v._id} v={v}>
              <Fragment key="product-options">
                {description && <RichText text={description} />}
                {group.length > 1 && (
                  <div className="fs-options">
                    <p>{d?.group}</p>
                    {group.map((item) => (
                      <Link
                        href={productUrl(item)}
                        key={item._id}
                        aria-current={item === p ? "page" : undefined}
                      >
                        {item.details?.groupLabel || localize(item, zh).title}
                      </Link>
                    ))}
                  </div>
                )}
                {p.options.map((o, index) => (
                  <div key={o.name} className="fs-options">
                    <p>
                      {option(o.name)}
                      {d?.swatches?.some((s) => s.option === o.name) &&
                        v.selectedOptions
                          .filter((x) => x.name === o.name)
                          .map((x) => <strong key={x.name}>　{option(x.value, o.name)}</strong>)}
                    </p>
                    {o.values.map((value) => {
                      const target = optionVariant(p.options, vs, v, index, value, inStock)
                      const swatch = d?.swatches?.find((s) => s.option === o.name && s.value === value)
                      return (
                        <button
                          key={value}
                          className={
                            swatch?.color && !swatch.image && target && inStock(target)
                              ? "fs-color"
                              : undefined
                          }
                          title={swatch ? option(value, o.name) : undefined}
                          aria-pressed={target === v}
                          disabled={!target}
                          onClick={() => {
                            if (target) {
                              window.history.replaceState(null, "", variantLink(target))
                              notice("")
                            }
                          }}
                        >
                          {swatch?.image ? (
                            <img src={mediaUrl(swatch.image)} alt="" />
                          ) : swatch?.color ? (
                            <i style={{ backgroundColor: swatch.color }} />
                          ) : null}
                          <span className="fs-choice-label">{option(value, o.name)}</span>
                          {!target ? (
                            <span>{t("Unavailable", "无此组合")}</span>
                          ) : !orderable(target) ? (
                            <span>{t("Sold out", "已售罄")}</span>
                          ) : !inStock(target) ? (
                            <span>{t("Backorder", "可预订")}</span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                ))}
                {sizeGuide && (
                  <>
                    <button className="fs-guide" onClick={() => guide.current?.showModal()}>
                      {t("Size guide", "尺码指南")}
                    </button>
                    <dialog ref={guide} className="fs-guide-dialog" aria-label={t("Size guide", "尺码指南")}>
                      <button
                        aria-label={t("Close guide", "关闭指南")}
                        onClick={() => guide.current?.close()}
                      >
                        <X />
                      </button>
                      <h2>{shared.sizeGuide[0]?.title || t("Size guide", "尺码指南")}</h2>
                      <RichText text={sizeGuide} />
                    </dialog>
                  </>
                )}
              </Fragment>
            </Purchase>
          ) : (
            <button className="btn" disabled>
              {t("Sold out", "已售罄")}
            </button>
          )}
          {!v && description && <RichText text={description} />}
          {v && <div className="fs-sku">SKU · {v.sku}</div>}

          <Specifications shared={shared} p={p} v={v} store={store} />
        </section>
      </div>
      <ProductSupport store={store} productId={p._id} />
      {!!related.length && (
        <>
          <div className="fs-bar">
            <h2>{t("You may also like", "你可能还喜欢")}</h2>
            <All store={store} />
          </div>
          <Grid {...props} products={related} />
        </>
      )}
    </section>
  )
}
