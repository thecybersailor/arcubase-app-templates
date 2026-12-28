import { SelectField, SelectItem } from "./components/ui/select"
import { Benefits } from "./Benefits"
import { Ticket as Coupon, History as HistoryIcon, FileText, Gift, Award } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  ArrowLeft,
  ArrowRight,
  CircleX,
  Star,
  Heart,
  House,
  LogOut,
  MapPin,
  MessageCircle,
  PackageOpen,
  RotateCcw,
  ShoppingBag,
  UserRound,
  WalletCards,
  ChevronRight,
  CircleCheck,
  Clock3,
  Package,
  RefreshCw,
  Truck,
} from "lucide-react"
import { useSearchParams } from "next/navigation"
import type { FunctionResult } from "arcubase/server"
import { api } from "../../arcubase/_generated/api"
import type { Id } from "../../arcubase/_generated/dataModel"
import { AddressFields, type Address } from "./Checkout"
import { randomKey, type Store } from "./store"
import { localize, mediaUrl, variantImage } from "./merchandising"
import { auth, selectCart } from "./session"
import { readAttachment } from "../../attachments"
import { Care, OrderSupport } from "./Care"
import "./account.css"
import "./order-actions.css"

type Customer = NonNullable<Store["account"]>
type Order = FunctionResult<typeof api.storefront.order>
type Owner = { orderId: Id<"orders">; guestToken?: string }
type MemberProps = { store: Store; account: Customer }
type Props = {
  store: Store
  section: string
  orderId?: Id<"orders">
  guestToken?: string
}

function date(store: Store, time: number, detail = false) {
  return new Intl.DateTimeFormat(store.zh ? "zh-CN" : "en-US", {
    dateStyle: "medium",
    timeStyle: detail ? "short" : undefined,
  }).format(time)
}

function status(store: Store, value: string) {
  const { t } = store
  const names: Record<string, string> = {
    payment: t("Awaiting payment", "待付款"),
    dispatch: t("Awaiting dispatch", "待发货"),
    receipt: t("Awaiting receipt", "待收货"),
    review: t("Awaiting review", "待评价"),
    completed: t("Completed", "已完成"),
    withdrawn: t("Withdrawn", "已撤销"),
    open: t("In progress", "处理中"),
    closed: t("Fulfilled", "已履约"),
    cancelled: t("Cancelled", "已取消"),
    requested: t("Requested", "已申请"),
    approved: t("Approved", "已批准"),
    rejected: t("Declined", "已拒绝"),
    received: t("Received by store", "商家已收货"),
    pending: t("Awaiting confirmation", "待确认"),
    failed: t("Failed", "失败"),
    succeeded: t("Confirmed", "已确认"),
    reserved: t("Refund pending", "退款中"),
    settled: t("Refunded", "已退款"),
    void: t("Refund voided", "退款已撤销"),
    inTransit: t("In transit", "运输中"),
    outForDelivery: t("Out for delivery", "派送中"),
    delivered: t("Delivered", "已送达"),
    exception: t("Delivery exception", "配送异常"),
    returned: t("Returned", "已退回"),
    topUp: t("Top-up", "充值"),
    purchase: t("Purchase", "消费"),
    refund: t("Refund", "退款"),
  }
  return names[value] ?? value
}

function useAction(store: Store) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const lock = useRef(false)
  async function run(action: () => Promise<unknown>, success = "", failure = "") {
    if (lock.current) return
    lock.current = true
    setMessage("")
    setBusy(true)
    try {
      await action()
      setMessage(success)
    } catch {
      setMessage(
        failure ||
          store.t(
            "We couldn’t confirm the change. Refresh and check the latest status before retrying.",
            "未能确认操作结果，请刷新核对最新状态后再试。",
          ),
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return {
    busy,
    run,
    notice: message && (
      <p role="status" className="ca-note">
        {message}
      </p>
    ),
  }
}

function AddressText({ address: a }: { address: Address }) {
  return (
    <address>
      <strong>{a.recipient}</strong>
      <br />
      {a.line1 && (
        <>
          {a.line1}
          {a.line2 && ", " + a.line2}
          <br />
        </>
      )}
      {[a.city, a.region, a.postalCode, a.countryCode].filter(Boolean).join(" · ")}
      <br />
      {a.phone}
    </address>
  )
}
function Avatar({ account }: { account: Customer }) {
  return (
    <span className="ca-avatar" aria-hidden>
      {account.avatar ? (
        <img src={account.avatar} alt="" />
      ) : (
        Array.from(account.displayName || account.email)[0]
      )}
    </span>
  )
}

function History({ store }: { store: Store }) {
  const { client, t, catalog } = store
  const { busy, run, notice } = useAction(store)
  const [visits, setVisits] = useState<FunctionResult<typeof api.experience.history>>()
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setFailed(false)
    client.query(api.experience.history, {}).then(
      (rows) => {
        if (active) setVisits(rows)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [client, retry])
  function forget(productId?: Id<"products">) {
    if (!productId && !window.confirm(t("Clear your browsing history?", "清空所有浏览足迹？"))) return
    void run(async () => {
      await client.mutation(api.experience.forget, { productId })
      setVisits((rows) => rows?.filter((row) => productId && row.productId !== productId))
    })
  }
  if (failed)
    return (
      <button className="ca-link" onClick={() => setRetry((n) => n + 1)}>
        {t("Retry", "重试")}
      </button>
    )
  if (!visits) return <p>{t("Loading…", "加载中…")}</p>
  return (
    <>
      {notice}
      {visits.length ? (
        <div className="ca-between">
          <span>{t("Most recent first", "最近浏览")}</span>
          <button className="ca-link" disabled={busy} onClick={() => forget()}>
            {t("Clear all", "清空足迹")}
          </button>
        </div>
      ) : (
        <p>{t("No recently viewed products.", "还没有浏览足迹。")}</p>
      )}
      {visits.map(({ productId, visitedAt }) => {
        const product = catalog.products.find((item) => item._id === productId)
        return (
          <section className="ca-card ca-visit" key={productId}>
            <div>{product?.imageUrls[0] && <img src={mediaUrl(product.imageUrls[0])} alt="" />}</div>
            <div>
              {product ? (
                <a href={"/products/" + encodeURIComponent(product.handle)}>
                  {localize(product, store.zh).title}
                </a>
              ) : (
                t("Product unavailable", "商品已下架")
              )}
              <p>{date(store, visitedAt, true)}</p>
            </div>
            <button className="ca-link" disabled={busy} onClick={() => forget(productId)}>
              {t("Remove", "移除")}
            </button>
          </section>
        )
      })}
    </>
  )
}

function useUnread(store: Store, enabled: boolean) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    function refresh() {
      if (!document.hidden)
        void store.client
          .query(api.care.unread, {})
          .then((n) => {
            if (active) setCount(n)
          })
          .catch(() => {})
    }
    refresh()
    const timer = setInterval(refresh, 5500)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [store.client, enabled])
  return enabled ? count : 0
}

function Profile({ store, account }: MemberProps) {
  const { t, client } = store
  const { run, busy, notice } = useAction(store)
  return (
    <section className="ca-card">
      <h2>{t("Contact information", "联系信息")}</h2>
      <div className="ca-actions">
        <Avatar account={account} />
        <label className="ca-link ca-upload">
          {t("Change photo", "更换头像")}
          <input
            type="file"
            disabled={busy}
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ""
              if (file)
                void run(
                  async () => {
                    await client.mutation(api.experience.setAvatar, {
                      file: await readAttachment(file, "image"),
                    })
                    await store.refresh()
                  },
                  "",
                  t("Upload failed. Check the file type and size.", "上传失败，请检查图片格式和大小。"),
                )
            }}
          />
        </label>
        {account.avatar && (
          <button
            className="ca-link"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await client.mutation(api.experience.setAvatar, {})
                await store.refresh()
              })
            }
          >
            {t("Remove", "移除头像")}
          </button>
        )}
      </div>
      <p>{t("JPEG, PNG or WebP, up to 390 KB.", "支持 JPEG、PNG、WebP，最大 390 KB。")}</p>
      {account.verifiedPhone && (
        <p>
          {t("Verified phone", "已验证手机")} · {account.verifiedPhone}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          void run(
            async () => {
              await client.mutation(api.storefront.updateProfile, {
                displayName: String(data.get("name")).trim(),
                email: String(data.get("email")).trim(),
              })
              await store.refresh()
            },
            t("Contact information updated.", "联系信息已更新。"),
          )
        }}
      >
        <label className="ca-field">
          {t("Name", "姓名")}
          <input
            name="name"
            autoComplete="name"
            required
            pattern={".*\\S.*"}
            defaultValue={account.displayName}
          />
        </label>
        <label className="ca-field">
          {t("Contact email", "联系邮箱")}
          <input name="email" type="email" autoComplete="email" required defaultValue={account.email} />
        </label>
        <button className="btn" disabled={busy}>
          {t("Save changes", "保存修改")}
        </button>
      </form>
      {notice}
    </section>
  )
}

