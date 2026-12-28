import { SelectField, SelectItem } from "./components/ui/select"
import { useState, useEffect, useRef, type FormEvent } from "react"
import { useSearchParams, usePathname } from "next/navigation"
import { api } from "../../arcubase/_generated/api"
import type { Doc, Id } from "../../arcubase/_generated/dataModel"
import { readAttachment } from "../../attachments"
import type { Store } from "./store"
import "./care.css"

type Owner = { orderId?: Id<"orders">; guestToken?: string }
type Props = { store: Store; orderId?: Id<"orders"> }

function useCare<T>(store: Store, key: string, query: () => Promise<T>, poll = 0) {
  const [data, setData] = useState<T>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const version = useRef(0)
  async function load() {
    const current = ++version.current
    try {
      const value = await query()
      if (current === version.current) {
        setData(value)
        setFailed(false)
      }
    } catch {
      if (current === version.current) setFailed(true)
    }
  }
  useEffect(() => {
    setData(undefined)
    void load()
    const interval = poll
      ? window.setInterval(() => {
          if (!document.hidden) void load()
        }, poll)
      : undefined
    return () => {
      version.current++
      window.clearInterval(interval)
    }
  }, [store.client, key, poll])
  async function run(save: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await save()
      await load()
    } catch {
      setError(
        store.t(
          "Could not complete this action. Check your entries and try again.",
          "操作未完成，请检查填写内容并重试。",
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  const notice = (
    <>
      {failed ? (
        <button className="ca-link" onClick={() => void load()}>
          {store.t("Couldn’t refresh. Retry", "刷新失败，重试")}
        </button>
      ) : !data ? (
        <p>{store.t("Loading…", "加载中…")}</p>
      ) : null}
      {error && (
        <p role="alert" className="ca-note">
          {error}
        </p>
      )}
    </>
  )
  return { data, busy, notice, load, run }
}
const field = (fields: FormData, name: string) => String(fields.get(name) ?? "").trim()
async function photo(fields: FormData) {
  const file = fields.get("photo")
  return file instanceof File && file.size ? readAttachment(file, "image") : undefined
}
function ImageInput({ store }: { store: Store }) {
  return (
    <label className="ca-field">
      {store.t("Photo · JPEG, PNG or WebP, up to 390 KB", "图片 · JPEG、PNG 或 WebP，最大 390 KB")}
      <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" />
    </label>
  )
}
type PublicReview = Pick<Doc<"reviews">, "rating" | "body" | "photo" | "reply" | "_creationTime">
function Review({ review, store }: { review: PublicReview; store: Store }) {
  const { t, zh } = store
  return (
    <div className="care-review">
      <div className="ca-between">
        <span aria-label={review.rating + " / 5"}>
          {"★".repeat(review.rating)}
          {"☆".repeat(5 - review.rating)}
        </span>
        <small>
          {t("Verified purchase", "已购评价")} ·{" "}
          {new Date(review._creationTime).toLocaleDateString(zh ? "zh-CN" : "en-US")}
        </small>
      </div>
      <p>{review.body}</p>
      {review.photo && <img src={review.photo.data} alt={t("Review photo", "评价图片")} />}
      {review.reply && (
        <blockquote>
          <strong>{t("Store reply", "商家回复")}</strong>
          <p>{review.reply}</p>
        </blockquote>
      )}
    </div>
  )
}

export function ProductSupport({ store, productId }: { store: Store; productId: Id<"products"> }) {
  const { t, client } = store
  const { data, notice } = useCare(store, productId, () =>
    client.query(api.care.productReviews, { productId }),
  )
  return (
    <section className="care-product">
      <div className="ca-between">
        <h2>
          {t("Customer reviews", "商品评价")}
          {data?.length ? " · " + data.length : ""}
        </h2>
        <button type="button" onClick={() => store.go("/support?product=" + encodeURIComponent(productId))}>
          {t("Ask about this product", "咨询商品")}
        </button>
      </div>
      {notice}
      {data?.length === 0 && <p>{t("No reviews yet.", "暂无评价。")}</p>}
      {data?.map((review) => <Review key={review._id} review={review} store={store} />)}
    </section>
  )
}

function Reviews({ store, orderId }: Props) {
  const { t, client } = store
  const { data, notice, busy, run } = useCare(store, orderId ?? "all", () =>
    client.query(api.care.myReviews, { orderId }),
  )
  return (
    <section className="ca-card care">
      <h2>{t("Product reviews", "商品评价")}</h2>
      {notice}
      {data?.length === 0 && <p>{t("Reviews open after receipt is confirmed.", "确认收货后可评价商品。")}</p>}
      {data?.map((item) => (
        <div className="ca-shipping" key={item.orderLineId}>
          <strong>{item.title}</strong>
          <small>
            {item.sku} · {item.number}
          </small>
          {item.review ? (
            <Review store={store} review={item.review} />
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                const fields = new FormData(event.currentTarget)
                void run(async () => {
                  await client.mutation(api.care.review, {
                    orderLineId: item.orderLineId,
                    rating: Number(field(fields, "rating")),
                    body: field(fields, "body"),
                    photo: await photo(fields),
                  })
                  await store.refresh()
                })
              }}
            >
              <label className="ca-field">
                {t("Rating", "评分")}
                <SelectField name="rating" required placeholder={t("Choose a rating", "请选择评分")}>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} / 5 · {"★".repeat(n)}
                    </SelectItem>
                  ))}
                </SelectField>
              </label>
              <label className="ca-field">
                {t("Review", "评价内容")}
                <textarea rows={3} name="body" required />
              </label>
              <ImageInput store={store} />
              <small>{t("Your review and photo will be public.", "评价及图片将公开展示。")}</small>
              <button className="btn" disabled={busy}>
                {t("Publish review", "发布评价")}
              </button>
            </form>
          )}
        </div>
      ))}
    </section>
  )
}

