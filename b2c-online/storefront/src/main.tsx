"use client"
import { SelectField, SelectItem } from "./components/ui/select"
import { useEffect, useState, useRef, type FormEvent } from "react"
import { createContext, useContext, type ReactNode } from "react"
import { useRouter, usePathname } from "next/navigation"
import type { Catalog } from "./store"
import { AuthConfig, enUS, zhCN } from "@arcubase-packages/auth-react"
import {
  ArrowRight,
  UserRound,
  Search,
  ShoppingBag,
  Menu,
  X,
  Minus,
  Plus,
  Trash2,
  Globe2,
} from "lucide-react"
import {
  auth,
  client,
  sf,
  loadShop,
  startPurchase,
  createCart,
  complete,
  guestOrders,
  selectCart,
} from "./session"
import type { Id } from "../../arcubase/_generated/dataModel"
import type { Store, Variant } from "./store"
import { Account } from "./Account"
import { Purchase } from "./Purchase"
import { Checkout } from "./Checkout"
import { CatalogPage, ProductPage, SearchPage } from "./Catalog"
import "./style.css"
import { mediaUrl, localize, collectionLabel } from "./merchandising"
import { bagLine, bagSummary } from "./bag"
import { lineDetails, canOrder } from "./pricing"
import type { Selection } from "../../arcubase/lib/offer"