function AddressBook({ store, account }: MemberProps) {
  const { t, client } = store
  const { run, busy, notice } = useAction(store)
  const [edit, setEdit] = useState<Id<"customerAddresses"> | "new" | null>(null)
  const empty = {
    recipient: "",
    countryCode: store.zh ? "CN" : "US",
    line1: "",
    city: "",
    phone: "",
  }
  const [value, setValue] = useState<Address>(empty)
  return (
    <>
      {edit ? (
        <section className="ca-card">
          <h2>{edit === "new" ? t("New address", "新增地址") : t("Edit address", "编辑地址")}</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void run(async () => {
                if (edit === "new")
                  await client.mutation(api.storefront.saveAddress, {
                    address: value,
                  })
                else
                  await client.mutation(api.storefront.updateAddress, {
                    addressId: edit,
                    address: value,
                  })
                setEdit(null)
                await store.refresh()
              })
            }}
          >
            <AddressFields t={t} value={value} onChange={setValue} />
            <div className="ca-actions">
              <button className="btn" disabled={busy}>
                {t("Save address", "保存地址")}
              </button>
              <button type="button" className="ca-link" disabled={busy} onClick={() => setEdit(null)}>
                {t("Cancel", "取消")}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <div className="ca-grid">
            {account.addresses.map((a) => (
              <div key={a._id} className="ca-card">
                <div className="ca-between">
                  {a.preferred ? (
                    <strong>{t("Default address", "默认地址")}</strong>
                  ) : (
                    <button
                      disabled={busy}
                      className="ca-link"
                      onClick={() =>
                        void run(async () => {
                          await client.mutation(api.storefront.preferAddress, { addressId: a._id })
                          await store.refresh()
                        })
                      }
                    >
                      {t("Set as default", "设为默认")}
                    </button>
                  )}
                </div>
                <AddressText address={a.address} />
                <div className="ca-actions">
                  <button
                    className="ca-link"
                    disabled={busy}
                    onClick={() => {
                      setValue(a.address)
                      setEdit(a._id)
                    }}
                  >
                    {t("Edit", "编辑")}
                  </button>
                  <button
                    className="ca-link"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(t("Delete this address?", "删除该地址？")))
                        void run(async () => {
                          await client.mutation(api.storefront.deleteAddress, {
                            addressId: a._id,
                          })
                          await store.refresh()
                        })
                    }}
                  >
                    {t("Delete", "删除")}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              setValue(empty)
              setEdit("new")
            }}
          >
            {t("Add address", "新增地址")}
          </button>
        </>
      )}
      {notice}
    </>
  )
}

const orderTypes = [
  ["", ShoppingBag],
  ["payment", Clock3],
  ["dispatch", Package],
  ["receipt", Truck],
  ["review", Star],
  ["completed", CircleCheck],
  ["cancelled", CircleX],
] as const

function orderLabel(store: Store, key: string) {
  return key ? status(store, key) : store.t("All orders", "全部订单")
}

function orderPath(key: string) {
  return key ? "/orders?status=" + key : "/orders"
}

function BuyAgain({ store, orderId }: { store: Store; orderId: Id<"orders"> }) {
  const { t } = store
  const { busy, run, notice } = useAction(store)
  if (!store.account) return null
  return (
    <>
      <button
        className="ca-link"
        disabled={busy}
        onClick={() =>
          void run(
            async () => {
              const user = auth?.getSession()?.user.id
              if (!user) throw Error("Sign in first")
              const cartId = await store.client.mutation(api.orders.buyAgain, {
                orderId,
                cartId: store.cart?.cartId,
              })
              if (!store.cart) selectCart(user, cartId, [cartId])
              await store.refresh()
              store.go("/cart")
            },
            "",
            t(
              "Check current stock, prices and delivery options before trying again.",
              "请核对当前库存、价格与配送选项后重试。",
            ),
          )
        }
      >
        {t("Buy again", "再买一单")}
      </button>
      {notice}
    </>
  )
}