function Invoices({ store, orderId }: Props) {
  const { client, t } = store
  const { data, notice, busy, run } = useCare(store, orderId ?? "all", () =>
    client.query(api.care.myInvoices, { orderId }),
  )
  const [edit, setEdit] = useState<Doc<"invoiceProfiles"> | "new">()
  const [company, setCompany] = useState(false)
  const profile = edit === "new" ? undefined : edit
  const states = {
    pending: t("Under review", "待审核"),
    approved: t("Approved · awaiting issue", "已通过，待开票"),
    rejected: t("Declined", "已拒绝"),
    issued: t("Issued", "已开票"),
  }
  return (
    <section className="ca-card care">
      <div className="ca-between">
        <h2>{t("Invoice profiles", "发票抬头")}</h2>
        <button
          className="ca-link"
          onClick={() => {
            setCompany(false)
            setEdit("new")
          }}
        >
          {t("Add profile", "新增抬头")}
        </button>
      </div>
      {notice}
      {data?.profiles.map((row) => (
        <div className="ca-between" key={row._id}>
          <div>
            <strong>{row.profile.title}</strong>
            <small>{row.profile.kind === "personal" ? t("Personal", "个人") : row.profile.taxId}</small>
          </div>
          <div className="ca-actions">
            <button
              className="ca-link"
              onClick={() => {
                setCompany(row.profile.kind === "company")
                setEdit(row)
              }}
            >
              {t("Edit", "编辑")}
            </button>
            <button
              className="ca-link"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await client.mutation(api.care.deleteProfile, { profileId: row._id })
                  setEdit(undefined)
                })
              }
            >
              {t("Delete", "删除")}
            </button>
          </div>
        </div>
      ))}
      {!edit && !data?.profiles.length && (
        <p>{t("Add an invoice profile to request an invoice.", "请先新增发票抬头，再申请开票。")}</p>
      )}
      {edit && (
        <form
          key={profile?._id ?? "new"}
          onSubmit={(event) => {
            event.preventDefault()
            const fields = new FormData(event.currentTarget)
            void run(async () => {
              await client.mutation(api.care.saveProfile, {
                profileId: profile?._id,
                profile: {
                  kind: company ? "company" : "personal",
                  title: field(fields, "title"),
                  taxId: company ? field(fields, "taxId") : undefined,
                },
              })
              setEdit(undefined)
            })
          }}
        >
          <label className="ca-field">
            {t("Type", "抬头类型")}
            <SelectField
              value={company ? "company" : "personal"}
              onValueChange={(next) => setCompany(next === "company")}
            >
              <SelectItem value="personal">{t("Personal", "个人")}</SelectItem>
              <SelectItem value="company">{t("Company", "企业")}</SelectItem>
            </SelectField>
          </label>
          <label className="ca-field">
            {t("Billing name", "发票抬头名称")}
            <input name="title" required defaultValue={profile?.profile.title} />
          </label>
          {company && (
            <label className="ca-field">
              {t("Tax ID", "纳税人识别号")}
              <input name="taxId" required defaultValue={profile?.profile.taxId} />
            </label>
          )}
          <div className="ca-actions">
            <button className="btn" disabled={busy}>
              {t("Save profile", "保存抬头")}
            </button>
            <button className="ca-link" type="button" onClick={() => setEdit(undefined)}>
              {t("Cancel", "取消")}
            </button>
          </div>
        </form>
      )}
      <h2>{t("Invoices", "发票")}</h2>
      {data?.items.length === 0 && (
        <p>{t("No paid orders eligible for invoicing.", "暂无可开票的已支付订单。")}</p>
      )}
      {data?.items.map(({ orderId, number, invoice, amountMinor, currency }) => (
        <div key={orderId} className="ca-shipping">
          <div className="ca-between">
            <strong>{number}</strong>
            <span>{store.money(invoice?.amountMinor ?? amountMinor, currency, true)}</span>
          </div>
          {invoice && (
            <>
              <p>
                {invoice.profile.title} · {states[invoice.status]} {invoice.number}
              </p>
              {invoice.reason && (
                <p>
                  {t("Reason", "原因")} · {invoice.reason}
                </p>
              )}
              {invoice.status === "issued" && (
                <button
                  className="ca-link"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const file = await client.query(api.care.invoiceFile, {
                        invoiceId: invoice._id,
                      })
                      const link = document.createElement("a")
                      link.href = file.data
                      link.download = file.name
                      link.click()
                    })
                  }
                >
                  {t("Download invoice PDF", "下载发票 PDF")}
                </button>
              )}
            </>
          )}
          {(!invoice || invoice.status === "rejected") && amountMinor > 0n && data.profiles.length > 0 && (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                const profileId = field(
                  new FormData(event.currentTarget),
                  "profileId",
                ) as Id<"invoiceProfiles">
                void run(() => client.mutation(api.care.requestInvoice, { orderId, profileId }))
              }}
            >
              <label className="ca-field">
                {t("Invoice profile", "选择抬头")}
                <SelectField name="profileId" required defaultValue={data.profiles[0]?._id}>
                  {data.profiles.map((row) => (
                    <SelectItem key={row._id} value={row._id}>
                      {row.profile.title} {row.profile.taxId}
                    </SelectItem>
                  ))}
                </SelectField>
              </label>
              <button className="btn" disabled={busy}>
                {t("Request invoice", "申请开票")} · {store.money(amountMinor, currency, true)}
              </button>
            </form>
          )}
        </div>
      ))}
    </section>
  )
}

