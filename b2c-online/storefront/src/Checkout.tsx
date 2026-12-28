import { SelectField, SelectItem } from "./components/ui/select"
import { CountryCombobox } from "./components/ui/country-combobox"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { ChevronDown, Tag, X } from "lucide-react"
import type { FunctionResult } from "arcubase/server"
import { api } from "../../arcubase/_generated/api"
import type { Doc } from "../../arcubase/_generated/dataModel"
import type { Store } from "./store"
import "./checkout.css"
import { countries } from "./countries"
import { bagLine, bagSummary } from "./bag"
import { matchesDestination } from "./merchandising"

export type Address = Doc<"orders">["shippingAddress"]
type Quote = FunctionResult<typeof api.storefront.quote>
export function AddressFields({
  value,
  shipping = true,
  onChange,
  t,
}: {
  value: Address
  shipping?: boolean
  onChange: (value: Address) => void
  t: Store["t"]
}) {
  const locale = t("en", "zh-CN")
  const options = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" })
    const compare = new Intl.Collator(locale)
    return countries
      .map((code) => ({ code, label: names.of(code) ?? code }))
      .sort((a, b) => compare.compare(a.label, b.label))
  }, [locale])
  function field(name: keyof Address, label: string, autoComplete: string, required = true, wide = false) {
    return (
      <label className={wide ? "wide" : undefined}>
        {label}
        <input
          name={name}
          type={name === "phone" ? "tel" : "text"}
          value={value[name] ?? ""}
          autoComplete={autoComplete}
          required={required}
          pattern={required ? ".*\\S.*" : undefined}
          onChange={(e) => onChange({ ...value, [name]: e.target.value })}
        />
      </label>
    )
  }
  return (
    <div className="shipping-fields">
      <label className="wide">
        {t("Country / Region", "国家或地区")}
        <CountryCombobox
          t={t}
          options={options}
          name="countryCode"
          value={value.countryCode}
          onValueChange={(countryCode) => onChange({ ...value, countryCode })}
        />
      </label>
      {field("recipient", t("Full name", "收件人"), "name")}
      {field("phone", t("Phone", "联系电话"), "tel")}
      {shipping && (
        <>
          {field("line1", t("Street address", "详细地址"), "address-line1", true, true)}
          {field(
            "line2",
            t("Apartment, suite, etc. (optional)", "楼栋、单元、室号（选填）"),
            "address-line2",
            false,
            true,
          )}
          {field("city", t("City", "城市"), "address-level2")}
          {field("region", t("State / Province (optional)", "省份（选填）"), "address-level1", false)}
          {field("postalCode", t("Postal code (optional)", "邮政编码（选填）"), "postal-code", false)}
        </>
      )}
    </div>
  )
}