function OrderCard({
  store,
  order,
  mode,
}: {
  store: Store
  order: Customer["orders"][number]
  mode: string
}) {
  const { t, go, money, catalog } = store
  const service = mode === "returns" || mode === "help"
  const path = (service ? "/" + mode + "?order=" : "/orders/") + encodeURIComponent(order._id)
  const labels = order.queues.map((key) =>
    key === "dispatch" && order.pickup
      ? t("Preparing for pickup", "自提备货中")
      : key === "payment" && order.pending
        ? t("Awaiting confirmation", "待确认收款")
        : status(store, key),
  )
  return (
    <article className="ca-order-card">
      <button className="ca-order" onClick={() => go(path)}>
        <span>
          <strong>{order.number}</strong>
          <small>{date(store, order.placedAt)}</small>
        </span>
        <span className="ca-amount">
          {money(order.totalMinor, order.currency)}
          <small>{labels.join(" · ")}</small>
        </span>
        <ChevronRight size={17} />
      </button>
      {order.lines.map((line) => {
        const variant = catalog.variants.find((v) => v._id === line.variantId)
        const product = catalog.products.find((p) => p._id === variant?.productId)
        const image = variantImage(product, variant)
        const localized = product?.title === line.title ? localize(product, store.zh) : undefined
        return (
          <button key={line._id} className="ca-order-item" onClick={() => go(path)}>
            <span className="ca-picture">{image ? <img src={image} alt="" /> : <Package size={23} />}</span>
            <span>
              {localized?.title ?? line.title}
              <small>
                {line.selectedOptions.map((o) => localized?.option(o.value, o.name) ?? o.value).join(" · ") ||
                  line.sku}
              </small>
            </span>
            <span>× {line.quantity}</span>
          </button>
        )
      })}
      <div className="ca-actions">
        <button className="ca-link" onClick={() => go(path)}>
          {service
            ? mode === "returns"
              ? t("Returns & refunds", "退货与退款")
              : t("Contact the store", "联系商家")
            : t("Order details", "订单详情")}
        </button>
        {!service && (
          <>
            {order.payable && (
              <button className="ca-link" onClick={() => go(path)}>
                {t("Pay now", "去付款")}
              </button>
            )}
            {order.queues.includes("receipt") && (
              <button className="ca-link" onClick={() => go(path)}>
                {t("View shipments", "查看包裹并确认收货")}
              </button>
            )}
            {order.queues.includes("review") && (
              <button className="ca-link" onClick={() => go(path)}>
                {t("Review items", "去评价")}
              </button>
            )}
            <BuyAgain store={store} orderId={order._id} />
          </>
        )}
      </div>
    </article>
  )
}

function Orders({ store, account, mode }: MemberProps & { mode: string }) {
  const { t, go } = store
  const params = useSearchParams()
  const filter = mode === "orders" ? orderTypes.find(([key]) => key === params.get("status"))?.[0] : ""
  const recent = mode === "account"
  const orders = recent
    ? account.orders.slice(0, 3)
    : account.orders.filter((o) => !filter || o.queues.includes(filter))
  const service = mode === "returns" || mode === "help"
  const selected = service && account.orders.find((o) => o._id === params.get("order"))
  if (selected)
    return <OrderDetail key={selected._id} store={store} owner={{ orderId: selected._id }} mode={mode} />
  return (
    <section className="ca-card">
      {recent && (
        <div className="ca-between">
          <h2>{t("Recent orders", "最近订单")}</h2>
          <button className="ca-icon" onClick={() => go("/orders")}>
            {t("View all", "查看全部")}
            <ChevronRight size={15} />
          </button>
        </div>
      )}
      {mode === "orders" && (
        <div className="ca-filters">
          {orderTypes.map(([key]) => (
            <button key={key} aria-pressed={(filter || "") === key} onClick={() => go(orderPath(key))}>
              {orderLabel(store, key)}
            </button>
          ))}
        </div>
      )}
      {service && (
        <h2>
          {mode === "returns"
            ? t("Choose an order to request a return or check its status", "选择订单，申请退货或查看售后进度")
            : t("Choose an order to contact the store", "选择订单，联系商家或查看回复")}
        </h2>
      )}
      {!orders.length ? (
        <div className="ca-empty">
          <PackageOpen size={30} />
          <p>
            {account.orders.length
              ? t("No orders with this status", "暂无该状态的订单")
              : t("No orders yet", "暂无订单")}
          </p>
          <button className="ca-link" onClick={() => go(account.orders.length ? "/orders" : "/")}>
            {account.orders.length ? t("All orders", "全部订单") : t("Visit the shop", "去逛逛")}
          </button>
        </div>
      ) : (
        orders.map((order) => <OrderCard key={order._id} order={order} store={store} mode={mode} />)
      )}
    </section>
  )
}

function ServiceNotes({ store, notes }: { store: Store; notes: Customer["serviceNotes"] }) {
  if (!notes.length) return null
  return (
    <section className="ca-card">
      <h2>{store.t("Service notes", "客服说明")}</h2>
      {notes.map((note) => (
        <div className="ca-row" key={note._id}>
          <span className="ca-body">
            {note.publicNote}
            <small>{date(store, note._creationTime, true)}</small>
          </span>
        </div>
      ))}
    </section>
  )
}

function Wallet({ store, account }: MemberProps) {
  const { t, money, client } = store
  const { wallet, topUps, walletEntries } = account
  const { run, busy, notice } = useAction(store)
  const key = useRef("")
  if (!wallet)
    return (
      <>
        <p>{t("Wallet unavailable", "钱包不可用")}</p>
        <ServiceNotes store={store} notes={account.serviceNotes} />
      </>
    )
  return (
    <>
      <div className="ca-card">
        <div className="ca-between">
          <h2>{t("Available balance", "可用余额")}</h2>
          <button className="ca-icon" disabled={busy} onClick={() => void run(store.refresh)}>
            <RefreshCw size={15} />
            {t("Refresh", "刷新")}
          </button>
        </div>
        <strong className="ca-total">{money(wallet.balanceMinor - wallet.heldMinor)}</strong>
        <p>
          {t("On hold", "冻结金额")} · {money(wallet.heldMinor)}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            const [whole, cents = ""] = String(new FormData(form).get("amount")).split(".")
            const amountMinor = BigInt(whole + cents.padEnd(2, "0"))
            if (amountMinor > 9223372036854775807n) {
              const amount = form.elements.namedItem("amount") as HTMLInputElement
              amount.setCustomValidity(t("Amount exceeds the supported range.", "金额超出支持范围。"))
              amount.reportValidity()
              return
            }
            void run(
              async () => {
                key.current ||= randomKey()
                await client.mutation(api.payments.topUp, {
                  amountMinor,
                  requestKey: key.current,
                })
                key.current = ""
                form.reset()
                await store.refresh()
              },
              t(
                "Request sent. Your balance updates when the store confirms receipt.",
                "申请已提交，商家确认收款后余额将更新。",
              ),
            )
          }}
        >
          <label className="ca-field">
            {t("Top-up amount", "充值金额")} ({wallet.currency})
            <input
              name="amount"
              inputMode="decimal"
              placeholder="0.00"
              required
              disabled={busy}
              maxLength={20}
              pattern="(?!0+([.]0{1,2})?$)[0-9]{1,17}([.][0-9]{1,2})?"
              onChange={(event) => {
                event.target.setCustomValidity("")
                key.current = ""
              }}
            />
          </label>
          <small>
            {t(
              "The store must confirm your payment before funds are credited.",
              "商家确认收款后，充值金额才会到账。",
            )}
          </small>
          <button className="btn" disabled={busy}>
            {t("Request top-up", "申请充值")}
          </button>
        </form>
        {notice}
      </div>
      <ServiceNotes store={store} notes={account.serviceNotes} />
      <section className="ca-card">
        <h2>{t("Wallet activity", "交易记录")}</h2>
        {!topUps.length && !walletEntries.length && <p>{t("No transactions yet", "暂无交易记录")}</p>}
        {topUps
          .filter((row) => row.status !== "succeeded")
          .map((row) => (
            <div className="ca-row" key={row._id}>
              <span>
                {t("Top-up", "充值")} · {status(store, row.status)}
                <small>{date(store, row._creationTime, true)}</small>
              </span>
              {money(row.amountMinor)}
            </div>
          ))}
        {walletEntries.map((row) => (
          <div className="ca-row" key={row._id}>
            <span>
              {status(store, row.kind)}
              <small>{date(store, row._creationTime, true)}</small>
            </span>
            <span className="ca-amount">
              {row.deltaMinor > 0n ? "+" : ""}
              {money(row.deltaMinor)}
              <small>
                {t("Balance", "余额")} {money(row.afterMinor)}
              </small>
            </span>
          </div>
        ))}
      </section>
    </>
  )
}