function Thread({
  store,
  ticketId,
  guestToken,
  refresh,
}: {
  store: Store
  ticketId: Id<"supportTickets">
  guestToken?: string
  refresh: () => Promise<void>
}) {
  const { client, t, zh } = store
  const { data, notice, busy, run } = useCare(
    store,
    ticketId,
    () => client.query(api.storefront.ticket, { ticketId, guestToken }),
    3500,
  )
  useEffect(() => {
    if (data?.unread && !document.hidden)
      void client
        .mutation(api.care.markRead, { ticketId, guestToken, version: data.unread })
        .then(refresh)
        .catch(() => {})
  }, [data])
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    void run(async () => {
      await client.mutation(api.care.sendMessage, {
        ticketId,
        guestToken,
        body: field(fields, "body"),
        photo: await photo(fields),
      })
      form.reset()
    })
  }
  return (
    <div className="care-thread">
      {notice}
      {data && (
        <>
          {[{ body: data.body, photo: data.photo, at: data.at, merchant: false }, ...data.replies].map(
            (message, i) => (
              <div key={i} className={message.merchant ? "care-store" : "care-buyer"}>
                <small>
                  {message.merchant ? t("Store reply", "商家回复") : t("You", "你")} ·{" "}
                  {new Date(message.at).toLocaleString(zh ? "zh-CN" : "en-US")}
                </small>
                <p>{message.body}</p>
                {message.photo && <img src={message.photo.data} alt={t("Message photo", "消息图片")} />}
              </div>
            ),
          )}
          {data.status === "open" && (
            <form onSubmit={send}>
              <label className="ca-field">
                {t("Message", "消息")}
                <textarea rows={2} name="body" />
              </label>
              <ImageInput store={store} />
              <button disabled={busy} className="btn">
                {t("Send message", "发送消息")}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  )
}
export function OrderSupport({
  store,
  owner,
  productId,
}: {
  store: Store
  owner: Owner
  productId?: Id<"products">
}) {
  const { client, t, zh } = store
  const { data, notice, busy, run, load } = useCare(
    store,
    owner.orderId ?? "all",
    () => client.query(api.care.conversations, owner),
    5500,
  )
  const [open, setOpen] = useState<Id<"supportTickets"> | "new" | undefined>(productId ? "new" : undefined)
  const product = store.catalog.products.find((p) => p._id === productId)
  const when = (time: number) => new Date(time).toLocaleString(zh ? "zh-CN" : "en-US")
  return (
    <section className="ca-card care">
      <h2>{t("Customer support", "客服咨询")}</h2>
      {product && <strong>{product.title}</strong>}
      {notice}
      {data?.tickets
        .filter((ticket) => !productId || ticket.productId === productId)
        .map((ticket) => (
          <div className="ca-shipping" key={ticket._id}>
            <button
              className="ca-between ca-conversation"
              aria-expanded={open === ticket._id}
              onClick={() => setOpen(open === ticket._id ? undefined : ticket._id)}
            >
              <strong>{ticket.subject}</strong>
              <small>
                {ticket.customerUnread && <b>{t("Unread", "未读")} · </b>}
                {ticket.status === "open" ? t("Open", "处理中") : t("Closed", "已关闭")}
              </small>
            </button>
            <small>
              {ticket.context} {ticket.afterSale && t("After-sales", "售后")}
            </small>
            {open === ticket._id && (
              <Thread store={store} ticketId={ticket._id} guestToken={owner.guestToken} refresh={load} />
            )}
          </div>
        ))}
      <button className="ca-link" disabled={busy} onClick={() => setOpen(open === "new" ? undefined : "new")}>
        {open === "new" ? t("Cancel", "取消") : t("Contact the store", "联系商家")}
      </button>
      {open === "new" && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const fields = new FormData(event.currentTarget)
            const [kind, id] = field(fields, "case").split(":")
            void run(async () => {
              const ticketId = await client.mutation(api.storefront.openTicket, {
                ...owner,
                productId,
                returnId: kind === "return" ? (id as Id<"returns">) : undefined,
                claimId: kind === "claim" ? (id as Id<"refundClaims">) : undefined,
                subject: field(fields, "subject"),
                body: field(fields, "body"),
                photo: await photo(fields),
              })
              setOpen(ticketId)
            })
          }}
        >
          {data && (data.returns.length > 0 || data.claims.length > 0) && (
            <label className="ca-field">
              {t("Related request", "关联申请")}
              <SelectField name="case" defaultValue="order">
                <SelectItem value="order">{t("Order enquiry", "订单咨询")}</SelectItem>
                {data.returns.map((row) => (
                  <SelectItem key={row._id} value={"return:" + row._id}>
                    {t("Return", "退货")} · {when(row._creationTime)}
                  </SelectItem>
                ))}
                {data.claims.map((row) => (
                  <SelectItem key={row._id} value={"claim:" + row._id}>
                    {t("Refund", "退款")} · {when(row._creationTime)}
                  </SelectItem>
                ))}
              </SelectField>
            </label>
          )}
          <label className="ca-field">
            {t("Subject", "主题")}
            <input name="subject" required defaultValue={product?.title} />
          </label>
          <label className="ca-field">
            {t("Message", "消息")}
            <textarea rows={3} name="body" />
          </label>
          <ImageInput store={store} />
          <button className="btn" disabled={busy}>
            {t("Send message", "发送消息")}
          </button>
        </form>
      )}
    </section>
  )
}
export function Care({ store, section, orderId }: Props & { section: string }) {
  const params = useSearchParams()
  const path = usePathname()
  if (path === "/help" && params.get("order")) return null
  if (section === "reviews") return <Reviews store={store} orderId={orderId} />
  if (section === "invoices") return <Invoices store={store} orderId={orderId} />
  const productId = (params.get("product") || undefined) as Id<"products"> | undefined
  const order = orderId ?? ((params.get("order") || undefined) as Id<"orders"> | undefined)
  return (
    <OrderSupport
      key={order ?? productId ?? "all"}
      store={store}
      owner={{ orderId: order }}
      productId={productId}
    />
  )
}