export function Checkout({ store, openBag }: { store: Store; openBag: () => void }) {
  const { client, t, go, cart, account, discountCode, lines, complete, refresh } = store
  const currency = lines[0]?.currency ?? store.catalog.shop.currency
  const money = (n: bigint) => store.money(n, currency)
  const shipping = lines.some((l) => l.requiresShipping)
  const destination =
    lines.find(
      (l) =>
        l.selection?.service || l.variant?.rules?.markets?.some((m) => m.country === l.selection?.country),
    )?.selection?.country ?? lines.find((l) => l.selection?.country)?.selection?.country
  const [email, setEmail] = useState(account?.email ?? "")
  const [saved, setSaved] = useState(
    shipping && (!destination || destination === account?.addresses[0]?.address.countryCode)
      ? (account?.addresses[0]?._id ?? "")
      : "",
  )
  const blank = {
    countryCode: destination ?? t("US", "CN"),
    recipient: account?.displayName ?? "",
    phone: "",
    city: "",
    line1: "",
  }
  const [address, setAddress] = useState<Address>(saved ? account!.addresses[0].address : blank)
  const [draft, setDraft] = useState("")
  const [express, setExpress] = useState(false)
  const [usePoints, setUsePoints] = useState(false)
  const deliveryMode =
    express && lines.some((l) => l.requiresShipping && !l.selection?.service)
      ? ("express" as const)
      : undefined
  const redeem =
    usePoints && !cart?.guestToken && account?.benefits && currency === store.catalog.shop.currency
      ? true
      : undefined
  const [wallet, setWallet] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState("")
  const [discountError, setDiscountError] = useState("")
  const [revision, reload] = useState(0)
  const [pricing, setPricing] = useState<{ key: string; quote?: Quote; failure?: string }>()
  const [expanded, setExpanded] = useState(false)
  const cartId = cart?.cartId
  const guestToken = cart?.guestToken
  const lineKey = lines
    .map((l) => [l._id, l.quantity, l.priceMinor, l.currency, JSON.stringify(l.selection)].join(":"))
    .join(",")
  const quoteKey = JSON.stringify([cartId, address, lineKey, discountCode, revision, deliveryMode, redeem])
  const { subtotal: summary, issue, mixed } = bagSummary(lines, t)
  const mismatch = lines.find((l) => !matchesDestination(l, address.countryCode))
  const valid = !mismatch && lines.length > 0 && !issue
  const result = valid && pricing?.key === quoteKey ? pricing : undefined
  const quote = result?.quote
  const choices = pricing?.quote?.benefits
  const usable =
    account?.benefits && !guestToken && currency === store.catalog.shop.currency
      ? account.benefits.usable
      : []
  const pointsMinor = quote?.benefits?.pointsMinor ?? 0n
  const failure = result?.failure
  const inventory = failure?.includes("Insufficient inventory")
  const nonPositive =
    failure?.includes("Expected a positive order total") || (quote && quote.totalMinor <= 0n)
  const discountIssue = nonPositive
    ? t("Your order total must be above zero.", "订单金额须大于零。")
    : failure?.includes("Coupon minimum")
      ? t("The subtotal is below this coupon’s minimum.", "商品小计未达到优惠券使用门槛。")
      : failure?.includes("First order only")
        ? t("This code is for your first order only.", "该优惠码仅限首单。")
        : failure?.includes("Coupon unavailable")
          ? t("This coupon is unavailable.", "此优惠券不可用。")
          : failure?.includes("Sign in to use")
            ? t("Sign in to redeem this code.", "请登录后使用该优惠码。")
            : failure?.includes("Discount currency mismatch")
              ? t("This discount does not apply to this currency.", "此优惠码不适用于当前币种。")
              : failure?.includes("Invalid discount")
                ? t("This discount is unavailable.", "此优惠码已失效。")
                : ""
  useEffect(() => {
    if (!cartId || !valid) return
    let ignore = false
    const timer = window.setTimeout(async () => {
      try {
        const result = await client.query(api.storefront.quote, {
          cartId,
          guestToken,
          address,
          deliveryMode,
          usePoints: redeem,
        })
        if (!ignore) setPricing({ key: quoteKey, quote: result })
      } catch (reason) {
        if (!ignore) setPricing({ key: quoteKey, failure: String(reason) || "Unknown error" })
      }
    }, 200)
    return () => {
      ignore = true
      window.clearTimeout(timer)
    }
  }, [client, cartId, guestToken, valid, address, quoteKey, deliveryMode, redeem])

  if (!cartId || !lines.length)
    return (
      <div className="checkout-empty">
        <h1>{t("Your bag is empty", "购物车是空的")}</h1>
        <button className="btn" onClick={() => go("/collections/all")}>
          {t("Continue shopping", "继续选购")}
        </button>
      </div>
    )

  const balance =
    !guestToken && account?.wallet?.currency === currency
      ? account.wallet.balanceMinor - account.wallet.heldMinor
      : 0n
  const total = quote?.totalMinor ?? 0n
  const credit = wallet && balance > 0n ? (balance < total ? balance : total) : 0n
  const current =
    quote &&
    quote.currency === currency &&
    quote.itemsMinor === summary &&
    quote.items.filter((i) => i.kind === "merchandise").length === lines.length &&
    lines.every((l) => quote.items.some((i) => i.key === l._id && i.unitPriceMinor === l.priceMinor))
  const currencyTotal = current ? money(total) : "—"
  const stale = quote && !current
  const disabled = !valid || !current || total <= 0n || busy
  const retry = async () => {
    try {
      await refresh()
      reload((v) => v + 1)
    } catch {
      setError(t("Could not refresh your bag. Try again.", "购物车更新失败，请重试。"))
    }
  }
  async function setCode(code: string) {
    if (!cartId || pending.current) return
    pending.current = true
    setBusy(true)
    setDiscountError("")
    try {
      await client.mutation(api.storefront.setDiscount, { cartId, guestToken, discountCode: code })
      setDraft("")
      reload((v) => v + 1)
      await refresh()
    } catch (reason) {
      setDiscountError(
        String(reason).includes("First order only")
          ? t("This code is for your first order only.", "该优惠码仅限首单。")
          : String(reason).includes("Sign in to use")
            ? t("Sign in to redeem this code.", "请登录后使用该优惠码。")
            : String(reason).includes("Coupon unavailable")
              ? t(
                  "Claim this coupon before use, or check whether it has already been used.",
                  "请先领取优惠券，或检查是否已使用。",
                )
              : t(
                  "Could not update the discount. Check the code and try again.",
                  "优惠码更新失败，请检查后重试。",
                ),
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!cartId || !quote || disabled || pending.current) return
    pending.current = true
    setBusy(true)
    setError("")
    try {
      // A concurrent edit can swap quantities at the same total. Check each displayed line.
      const latest = await client.query(api.storefront.getCart, { cartId, guestToken })
      if (latest.orderId) {
        complete(latest.orderId)
        return
      }
      if (
        latest.version !== quote.cartVersion ||
        (latest.discountCode ?? "") !== (discountCode ?? "") ||
        latest.lines.length !== lines.length ||
        !latest.lines.every((item) =>
          lines.some(
            (line) =>
              line._id === item._id &&
              line.quantity === item.quantity &&
              line.variantId === item.variantId &&
              line.selection?.country === item.selection?.country &&
              line.selection?.locationId === item.selection?.locationId &&
              line.selection?.service === item.selection?.service &&
              line.selection?.pickup === item.selection?.pickup,
          ),
        )
      ) {
        setError(
          t(
            "Your bag changed. Review your items and place the order again.",
            "购物车已更新，请核对商品后重新提交订单。",
          ),
        )
        await retry()
        return
      }
      const orderId = await client.mutation(api.storefront.checkout, {
        cartId,
        guestToken,
        address,
        deliveryMode,
        usePoints: redeem,
        email: email.trim(),
        confirmation: quote.confirmation,
        cartVersion: quote.cartVersion,
        checkoutKey: "checkout-" + cartId,
      })
      if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "later") {
        complete(orderId)
        return
      }
      try {
        await client.mutation(api.payments.pay, {
          orderId,
          guestToken,
          walletMinor: credit,
          requestKey: "checkout-" + orderId,
        })
      } catch {
        // The order already exists. Its detail view checks the payment before allowing a retry.
      }
      complete(orderId)
    } catch {
      // Check for a committed checkout after a lost response before offering to resubmit.
      try {
        const status = await client.query(api.storefront.getCart, { cartId, guestToken })
        if (status.orderId) {
          complete(status.orderId)
          return
        }
      } catch {
        setError(
          t(
            "We could not verify your order. Check your connection and try again.",
            "未能核实订单，请检查网络后重试。",
          ),
        )
        return
      }
      setError(
        t(
          "Review the updated bag, prices and address before placing your order again.",
          "请重新核对购物车、价格及收货地址后再提交订单。",
        ),
      )
      await retry()
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return (
    <div className="checkout">
      <div className="checkout-heading">
        <h1>{t("Checkout", "结账")}</h1>
      </div>
      <div className="checkout-layout">
        <form className="checkout-form" onSubmit={submit}>
          <fieldset disabled={busy}>
            <div className="checkout-title">
              <h2>{t("Contact", "联系方式")}</h2>
              {!account && (
                <button className="checkout-link" type="button" onClick={() => go("/account")}>
                  {t("Sign in", "登录")}
                </button>
              )}
            </div>
            <label className="checkout-field">
              {t("Email", "电子邮箱")}
              <input
                required
                name="email"
                type="email"
                value={email}
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <h2>{shipping ? t("Shipping address", "收货地址") : t("Recipient", "联系人")}</h2>
            {shipping && account && account.addresses.length > 0 && (
              <label className="checkout-field">
                {t("Saved addresses", "已保存的地址")}
                <SelectField
                  value={saved || "new"}
                  onValueChange={(next) => {
                    const found = account.addresses.find((x) => x._id === next)
                    setSaved(found?._id ?? "")
                    setAddress(found?.address ?? blank)
                  }}
                >
                  <SelectItem value="new">{t("New address", "新地址")}</SelectItem>
                  {account.addresses.map((a) => (
                    <SelectItem key={a._id} value={a._id}>
                      {a.address.recipient} · {a.address.line1}, {a.address.city}
                    </SelectItem>
                  ))}
                </SelectField>
              </label>
            )}
            <AddressFields
              shipping={shipping}
              t={t}
              value={address}
              onChange={(next) => {
                setSaved("")
                setAddress(next)
                setError("")
              }}
            />
            {choices?.standardMinor !== undefined && choices.expressMinor !== undefined && (
              <>
                <h2>{t("Delivery", "配送方式")}</h2>
                <label className="checkout-credit">
                  <input name="delivery" type="radio" checked={!express} onChange={() => setExpress(false)} />
                  {t("Standard", "标准配送")} ·{" "}
                  {choices.standardMinor ? money(choices.standardMinor) : t("Free", "免运费")}
                </label>
                <label className="checkout-credit">
                  <input name="delivery" type="radio" checked={express} onChange={() => setExpress(true)} />
                  {t("Express", "加急配送")} · {money(choices.expressMinor)}
                </label>
              </>
            )}
            <h2>{t("Payment", "付款方式")}</h2>
            {choices && account?.benefits && !guestToken && (
              <label className="checkout-credit">
                <input
                  type="checkbox"
                  checked={usePoints && choices.maxPoints > 0n}
                  disabled={!choices.maxPoints}
                  onChange={(e) => setUsePoints(e.target.checked)}
                />
                {t("Use points", "积分抵扣")} · {money(choices.maxMinor)} {t("with", "使用")}{" "}
                {String(choices.maxPoints)} {t("points", "积分")} ({t("Balance", "可用")}{" "}
                {String(choices.balance)})
              </label>
            )}
            {balance > 0n && (
              <label className="checkout-credit">
                <input type="checkbox" checked={wallet} onChange={(e) => setWallet(e.target.checked)} />
                {t("Use wallet balance", "使用钱包余额")} · {money(balance)}
              </label>
            )}
            {(!quote || total > credit) && (
              <div className="checkout-payment">
                <strong>
                  {t("Manual payment", "人工确认收款")}
                  {quote && " · " + money(total - credit)}
                </strong>
                <p>
                  {t(
                    "Arrange payment with the store. Your order stays pending until the store confirms receipt.",
                    "请联系店铺完成付款。店铺确认收款前，订单保持待付款状态。",
                  )}
                </p>
              </div>
            )}
            {quote && credit > 0n && (
              <p>
                {t("Wallet payment", "钱包支付")} · {money(credit)}
              </p>
            )}
            {(issue || inventory || mismatch) && (
              <p role="alert">
                {issue ||
                  (inventory
                    ? t(
                        "Insufficient stock for these items together. Reduce quantities or remove items.",
                        "购物车内商品合计所需库存不足，请减少数量或移除商品。",
                      )
                    : t(
                        "Check the destination for this item or update your bag.",
                        "请核对该商品的目的地或调整购物车。",
                      ) +
                      " " +
                      [mismatch?.title, mismatch?.selection?.country].filter(Boolean).join(" · "))}{" "}
                <button className="checkout-link" type="button" onClick={openBag}>
                  {t("Review bag", "查看购物车")}
                </button>
                {inventory && (
                  <>
                    {" "}
                    <button className="checkout-link" type="button" onClick={retry}>
                      {t("Refresh", "刷新")}
                    </button>
                  </>
                )}
              </p>
            )}
            {discountIssue ? (
              <p role="alert">
                {discountIssue}{" "}
                {discountCode ? (
                  <button type="button" className="checkout-link" onClick={() => setCode("")}>
                    {t("Remove this code", "移除此优惠码")}
                  </button>
                ) : (
                  <button type="button" className="checkout-link" onClick={openBag}>
                    {t("Review bag", "查看购物车")}
                  </button>
                )}
              </p>
            ) : (
              ((failure && !inventory) || stale) && (
                <p role="alert">
                  {t(
                    "Check the destination, then refresh your bag to verify prices and discounts.",
                    "请核对目的地，并刷新购物车以检查价格和优惠。",
                  )}{" "}
                  <button className="checkout-link" type="button" onClick={retry}>
                    {t("Refresh", "刷新")}
                  </button>
                </p>
              )
            )}
            {error && <p role="alert">{error}</p>}
            <button className="btn checkout-submit" disabled={disabled} type="submit">
              {busy ? t("Processing…", "处理中…") : t("Place order", "提交订单") + " · " + currencyTotal}
            </button>
            <button className="btn secondary checkout-later" disabled={disabled} type="submit" value="later">
              {t("Order now, pay later", "提交订单，稍后付款")}
            </button>
          </fieldset>
        </form>
        <aside className="checkout-summary" data-open={expanded}>
          <h2>{t("Order summary", "订单摘要")}</h2>
          <button
            type="button"
            className="checkout-toggle"
            aria-expanded={expanded}
            aria-controls="summary-items"
            onClick={() => setExpanded(!expanded)}
          >
            <span>
              {t("Order summary", "订单摘要")} <ChevronDown size={16} />
            </span>
            <strong>{currencyTotal}</strong>
          </button>
          <div id="summary-items">
            <ul>
              {lines.map((l) => {
                const row = bagLine(l, store, mixed)
                return (
                  <li key={l._id}>
                    <div className="checkout-thumb">
                      {l.image && <img src={l.image} alt="" />}
                      <span>{String(l.quantity)}</span>
                    </div>
                    <div>
                      {l.title}
                      {l.options && <small>{l.options}</small>}
                      {!l.valid && <small role="alert">{row.issue}</small>}
                    </div>
                    <span>{row.amount}</span>
                  </li>
                )
              })}
            </ul>
            {usable.length > 0 && (
              <label className="checkout-field">
                {t("My coupons", "我的优惠券")}
                <SelectField
                  disabled={busy}
                  value={usable.some((c) => c.code === discountCode) ? discountCode : ""}
                  placeholder={t("Select a coupon", "选择优惠券")}
                  onValueChange={(next) => setCode(next)}
                >
                  {usable.map((d) => (
                    <SelectItem
                      key={d._id}
                      value={d.code}
                      disabled={summary !== undefined && summary < d.campaign!.minimumMinor}
                    >
                      {d.campaign!.name} ·{" "}
                      {d.rule.kind === "fixed"
                        ? money(d.rule.amountMinor)
                        : Number(d.rule.basisPoints) / 100 + "%"}{" "}
                      {t("off from", "优惠，满")}
                      {money(d.campaign!.minimumMinor)}
                      {t("", "可用")}
                    </SelectItem>
                  ))}
                </SelectField>
              </label>
            )}
            <form
              className="checkout-code"
              onSubmit={(e) => {
                e.preventDefault()
                if (draft.trim()) void setCode(draft.trim())
              }}
            >
              <input
                name="discountCode"
                aria-label={t("Discount code", "优惠码")}
                placeholder={t("Discount code", "优惠码")}
                value={draft}
                disabled={busy}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setDiscountError("")
                }}
              />
              <button className="btn secondary" disabled={busy || !draft.trim()} type="submit">
                {t("Apply", "使用")}
              </button>
            </form>
            {discountError && <p role="alert">{discountError}</p>}
            {discountCode && (
              <button
                className="checkout-tag"
                aria-label={t("Remove discount", "移除优惠码")}
                onClick={() => setCode("")}
                disabled={busy}
              >
                <Tag size={14} />
                {discountCode}
                <X size={14} />
              </button>
            )}
            <dl aria-live="polite">
              {summary !== undefined && (
                <div>
                  <dt>{t("Subtotal", "商品小计")}</dt>
                  <dd>{money(summary)}</dd>
                </div>
              )}
              {quote && quote.discountMinor > pointsMinor && (
                <div>
                  <dt>{t("Discount", "优惠")}</dt>
                  <dd>−{money(quote.discountMinor - pointsMinor)}</dd>
                </div>
              )}
              {pointsMinor > 0n && (
                <div>
                  <dt>{t("Points", "积分抵扣")}</dt>
                  <dd>−{money(pointsMinor)}</dd>
                </div>
              )}
              <div>
                <dt>{t("Shipping", "运费")}</dt>
                <dd>{quote ? money(quote.shippingMinor) : "—"}</dd>
              </div>
              {quote && quote.taxMinor > 0n && (
                <div>
                  <dt>{t("Tax", "税费")}</dt>
                  <dd>{money(quote.taxMinor)}</dd>
                </div>
              )}
              <div>
                <dt>{t("Total", "合计")}</dt>
                <dd>{currencyTotal}</dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  )
}