type OrderProps = {
  store: Store
  owner: Owner
  order: Order
  reload: () => Promise<void>
}

function OrderSummary({ store, order }: Pick<OrderProps, "store" | "order">) {
  const { t, money, catalog } = store
  return (
    <section className="ca-card">
      <h2>{t("Order summary", "订单摘要")}</h2>
      {order.lines.map((line) => {
        const variant = catalog.variants.find((v) => v._id === line.variantId)
        const product = catalog.products.find((p) => p._id === variant?.productId)
        const image = variantImage(product, variant)
        return (
          <div key={line._id} className="ca-row ca-product">
            <div className="ca-picture">{image ? <img src={image} alt="" /> : <Package size={24} />}</div>
            <span>
              {line.title}
              <small>
                {[
                  ...line.selectedOptions.map((o) => o.value),
                  t("Qty ", "数量 ") + line.quantity,
                  line.selection?.pickup ? t("Pickup", "自提") : line.selection?.service,
                  catalog.locations.find((location) => location._id === line.selection?.locationId)?.name,
                  line.days,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              {!!line.bundle?.length && (
                <small>
                  {t("Included in this set", "套装内容")} ·{" "}
                  {line.bundle.map((item) => item.sku + " × " + item.quantity * line.quantity).join(" · ")}
                </small>
              )}
              {product && variant && (
                <button
                  className="ca-link"
                  onClick={() =>
                    store.go(
                      "/products/" +
                        encodeURIComponent(product.handle) +
                        "?variant=" +
                        encodeURIComponent(variant._id),
                    )
                  }
                >
                  {t("Shop again", "重新选购")}
                </button>
              )}
            </span>
            {line.netMinor !== undefined && <span>{money(line.netMinor, order.currency)}</span>}
          </div>
        )
      })}
      <dl className="ca-cost">
        <dt>{t("Subtotal", "商品小计")}</dt>
        <dd>{money(order.itemsMinor, order.currency)}</dd>
        {order.discountMinor > (order.pointsMinor ?? 0n) && (
          <>
            <dt>{t("Discount", "优惠金额")}</dt>
            <dd>−{money(order.discountMinor - (order.pointsMinor ?? 0n), order.currency)}</dd>
          </>
        )}
        {!!order.pointsMinor && (
          <>
            <dt>
              {t("Redeemed points", "抵扣积分")} · {String(order.pointsSpent)}
            </dt>
            <dd>−{money(order.pointsMinor, order.currency)}</dd>
          </>
        )}
        {order.taxMinor > 0n && (
          <>
            <dt>{t("Tax", "税费")}</dt>
            <dd>{money(order.taxMinor, order.currency)}</dd>
          </>
        )}
        <dt>
          {order.deliveryMode === "express"
            ? t("Express delivery", "加急配送")
            : order.deliveryMode === "standard"
              ? t("Standard delivery", "标准配送")
              : t("Shipping", "运费")}
        </dt>
        <dd>{money(order.shippingMinor, order.currency)}</dd>
        <dt>
          <strong>{t("Total", "订单合计")}</strong>
        </dt>
        <dd>
          <strong>{money(order.totalMinor, order.currency)}</strong>
        </dd>
        {!!order.pointsReturned && (
          <>
            <dt>{t("Points returned", "已返还积分")}</dt>
            <dd>+{String(order.pointsReturned)}</dd>
          </>
        )}
        {order.pointsEarned !== undefined && (
          <>
            <dt>{t("Receipt reward", "收货奖励积分")}</dt>
            <dd>+{String(order.pointsEarned)}</dd>
          </>
        )}
        {order.refundedMinor > 0n && (
          <>
            <dt>{t("Refunded", "已退款")}</dt>
            <dd>{money(order.refundedMinor, order.currency)}</dd>
          </>
        )}
      </dl>
    </section>
  )
}

function Payment({ store, owner, order, reload }: OrderProps) {
  const { t, client, money } = store
  const { run, busy, notice } = useAction(store)
  const [useWallet, setWallet] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const paymentKey = useRef("")
  const wallet = owner.guestToken ? null : store.account?.wallet
  const available = wallet?.currency === order.currency ? wallet.balanceMinor - wallet.heldMinor : 0n
  const deduction = available > order.totalMinor ? order.totalMinor : available
  const walletMinor = useWallet ? deduction : 0n
  const pending = order.payments.includes("pending")
  const paid = order.payments.includes("succeeded")
  const open = order.status === "open"
  const payable = open && !paid && !pending && order.expiresAt > Date.now()
  const cancel = open && !paid && !pending && !order.shipments.length
  const label =
    order.status === "cancelled"
      ? t("Order cancelled", "订单已取消")
      : order.status === "closed"
        ? t("Order fulfilled", "订单已履约")
        : order.shipments.length
          ? order.shipments.some((batch) => batch.mode === "pickup" || batch.mode === "none")
            ? t("Partially fulfilled", "部分已履约")
            : t("Partially shipped", "部分已发货")
          : paid
            ? order.lines.some((line) => line.requiresShipping !== false)
              ? t("Preparing for shipment", "备货中")
              : order.lines.some((line) => line.selection?.pickup)
                ? t("Preparing for pickup", "自提备货中")
                : t("Preparing your order", "订单处理中")
            : pending
              ? t("Order placed", "订单已提交")
              : !payable
                ? t("Payment expired", "付款已超时")
                : order.payments.length
                  ? t("Payment failed", "付款失败")
                  : t("Awaiting payment", "待付款")
  return (
    <section className="ca-card">
      <div className="ca-state">
        {pending || paid || order.status === "closed" ? <CircleCheck size={25} /> : <Clock3 size={25} />}
        <h2>{label}</h2>
      </div>
      {pending && (
        <p>
          {t(
            "Payment is awaiting store confirmation. You don’t need to submit it again.",
            "付款等待商家确认，无需重复提交。",
          )}
        </p>
      )}
      {paid && (
        <p>
          {t("Payment confirmed", "已收款")} · {money(order.totalMinor, order.currency)}
        </p>
      )}
      {payable && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              paymentKey.current ||= randomKey()
              await client.mutation(api.payments.pay, {
                ...owner,
                walletMinor,
                requestKey: paymentKey.current,
              })
              paymentKey.current = ""
              await reload()
            })
          }}
        >
          {deduction > 0n && (
            <label className="ca-check">
              <input
                type="checkbox"
                checked={useWallet}
                disabled={busy}
                onChange={(e) => {
                  setWallet(e.target.checked)
                  paymentKey.current = ""
                }}
              />
              {t("Apply wallet balance", "使用钱包抵扣")} · {money(deduction)}
            </label>
          )}
          {walletMinor < order.totalMinor && (
            <p>
              {t("Amount for the store to confirm", "需商家确认的金额")} ·{" "}
              {money(order.totalMinor - walletMinor, order.currency)}
            </p>
          )}
          <button className="btn" disabled={busy}>
            {walletMinor === order.totalMinor
              ? t("Pay with wallet", "使用钱包付款")
              : t("Submit payment request", "提交付款申请")}
          </button>
        </form>
      )}
      {cancel &&
        (confirmCancel ? (
          <div>
            <p>{t("Cancel this order? This cannot be undone.", "确认取消这笔订单？取消后无法恢复。")}</p>
            <div className="ca-actions">
              <button disabled={busy} className="btn secondary" onClick={() => setConfirmCancel(false)}>
                {t("Keep order", "保留订单")}
              </button>
              <button
                className="ca-link"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await client.mutation(api.payments.cancel, {
                      ...owner,
                      requestKey: randomKey(),
                    })
                    await reload()
                  })
                }
              >
                {t("Confirm cancellation", "确认取消")}
              </button>
            </div>
          </div>
        ) : (
          <button className="ca-link" disabled={busy} onClick={() => setConfirmCancel(true)}>
            {t("Cancel order", "取消订单")}
          </button>
        ))}
      {notice}
    </section>
  )
}