type Sheet = "bag" | "menu" | ""
type View = {
  store: Store
  add: (v: Variant, n: bigint, buy?: boolean, selection?: Selection) => Promise<void>
  saving: boolean
}
const Shopping = createContext<View | null>(null)
export function Browse({
  home = false,
  slug,
  product = false,
  search = false,
}: {
  home?: boolean
  slug?: string
  product?: boolean
  search?: boolean
}) {
  const view = useContext(Shopping)!
  if (search) return <SearchPage {...view} />
  return product ? <ProductPage {...view} slug={slug} /> : <CatalogPage {...view} slug={slug} home={home} />
}
export function App({
  initial,
  locale,
  children,
}: {
  initial: Catalog
  locale: boolean
  children: ReactNode
}) {
  const router = useRouter()
  const path = usePathname()
  const [ready, setReady] = useState(false)
  const direct = path === "/buy"
  const [loadedDirect, setLoadedDirect] = useState(false)
  useEffect(() => {
    if (ready && direct !== loadedDirect) void refresh().catch(failed)
  }, [direct, ready, loadedDirect])
  useEffect(() => {
    sheet("")
    error("")
  }, [path])
  const [zh, language] = useState(locale)
  const t = (en: string, cn: string) => (zh ? cn : en)
  const [data, update] = useState<Awaited<ReturnType<typeof loadShop>>>({
    catalog: initial,
    lines: [],
    user: undefined,
    cart: null,
    ids: [],
    account: null,
    discountCode: "",
  })
  const [problem, error] = useState("")
  const [editingDelivery, editDelivery] = useState<Variant["_id"]>()
  const [drawer, sheet] = useState<Sheet>("")
  const dialog = useRef<HTMLDialogElement>(null)
  const busy = useRef(false)
  const [saving, pending] = useState(false)
  const accountId = useRef<string | undefined>(undefined)
  const sequence = useRef(0)
  const resume = useRef("")
  function go(url: string) {
    if (
      !data.account &&
      url === "/account" &&
      (location.pathname === "/checkout" ||
        location.pathname === "/buy" ||
        location.pathname.startsWith("/products/"))
    )
      resume.current = location.pathname + location.search
    router.push(url)
    sheet("")
    error("")
    window.scrollTo(0, 0)
  }
  async function refresh() {
    const seq = ++sequence.current
    const isDirect = location.pathname === "/buy"
    const next = await loadShop(isDirect)
    if (sequence.current !== seq) return
    setLoadedDirect(isDirect)
    update(next)
    setReady(true)
    if (next.user && resume.current && location.pathname === "/account") {
      go(resume.current)
      resume.current = ""
    }
  }
  function failed() {
    error(
      t(
        "Could not update your shop. Check your connection and try again.",
        "暂时无法更新店铺数据，请检查连接后重试。",
      ),
    )
  }
  useEffect(() => {
    const back = () => {
      sheet("")
      error("")
    }
    window.addEventListener("popstate", back)
    const reload = () => {
      void refresh().catch(failed)
    }
    const start = async () => {
      if (!auth?.getSession()) await auth?.restore()
      accountId.current = auth?.getSession()?.user.id
      await refresh()
    }
    const unsub = auth?.subscribe((session) => {
      if (session?.user.id !== accountId.current) {
        accountId.current = session?.user.id
        setReady(false)
        update({
          catalog: initial,
          lines: [],
          user: undefined,
          cart: null,
          ids: [],
          account: null,
          discountCode: "",
        })
        reload()
      }
    })
    void start().catch(failed)
    const storage = (e: StorageEvent) => {
      if (e.key?.startsWith("store:")) reload()
    }
    window.addEventListener("storage", storage)
    return () => {
      unsub?.()
      window.removeEventListener("popstate", back)
      window.removeEventListener("storage", storage)
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = zh ? "zh-CN" : "en"
  }, [zh, data])
  useEffect(() => {
    if (drawer) {
      dialog.current?.showModal()
      dialog.current?.querySelector("input")?.focus()
    } else {
      dialog.current?.close()
      editDelivery(undefined)
    }
  }, [drawer])
  if ((!ready || direct !== loadedDirect) && problem)
    return (
      <div className="waiting">
        {problem ? (
          <>
            <p>{problem}</p>
            <button className="btn" onClick={() => location.reload()}>
              {t("Retry", "重试")}
            </button>
          </>
        ) : (
          t("Loading…", "加载中…")
        )}
      </div>
    )
  if (ready && direct !== loadedDirect) return <div className="waiting">{t("Loading…", "加载中…")}</div>
  const { catalog, cart, user, account } = data
  const lines = data.lines.map((line) => {
    const details = lineDetails(catalog, line)
    const text = details.product && localize(details.product, zh)
    const options = [
      details.variant?.selectedOptions.map((o) => text?.option(o.value, o.name)).join(" / "),
      details.location,
      line.selection?.pickup ? t("Pickup", "自提") : line.selection?.service,
      details.days,
      line.selection?.country,
    ]
      .filter(Boolean)
      .join(" · ")
    return { ...line, ...details, image: mediaUrl(details.image), title: text?.title ?? "", options }
  })
  const money = (n: bigint, currency = catalog.shop.currency, showCode = false) =>
    new Intl.NumberFormat(zh ? "zh-CN" : "en-US", {
      style: "currency",
      currency,
      currencyDisplay: !showCode && currency === catalog.shop.currency ? "symbol" : "code",
      minimumFractionDigits: n % 100n ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(Number(n) / 100)
  const store: Store = {
    ...data,
    lines,
    zh,
    t,
    client,
    money,
    go,
    refresh,
    logout: async () => {
      await auth?.signOut()
      go("/")
    },
    complete(id) {
      if (!cart) return
      go(complete(cart, id, user))
      update({ ...data, cart: null, ids: [], lines: [], discountCode: "" })
      void refresh().catch(failed)
    },
  }
  async function change(
    id: Variant["_id"],
    quantity: bigint,
    action: "add" | "set" | "buy",
    selection?: Selection,
  ) {
    if (busy.current || !data) return
    busy.current = true
    pending(true)
    error("")
    try {
      const v = data.catalog.variants.find((v) => v._id === id)
      const total =
        quantity + (action !== "add" ? 0n : (data.lines.find((l) => l.variantId === id)?.quantity ?? 0n))
      if (total > 0n && (!v || !canOrder(v, total, selection))) {
        error(t("Not enough stock for this quantity.", "可售库存不足，请减少数量。"))
        return
      }
      const current =
        action === "buy" ? await startPurchase(data.user) : (data.cart ?? (await createCart(data.user)))
      await client.mutation(sf.setLine, { ...current, variantId: id, quantity: total, selection })
      if (action === "buy") {
        go("/buy")
        return
      }
      await refresh()
      editDelivery(undefined)
      if (path !== "/cart") sheet("bag")
    } catch {
      failed()
    } finally {
      busy.current = false
      pending(false)
    }
  }
  const add = (variant: Variant, n: bigint, buy = false, selection?: Selection) =>
    change(variant._id, n, buy ? "buy" : "add", selection)
  const count = lines.reduce((n, l) => n + l.quantity, 0n)
  const { subtotal, issue, mixed } = bagSummary(lines, t)
  async function switchBag(id: Id<"carts">) {
    if (!user || busy.current) return
    busy.current = true
    pending(true)
    editDelivery(undefined)
    error("")
    try {
      selectCart(user, id)
      await refresh()
    } catch {
      if (cart) selectCart(user, cart.cartId)
      failed()
    } finally {
      pending(false)
      busy.current = false
    }
  }
  const link = (href: string, text: string) => (
    <a
      key={href}
      aria-current={href === path ? "page" : undefined}
      href={href}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey) {
          e.preventDefault()
          go(href)
        }
      }}
    >
      {text}
    </a>
  )
  const hibi = catalog.products.some((p) => p.imageUrls.some((url) => url.startsWith("/hibi/")))
  const logo = (
    <>
      {catalog.shop.name}
      {catalog.shop.name.toLowerCase() === "hibi" && <span>.</span>}
    </>
  )
  const collectionLink = (c: Catalog["collections"][number]) =>
    link("/collections/" + encodeURIComponent(c.handle), collectionLabel(c.title, t))
  const arrivals = catalog.collections.find((c) => c.title === "New Arrivals")
  const nav = (
    <>
      {link("/", t("Home", "首页"))}
      {arrivals && collectionLink(arrivals)}
      {link("/collections/all", t("Shop all", "全部商品"))}
      {catalog.collections.filter((c) => c !== arrivals).map(collectionLink)}
    </>
  )
  const lang = (
    <button
      className="language"
      onClick={() => {
        document.cookie = "shop-language=" + (zh ? "en" : "zh") + "; Max-Age=31536000; Path=/; SameSite=Lax"
        language(!zh)
      }}
    >
      <Globe2 size={17} />
      {t("中文", "EN")}
    </button>
  )
  const [, section, slug] = path.split("/")
  const orderId = section === "orders" && slug ? (decodeURIComponent(slug) as Id<"orders">) : undefined
  const token = ready && orderId ? guestOrders()[orderId] : undefined
  const login = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    pending(true)
    try {
      await client.mutation(sf.register, {
        displayName: String(form.get("name")),
        email: String(form.get("email")),
      })
      await refresh()
    } catch {
      failed()
    } finally {
      pending(false)
    }
  }
  const profile = auth?.getSession()?.user
  const signIn = (
    <section className="signin">
      {!auth ? (
        <p>
          {t(
            "Sign-in requires a secure connection and a configured customer account service.",
            "请使用安全连接并配置顾客登录服务。",
          )}
        </p>
      ) : !profile ? (
        <AuthConfig authClient={auth} localization={zh ? zhCN : enUS} signedIn={null} />
      ) : (
        <form onSubmit={login}>
          <h1>{t("Create your customer profile", "创建顾客档案")}</h1>
          <label>
            {t("Name", "姓名")}
            <input name="name" required defaultValue={profile.username} />
          </label>
          <label>
            {t("Email", "电子邮箱")}
            <input name="email" type="email" required defaultValue={profile.email} />
          </label>
          <button className="btn" disabled={saving}>
            {t("Continue", "继续")}
          </button>
          <button type="button" onClick={store.logout}>
            {t("Sign out", "退出登录")}
          </button>
        </form>
      )}
    </section>
  )
  const favorites = account && link("/collections/all?favorites=1", t("Favorites", "我的收藏"))
  const historyIds = ready ? Object.keys(guestOrders()).reverse() : []
  const notice = problem && (
    <div role="alert" className="notice">
      {problem}
      <button onClick={() => error("")}>
        <X size={17} />
      </button>
    </div>
  )
  const checkout = section === "checkout" || direct
  const bagPage = section === "cart"
  const bagTitle = t("Shopping bag", "购物车") + " (" + count + ")"
  const bag = (
    <>
      {user && data.ids.length > 1 && (
        <label className="bag-switch">
          {t("Saved bags", "已保存的购物车")}
          <SelectField
            aria-label={t("Saved bags", "已保存的购物车")}
            value={cart?.cartId}
            disabled={saving}
            onValueChange={(next) => switchBag(next as Id<"carts">)}
          >
            {data.ids.map((id, index) => (
              <SelectItem key={id} value={id}>
                {t("Bag ", "购物车 ")}
                {index + 1}
              </SelectItem>
            ))}
          </SelectField>
        </label>
      )}
      <div className="bag-items">
        {!lines.length ? (
          <div className="empty">
            <ShoppingBag size={36} />
            <h2>{t("Your bag is empty", "购物车还是空的")}</h2>
            <button className="btn" onClick={() => go("/collections/all")}>
              {t("Shop all", "浏览全部商品")}
            </button>
          </div>
        ) : (
          lines.map((l) => {
            const row = bagLine(l, store, mixed)
            return (
              <div className="bag-row" key={l._id}>
                {l.image ? <img alt="" src={l.image} /> : <ShoppingBag />}
                <div>
                  <strong>
                    {l.product ? (
                      <a
                        href={
                          "/products/" +
                          encodeURIComponent(l.product.handle) +
                          "?variant=" +
                          encodeURIComponent(l.variantId)
                        }
                      >
                        {l.title}
                      </a>
                    ) : (
                      t("Unavailable", "已下架")
                    )}
                  </strong>
                  <small>{l.options}</small>
                  {!l.valid && <small role="alert">{row.issue}</small>}
                  <div className="stepper">
                    <button
                      aria-label={t("Decrease", "减少")}
                      disabled={saving || row.decrease === undefined}
                      onClick={() =>
                        row.decrease !== undefined && change(l.variantId, row.decrease, "set", l.selection)
                      }
                    >
                      <Minus />
                    </button>
                    {String(l.quantity)}
                    <button
                      disabled={saving || !l.mayIncrease || !l.quoted}
                      aria-label={t("Increase", "增加")}
                      onClick={() => change(l.variantId, l.quantity + l.increment, "set", l.selection)}
                    >
                      <Plus />
                    </button>
                  </div>
                </div>
                <div>
                  <span>{row.amount}</span>
                  <button
                    disabled={saving}
                    aria-label={t("Remove", "移除")}
                    onClick={() => change(l.variantId, 0n, "set")}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
                {l.variant &&
                (l.variant.rules?.requiresShipping !== false ||
                  l.variant.rules.offers?.length ||
                  l.variant.rules.markets?.length ||
                  l.variant.personalPrices.some((p) => p.locationId)) ? (
                  <section className="bag-delivery">
                    <button
                      disabled={saving}
                      aria-expanded={editingDelivery === l.variantId}
                      onClick={() => editDelivery(editingDelivery === l.variantId ? undefined : l.variantId)}
                    >
                      {editingDelivery === l.variantId
                        ? t("Cancel", "取消")
                        : t("Change delivery", "修改配送")}
                    </button>
                    {editingDelivery === l.variantId && (
                      <Purchase
                        v={l.variant}
                        store={store}
                        saving={saving}
                        saveDelivery={(selection) => change(l.variantId, l.quantity, "set", selection)}
                      />
                    )}
                  </section>
                ) : null}
              </div>
            )
          })
        )}
      </div>
      {!!lines.length && (
        <div className="bag-total">
          {subtotal === undefined ? (
            <p role="alert">{issue}</p>
          ) : (
            <div>
              {t("Subtotal", "小计")}
              <b>{money(subtotal, lines[0]?.currency)}</b>
            </div>
          )}
          <p>{t("Shipping and discounts calculated at checkout.", "运费和优惠将在结账时计算。")}</p>
          <button className="btn" disabled={saving || !!issue} onClick={() => go("/checkout")}>
            {t("Checkout", "去结账")} <ArrowRight size={18} />
          </button>
          {!bagPage && (
            <a
              className="btn secondary"
              href="/cart"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey) {
                  e.preventDefault()
                  go("/cart")
                }
              }}
            >
              {t("View bag", "查看购物车")}
            </a>
          )}
          {link("/collections/all", t("Continue shopping", "继续选购"))}
        </div>
      )}
    </>
  )
  const brand = (
    <a
      className="wordmark"
      data-short={catalog.shop.name.length <= 6}
      href="/"
      onClick={(e) => {
        if (!e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          go("/")
        }
      }}
    >
      {logo}
    </a>
  )
  return (
    <>
      {checkout ? (
        <header className="store-head checkout-head">
          {brand}
          <button
            aria-label={t("Shopping bag", "购物车")}
            onClick={() => (direct ? go("/cart") : sheet("bag"))}
          >
            <ShoppingBag size={18} /> {t("Shopping bag", "购物车")}
          </button>
        </header>
      ) : (
        <>
          {hibi && (
            <div className="promo">
              {t("Everyday objects", "日日器物")}　 · 　
              {t("Coffee, tableware & travel", "咖啡与茶，餐桌与随行")}
            </div>
          )}
          <header className="store-head">
            <button className="menu-open" aria-label={t("Menu", "菜单")} onClick={() => sheet("menu")}>
              <Menu />
            </button>
            {brand}
            <nav>{nav}</nav>
            <div className="icons">
              <button aria-label={t("Search", "搜索")} onClick={() => go("/search")}>
                <Search />
              </button>
              <button aria-label={t("Account", "账户")} onClick={() => go("/account")}>
                <UserRound />
              </button>
              <button
                className="bag-open"
                aria-label={t("Shopping bag", "购物车")}
                onClick={() => (bagPage ? window.scrollTo(0, 0) : sheet("bag"))}
              >
                <ShoppingBag />
                {count > 0n && <span>{String(count)}</span>}
              </button>
            </div>
          </header>
        </>
      )}
      {!drawer && notice}
      {!drawer && !bagPage && data.ids.length > 1 && (
        <button className="bag-switch" onClick={() => sheet("bag")}>
          {t("Your bags are saved separately. Switch bags", "购物车已分别保存，点击切换")}
        </button>
      )}
      <main key={(user || "guest") + path}>
        {["", "collections", "products", "search"].includes(section) ? (
          <Shopping.Provider value={{ store, add, saving: saving || !ready }}>{children}</Shopping.Provider>
        ) : !ready ? (
          <div className="waiting">{t("Loading…", "加载中…")}</div>
        ) : bagPage ? (
          <section className="cart-page">
            <h1>{bagTitle}</h1>
            {bag}
          </section>
        ) : checkout ? (
          <Checkout key={cart?.cartId} store={store} openBag={() => sheet("bag")} />
        ) : [
            "account",
            "wallet",
            "orders",
            "addresses",
            "help",
            "returns",
            "profile",
            "reviews",
            "invoices",
            "support",
            "history",
            "membership",
            "points",
            "coupons",
          ].includes(section) ? (
          <>
            {account || token ? (
              <Account
                store={store}
                section={orderId ? "order" : section}
                orderId={orderId}
                guestToken={token}
              />
            ) : (
              signIn
            )}
            {!orderId && historyIds.length > 0 && (
              <div className="guest-orders">
                <h2>{t("Guest orders on this device", "此设备上的访客订单")}</h2>
                {historyIds.map((id, i) =>
                  link(
                    "/orders/" + encodeURIComponent(id),
                    t("Guest order ", "访客订单 ") + (historyIds.length - i),
                  ),
                )}
              </div>
            )}
          </>
        ) : (
          children
        )}
      </main>
      <footer className="store-foot">
        <div className="wordmark" data-short={catalog.shop.name.length <= 6}>
          {logo}
        </div>
        <nav>{nav}</nav>
        <nav>
          {favorites}
          {link("/account", t("My account", "我的账户"))}
          {link("/orders", t("Orders & returns", "订单与退货"))}
          {lang}
        </nav>
        <small>
          © {new Date().getFullYear()} {catalog.shop.name} · {catalog.shop.currency}
        </small>
      </footer>
      <dialog
        className="drawer"
        ref={dialog}
        aria-labelledby="drawer-title"
        onCancel={() => sheet("")}
        onClick={(e) => {
          if (e.target === dialog.current && e.clientX < e.currentTarget.getBoundingClientRect().left)
            sheet("")
        }}
      >
        <div className="drawer-heading">
          <h2 id="drawer-title">{drawer === "bag" ? bagTitle : t("Menu", "菜单")}</h2>
          <button aria-label={t("Close", "关闭")} onClick={() => sheet("")}>
            <X />
          </button>
        </div>
        {notice}
        {drawer === "menu" ? (
          <nav>
            {nav}
            {favorites}
            {link("/account", t("Account", "我的账户"))}
            {link("/orders", t("Orders", "我的订单"))}
            {lang}
          </nav>
        ) : (
          drawer === "bag" && bag
        )}
      </dialog>
    </>
  )
}