function Shipment({
  store,
  order,
  owner,
  reload,
  batch,
}: OrderProps & {
  batch: Order["shipments"][number]
}) {
  const { t } = store
  const { run, busy, notice } = useAction(store)
  return (
    <section className="ca-card">
      <div className="ca-state">
        {batch.mode === "pickup" || batch.mode === "none" ? (
          <>
            <CircleCheck size={23} />
            <h2>{batch.mode === "pickup" ? t("Picked up", "已自提") : t("Fulfilled", "已履约")}</h2>
            <small>{date(store, batch.shippedAt, true)}</small>
          </>
        ) : (
          <>
            <Truck size={23} />
            <h2>{batch.carrier}</h2>
          </>
        )}
      </div>
      {(!batch.mode || batch.mode === "shipping") && (
        <>
          <p>
            {t("Tracking number", "物流单号")} · {batch.trackingNumber}
          </p>
          <ol className="ca-tracking">
            {[...batch.events].reverse().map((event, i) => (
              <li key={i}>
                <strong>{status(store, event.status)}</strong>
                <small>
                  {date(store, event.occurredAt, true)} {event.place}
                </small>
                {event.description}
              </li>
            ))}
            <li>
              {t("Shipped", "已发货")}
              <small>{date(store, batch.shippedAt, true)}</small>
            </li>
          </ol>
        </>
      )}
      {batch.lines.map((line) => {
        const item = order.lines.find((l) => l._id === line.orderLineId)
        return (
          <div className="ca-shipping" key={line.fulfillmentLineId}>
            {item?.title} × {line.quantity}
            <small>{item?.sku}</small>
          </div>
        )
      })}
      {batch.confirmedAt ? (
        <small>
          {batch.automatic && (!batch.mode || batch.mode === "shipping")
            ? t("Automatically confirmed", "已自动确认收货")
            : t("Receipt confirmed", "已确认收货")}{" "}
          · {date(store, batch.confirmedAt, true)}
        </small>
      ) : (
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            if (window.confirm(t("Have you received this shipment?", "确认已收到此包裹？")))
              void run(async () => {
                await store.client.mutation(api.orders.confirmReceipt, {
                  ...owner,
                  fulfillmentId: batch.fulfillmentId,
                })
                await reload()
              })
          }}
        >
          {t("Confirm receipt", "确认收货")}
        </button>
      )}
      {notice}
    </section>
  )
}

function Evidence({ store }: { store: Store }) {
  return (
    <label className="ca-field">
      {store.t(
        "Photo (optional, JPEG, PNG or WebP up to 390 KB)",
        "凭证照片（选填，JPEG、PNG 或 WebP，最大 390 KB）",
      )}
      <input name="evidence" type="file" accept="image/jpeg,image/png,image/webp" />
    </label>
  )
}
async function photo(fields: FormData) {
  const file = fields.get("evidence")
  return file instanceof File && file.size ? readAttachment(file, "image") : undefined
}

function RefundRequest({ store, order, owner, reload }: OrderProps) {
  const { t } = store
  const { busy, run, notice } = useAction(store)
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState("")
  const key = useRef("")
  const items = order.shipments.flatMap((batch) =>
    batch.lines.flatMap((line) => {
      const item = order.lines.find((l) => l._id === line.orderLineId)
      if (!item?.refundable || line.returnableQuantity <= 0n) return []
      return [
        {
          ...line,
          name: [
            item.title,
            item.sku,
            batch.mode === "pickup" ? t("Pickup", "自提") : batch.mode === "none" ? "" : batch.trackingNumber,
          ]
            .filter(Boolean)
            .join(" · "),
        },
      ]
    }),
  )
  const item = items.find((l) => l.fulfillmentLineId === chosen) ?? items[0]
  if (!item && !order.canRequestCancellation) return notice
  if (!open)
    return (
      <div>
        <button
          className="ca-link"
          onClick={() => {
            key.current = ""
            setOpen(true)
          }}
        >
          {t("Request refund only", "申请仅退款")}
        </button>
        {notice}
      </div>
    )
  return (
    <form
      className="ca-card"
      onChange={() => {
        key.current = ""
      }}
      onSubmit={(e) => {
        e.preventDefault()
        const fields = new FormData(e.currentTarget)
        void run(
          async () => {
            key.current ||= randomKey()
            await store.client.mutation(api.orders.requestRefund, {
              ...owner,
              requestKey: key.current,
              reason: String(fields.get("reason")).trim(),
              line: item
                ? {
                    fulfillmentLineId: item.fulfillmentLineId,
                    quantity: BigInt(String(fields.get("quantity"))),
                  }
                : undefined,
              evidence: await photo(fields),
            })
            setOpen(false)
            await reload()
          },
          t("Refund requested.", "已提交仅退款申请。"),
        )
      }}
    >
      <div className="ca-between">
        <h2>{t("Refund without return", "仅退款")}</h2>
        <button className="ca-link" type="button" disabled={busy} onClick={() => setOpen(false)}>
          {t("Cancel", "取消")}
        </button>
      </div>
      {item ? (
        <>
          <label className="ca-field">
            {t("Shipped item", "已发货商品")}
            <SelectField value={item.fulfillmentLineId} onValueChange={(next) => setChosen(next)}>
              {items.map((i) => (
                <SelectItem key={i.fulfillmentLineId} value={i.fulfillmentLineId}>
                  {i.name}
                </SelectItem>
              ))}
            </SelectField>
          </label>
          <label className="ca-field">
            {t("Quantity", "退款数量")}
            <input
              key={item.fulfillmentLineId}
              name="quantity"
              type="number"
              required
              defaultValue="1"
              min="1"
              max={String(item.returnableQuantity)}
            />
          </label>
        </>
      ) : (
        <p>
          {t(
            "If approved, the entire order will be cancelled and refunded. Shipping is paused during review.",
            "商家审核期间暂停发货，审核通过后整单取消并全额退款。",
          )}
        </p>
      )}
      <label className="ca-field">
        {t("Reason for refund", "退款原因")}
        <input name="reason" required pattern={".*\\S.*"} />
      </label>
      <Evidence store={store} />
      <button className="btn" disabled={busy}>
        {t("Submit refund request", "提交仅退款申请")}
      </button>
      {notice}
    </form>
  )
}

function ReturnRequest({ store, order, owner, reload }: OrderProps) {
  const { t } = store
  const { run, busy, notice } = useAction(store)
  const [selected, setSelected] = useState<Id<"fulfillmentLines">[] | null>(null)
  const key = useRef("")
  const available = order.shipments.flatMap((batch) =>
    batch.lines.filter((line) => line.returnableQuantity > 0n).map((line) => ({ ...line, batch })),
  )
  if (!available.length) return notice
  if (!selected)
    return (
      <div>
        <button
          className="ca-link"
          onClick={() => {
            key.current = ""
            setSelected(available.length === 1 ? [available[0].fulfillmentLineId] : [])
          }}
        >
          {t("Request return", "申请退货")}
        </button>
        {notice}
      </div>
    )
  const checked = available.filter((line) => selected.includes(line.fulfillmentLineId))
  return (
    <form
      className="ca-card"
      onChange={() => {
        key.current = ""
      }}
      onSubmit={(e) => {
        e.preventDefault()
        if (!checked.length) return
        const fields = new FormData(e.currentTarget)
        const quantities = fields.getAll("quantity")
        const reasons = fields.getAll("reason")
        void run(
          async () => {
            key.current ||= randomKey()
            await store.client.mutation(api.storefront.requestReturn, {
              ...owner,
              requestKey: key.current,
              evidence: await photo(fields),
              lines: checked.map(({ fulfillmentLineId }, i) => ({
                fulfillmentLineId,
                quantity: BigInt(String(quantities[i])),
                reason: String(reasons[i]).trim(),
              })),
            })
            setSelected(null)
            await reload()
          },
          t("Return requested.", "已提交退货申请。"),
        )
      }}
    >
      <div className="ca-between">
        <h2>{t("Request return", "申请退货")}</h2>
        <button className="ca-link" type="button" disabled={busy} onClick={() => setSelected(null)}>
          {t("Cancel", "取消")}
        </button>
      </div>
      {available.map(({ fulfillmentLineId: id, orderLineId, batch, returnableQuantity }) => {
        const line = order.lines.find((l) => l._id === orderLineId)
        const active = selected.includes(id)
        return (
          <div key={id} className="ca-shipping ca-stack">
            <label className="ca-check">
              <input
                type="checkbox"
                checked={active}
                disabled={busy}
                onChange={(e) =>
                  setSelected(e.target.checked ? [...selected, id] : selected.filter((item) => item !== id))
                }
              />
              <span>
                {line?.title} · {line?.sku}{" "}
                <small>
                  {batch.mode === "pickup"
                    ? t("Pickup", "自提")
                    : batch.mode === "none"
                      ? t("No shipping required", "无需配送")
                      : batch.trackingNumber}{" "}
                  · {t("Returnable quantity", "可退数量")} {returnableQuantity}
                </small>
              </span>
            </label>
            {active && (
              <>
                <label className="ca-field">
                  {t("Return quantity", "退货数量")}
                  <input
                    type="number"
                    required
                    defaultValue="1"
                    inputMode="numeric"
                    name="quantity"
                    min="1"
                    max={String(returnableQuantity)}
                    step="1"
                    disabled={busy}
                  />
                </label>
                <label className="ca-field">
                  {t("Reason for return", "退货原因")}
                  <input name="reason" required pattern={".*\\S.*"} disabled={busy} />
                </label>
              </>
            )}
          </div>
        )
      })}
      <Evidence store={store} />
      <button className="btn" disabled={busy || !checked.length}>
        {t("Submit return", "提交退货申请")}
      </button>
      {notice}
    </form>
  )
}

function AfterSales({ store, order, owner, reload }: OrderProps) {
  const { run, busy, notice } = useAction(store)
  if (!order.returns.length && !order.refunds.length && !order.claims.length) return null
  const withdraw = (args: { returnId?: Id<"returns">; claimId?: Id<"refundClaims"> }) => (
    <button
      className="ca-link"
      disabled={busy}
      onClick={() =>
        void run(async () => {
          await store.client.mutation(api.orders.withdraw, { ...owner, ...args })
          await reload()
        })
      }
    >
      {store.t("Withdraw request", "撤销申请")}
    </button>
  )
  const { t, money } = store
  const shipped = order.shipments.flatMap((batch) => batch.lines)
  return (
    <section className="ca-card">
      <h2>{t("Returns & refunds", "退货与退款")}</h2>
      {notice}
      {order.claims.map((c) => {
        const id = shipped.find((l) => l.fulfillmentLineId === c.line?.fulfillmentLineId)?.orderLineId
        return (
          <div className="ca-shipping" key={c._id}>
            <div className="ca-between">
              <strong>
                {t("Refund without return", "仅退款")} · {status(store, c.status)}
              </strong>
              <small>{date(store, c._creationTime)}</small>
            </div>
            <p>
              {c.line
                ? order.lines.find((l) => l._id === id)?.title + " × " + c.line.quantity
                : t("Entire order", "整单退款")}
            </p>
            <small>{c.reason}</small>
            {c.evidence && <img className="ca-proof" src={c.evidence.data} alt={c.evidence.name} />}
            {c.status === "requested" && withdraw({ claimId: c._id })}
          </div>
        )
      })}
      {order.returns.map((r) => (
        <div key={r._id} className="ca-shipping">
          <div className="ca-between">
            <strong>{status(store, r.status)}</strong>
            <small>{date(store, r._creationTime)}</small>
          </div>
          {r.evidence && <img className="ca-proof" src={r.evidence.data} alt={r.evidence.name} />}
          {r.status === "requested" && withdraw({ returnId: r._id })}
          {r.lines.map((line) => {
            const id = shipped.find((s) => s.fulfillmentLineId === line.fulfillmentLineId)?.orderLineId
            return (
              <p key={line.fulfillmentLineId}>
                {order.lines.find((l) => l._id === id)?.title} × {line.quantity}
                <small>{line.reason}</small>
              </p>
            )
          })}
        </div>
      ))}
      {order.refunds.map((r) => (
        <div key={r._id} className="ca-row">
          <span>
            {status(store, r.status)}
            <small>{date(store, r._creationTime)}</small>
          </span>
          {money(r.totalMinor, order.currency)}
        </div>
      ))}
    </section>
  )
}

function OrderDetail({ store, owner, mode }: { store: Store; owner: Owner; mode?: string }) {
  const { t, client, account, go } = store
  const [order, setOrder] = useState<Order>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const fetchId = useRef(0)
  async function load(refreshAccount = false) {
    const id = ++fetchId.current
    setLoading(true)
    setFailed(false)
    try {
      const [data] = await Promise.all([
        client.query(api.storefront.order, owner),
        refreshAccount && account && store.refresh(),
      ])
      if (id === fetchId.current) setOrder(data)
    } catch {
      if (id === fetchId.current) {
        setOrder(undefined)
        setFailed(true)
      }
    } finally {
      if (id === fetchId.current) setLoading(false)
    }
  }
  useEffect(() => {
    void load()
    return () => {
      fetchId.current++
    }
  }, [owner.orderId, owner.guestToken, client])
  async function reload() {
    await load()
    if (account) await store.refresh()
  }
  const props = order && { order, store, owner, reload }
  const toOrders = account && !owner.guestToken
  return (
    <>
      <div className="ca-between">
        <button className="ca-icon" onClick={() => go(mode ? "/" + mode : toOrders ? "/orders" : "/")}>
          <ArrowLeft size={16} />
          {mode
            ? t("Choose another order", "切换订单")
            : toOrders
              ? t("All orders", "全部订单")
              : t("Continue shopping", "继续购物")}
        </button>
        <button className="ca-icon" disabled={loading} onClick={() => void load(true)}>
          <RefreshCw size={14} />
          {t("Refresh status", "刷新状态")}
        </button>
      </div>
      {failed && (
        <p role="alert">
          {t(
            "Order unavailable. Check the account or browser used to place this order.",
            "无法查看订单，请使用下单时的账号或浏览器。",
          )}
        </p>
      )}
      {!order && loading && <p role="status">{t("Loading your order…", "正在读取订单…")}</p>}
      {props && (
        <>
          <header className="ca-heading">
            <h1>
              {t("Order", "订单")} {props.order.number}
            </h1>
            <p>{date(store, props.order.placedAt, true)}</p>
          </header>
          {mode ? (
            <>
              <button className="ca-icon" onClick={() => go("/orders/" + encodeURIComponent(owner.orderId))}>
                {t("Order details", "订单详情")}
                <ChevronRight size={15} />
              </button>
              {mode === "help" ? (
                <OrderSupport store={store} owner={owner} />
              ) : (
                <>
                  <AfterSales {...props} />
                  <ReturnRequest {...props} />
                  <RefundRequest {...props} />
                  {!order?.canRequestCancellation &&
                    !order?.shipments.some((batch) =>
                      batch.lines.some((line) => line.returnableQuantity > 0n),
                    ) && (
                      <p className="ca-card">
                        {t("No items are currently eligible for return.", "当前订单暂无可退商品。")}
                      </p>
                    )}
                </>
              )}
            </>
          ) : (
            <div className="ca-details">
              <div className="ca-stack">
                <Payment {...props} />
                <ServiceNotes store={store} notes={props.order.serviceNotes} />
                {props.order.shipments.map((batch, i) => (
                  <Shipment {...props} key={batch.lines[0]?.fulfillmentLineId ?? i} batch={batch} />
                ))}
                <ReturnRequest {...props} />
                <RefundRequest {...props} />
                <AfterSales {...props} />
                <OrderSupport store={store} owner={owner} />
              </div>
              <div className="ca-stack">
                <OrderSummary {...props} />
                {toOrders && (
                  <>
                    <BuyAgain store={store} orderId={owner.orderId} />
                    <Care
                      key={props.order.shipments.filter((s) => s.confirmedAt).length}
                      section="reviews"
                      store={store}
                      orderId={owner.orderId}
                    />
                    <Care
                      key={"invoice-" + props.order.payments.join("-") + "-" + props.order.refundedMinor}
                      section="invoices"
                      store={store}
                      orderId={owner.orderId}
                    />
                  </>
                )}
                <section className="ca-card">
                  <h2>
                    {props.order.lines.some((line) => line.requiresShipping !== false)
                      ? t("Shipping address", "收货地址")
                      : t("Recipient", "联系人")}
                  </h2>
                  <AddressText address={props.order.shippingAddress} />
                  <small>{props.order.email}</small>
                </section>
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}

const favoritesPath = "/collections/all?favorites=1"

function Dashboard({ store, account }: MemberProps) {
  const { t, go, catalog, money } = store
  const { wallet, orders } = account
  const name = account.displayName || account.email
  const hibi =
    /^hibi[.]?$/i.test(catalog.shop.name.trim()) && catalog.variants.some((v) => v.sku.startsWith("HIBI-"))
  return (
    <>
      <section className={hibi ? "ca-member ca-hibi" : "ca-member"}>
        <div className="ca-person">
          <Avatar account={account} />
          <div>
            <h2>{name}</h2>
            <span>{account.benefits?.tier ?? catalog.shop.name}</span>
          </div>
          <button className="ca-icon" onClick={() => go("/profile")}>
            {t("Edit profile", "编辑资料")}
            <ChevronRight size={15} />
          </button>
        </div>
        <div className="ca-stats">
          {wallet && (
            <button onClick={() => go("/wallet")}>
              <strong>{money(wallet.balanceMinor - wallet.heldMinor, wallet.currency)}</strong>
              {t("Available balance", "可用余额")}
            </button>
          )}
          {account.benefits ? (
            <>
              <button onClick={() => go("/points")}>
                <strong>{String(account.benefits.points)}</strong>
                {t("Points", "我的积分")}
              </button>
              <button onClick={() => go("/coupons")}>
                <strong>{account.benefits.availableCoupons}</strong>
                {t("Coupons", "可用优惠券")}
              </button>
            </>
          ) : (
            <>
              {" "}
              <button onClick={() => go(favoritesPath)}>
                <strong>{catalog.favorites.length}</strong>
                {t("Favorites", "我的收藏")}
              </button>
              <button onClick={() => go("/addresses")}>
                <strong>{account.addresses.length}</strong>
                {t("Addresses", "收货地址")}
              </button>
            </>
          )}{" "}
        </div>
      </section>
      <section className="ca-card">
        <div className="ca-between">
          <h2>{t("My orders", "我的订单")}</h2>
          <button className="ca-icon" onClick={() => go("/orders")}>
            {t("All orders", "全部订单")}
            <ChevronRight size={15} />
          </button>
        </div>
        <div className="ca-shortcuts">
          {orderTypes.slice(1).map(([key, Icon]) => {
            const count = key ? orders.filter((o) => o.queues.includes(key)).length : orders.length
            return (
              <button key={key} onClick={() => go(orderPath(key))}>
                <span>
                  <Icon size={29} />
                  <b>{count}</b>
                </span>
                {orderLabel(store, key)}
              </button>
            )
          })}
        </div>
      </section>
    </>
  )
}

export function Account({ store, section, orderId, guestToken }: Props) {
  const { account, t, go } = store
  const { run, busy, notice } = useAction(store)
  const unread = useUnread(store, !!account && !guestToken)
  if (orderId && (!account || guestToken))
    return (
      <div className="ca ca-guest">
        <OrderDetail key={orderId} store={store} owner={{ orderId, guestToken }} />
      </div>
    )
  if (!account) return null
  const home = section === "account"
  const props = { store, account }
  const groups = [
    { title: "", items: [["account", t("My account", "会员首页"), House]] },
    {
      title: t("Orders & support", "订单与售后"),
      items: [
        ["orders", t("My orders", "我的订单"), ShoppingBag],
        ["returns", t("Returns & refunds", "退货与退款"), RotateCcw],
        ["reviews", t("My reviews", "我的评价"), Star],
        ["invoices", t("Invoices", "发票管理"), FileText],
        ["help", t("Customer support", "客服与咨询"), MessageCircle],
      ],
    },
    {
      title: t("Shopping", "我的选物"),
      items: [
        ["wallet", t("My wallet", "我的钱包"), WalletCards],
        ...(account.benefits
          ? ([
              ["membership", t("Membership", "会员等级"), Award],
              ["coupons", t("Coupons", "优惠券"), Coupon],
              ["points", t("Points", "我的积分"), Gift],
            ] as const)
          : []),
        ["history", t("Recently viewed", "浏览足迹"), HistoryIcon],
        [favoritesPath.slice(1), t("Favorites", "我的收藏"), Heart],
      ],
    },
    {
      title: t("Account settings", "账户设置"),
      items: [
        ["addresses", t("Addresses", "收货地址"), MapPin],
        ["profile", t("My profile", "个人资料"), UserRound],
      ],
    },
  ] as const
  const current = orderId ? "orders" : section === "support" ? "help" : section
  const entries = groups.flatMap((group) => [...group.items])
  const navigation = ([path, label, Icon]: (typeof entries)[number]) => (
    <button key={path} aria-current={current === path ? "page" : undefined} onClick={() => go("/" + path)}>
      <Icon size={19} />
      {label}
      {path === "help" && unread > 0 && <b> ({unread})</b>}
    </button>
  )
  const logout = (
    <button className="ca-logout" disabled={busy} onClick={() => void run(store.logout)}>
      <LogOut size={18} />
      {t("Sign out", "退出登录")}
    </button>
  )
  return (
    <div className="ca ca-layout">
      <nav className="ca-nav" aria-label={t("Account", "账户")}>
        {groups.map(({ title, items }) => (
          <div key={title}>
            {title && <small>{title}</small>}
            {items.map(navigation)}
          </div>
        ))}
        {logout}
      </nav>
      <div className="ca-panel">
        {notice}
        {!orderId && (
          <div className="ca-between ca-title">
            <h1>{entries.find(([path]) => path === current)?.[1]}</h1>
            <button className="ca-icon" onClick={() => go(home ? "/" : "/account")}>
              {home ? t("Continue shopping", "继续逛逛") : t("My account", "返回会员首页")}
              <ArrowRight size={16} />
            </button>
          </div>
        )}
        {orderId ? (
          <OrderDetail key={orderId} store={store} owner={{ orderId }} />
        ) : home ? (
          <>
            <Dashboard {...props} />
            <section className="ca-card ca-mobile">
              <h2>{t("Quick links", "常用功能")}</h2>
              <div>{entries.slice(2).map(navigation)}</div>
            </section>
            <Orders {...props} mode={section} />
          </>
        ) : section === "reviews" || section === "invoices" || section === "support" ? (
          <Care store={store} section={section} />
        ) : section === "points" || section === "coupons" || section === "membership" ? (
          <Benefits store={store} page={section} />
        ) : section === "history" ? (
          <History store={store} />
        ) : section === "wallet" ? (
          <Wallet {...props} />
        ) : section === "addresses" ? (
          <AddressBook {...props} />
        ) : section === "profile" ? (
          <Profile {...props} />
        ) : (
          <>
            {section === "help" && (
              <>
                <ServiceNotes store={store} notes={account.serviceNotes} />
                <Care store={store} section="support" />
              </>
            )}
            <Orders {...props} mode={section} />
          </>
        )}
        {home && logout}
      </div>
    </div>
  )
}
