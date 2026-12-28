import { SelectField, SelectItem } from "./components/ui/select"
import { CountryCombobox } from "./components/ui/country-combobox"
import { useEffect, useState, type ReactNode } from "react"
import { Minus, Plus } from "lucide-react"
import type { Props } from "./Catalog"
import type { Variant } from "./store"
import type { Selection } from "../../arcubase/lib/offer"
import {
  canOrder,
  quoteFor,
  stockAt,
  sourceIds,
  catalogOffers,
  displayPrice,
  effectiveTiers,
} from "./pricing"
import { matchesDestination } from "./merchandising"
import { countries } from "./countries"

type PurchaseProps = Pick<Props, "store" | "saving"> & { v: Variant } & (
    | { add: Props["add"]; children: ReactNode; saveDelivery?: never }
    | { add?: never; children?: never; saveDelivery: (selection?: Selection) => void }
  )

export function Purchase({ store, v, add, saving, children, saveDelivery }: PurchaseProps) {
  const { t, catalog, lines, money } = store
  const { shop, locations } = catalog
  const r = v.rules
  const line = lines.find((l) => l.variantId === v._id)
  const count = line?.quantity ?? 0n
  const minimum = r?.minimum ?? 1n
  const step = r?.increment ?? 1n
  const [amount, setAmount] = useState<bigint>()
  const qty = amount ?? (count ? step : minimum)
  const total = saveDelivery ? count : count + qty
  const offers = r?.offers ?? []
  const routes = r?.routes ?? []
  const ids = sourceIds(v)
  const sources = locations.filter((l) => ids.includes(l._id))
  const customSources = !!offers.length || !!routes.length
  const choices = catalogOffers(v, shop, t("US", "CN"))
  const initial =
    displayPrice(choices)?.selection ??
    choices.find((o) => o.selection.country === t("US", "CN"))?.selection ??
    choices[0]?.selection
  const [source, choose] = useState<string>()
  const chosen = source ?? (line ? (line.selection?.locationId ?? "") : initial?.locationId)
  const locationId =
    !customSources && !chosen ? undefined : (sources.find((l) => l._id === chosen) ?? sources[0])?._id
  const offer = offers.find((o) => o.locationId === locationId)
  const [collect, setPickup] = useState<boolean>()
  const pickup = !!offer?.pickup && (collect ?? !!(line ? line.selection : initial)?.pickup)
  const ships = r?.requiresShipping !== false && !pickup
  const [destination, setDestination] = useState<string>()
  const country =
    destination ??
    line?.selection?.country ??
    lines.find((l) => l.selection?.service || l.variant?.rules?.markets?.length)?.selection?.country ??
    (source === undefined && !line ? initial?.country : undefined) ??
    routes.find((route) => route.locationId === locationId)?.country ??
    t("US", "CN")
  const market = r?.markets?.find((m) => m.country === country)
  const services = routes.filter((route) => route.locationId === locationId && route.country === country)
  const [route, changeRoute] = useState<string>()
  const service = ships
    ? (services.find((item) => item.service === (route ?? line?.selection?.service)) ?? services[0])?.service
    : undefined
  const selection: Selection | undefined =
    locationId || r?.markets?.length || routes.length || destination || source === "" || line?.selection
      ? { locationId, country, service, pickup }
      : undefined
  const price = quoteFor(v, total, selection, shop)
  const stock = stockAt(v, selection)
  const backorder = !!r?.allowBackorder && !pickup
  const personal = price?.priceBasis.source === "customer"
  const tiers = effectiveTiers(v, selection, shop)
  const disabled = saving || !price || !canOrder(v, total, selection)
  const [mounted, mount] = useState(false)
  useEffect(() => mount(true), [])
  const names = mounted ? new Intl.DisplayNames([t("en", "zh-CN")], { type: "region" }) : null
  const otherCurrency = lines.some((l) => l.variantId !== v._id && l.quoted && l.currency !== price?.currency)
  const hasSources = customSources || !!sources.length
  const otherDestination =
    !!(service || market) && lines.some((l) => l.variantId !== v._id && !matchesDestination(l, country))
  return (
    <>
      {price && (
        <p className="fs-price" aria-live="polite">
          {money(price.priceMinor, price.currency)}
          {price.currency === shop.currency && v.compareAtMinor && v.compareAtMinor > price.priceMinor ? (
            <s>{money(v.compareAtMinor)}</s>
          ) : null}
          {personal && <span>{t("Your price", "专享价")}</span>}
          {r?.unit ? (
            <span>
              {money(
                (price.priceMinor + (r.unitQuantity ?? 1n) / 2n) / (r.unitQuantity ?? 1n),
                price.currency,
              )}{" "}
              / {r.unit}
            </span>
          ) : null}
        </p>
      )}
      {children}
      <div className="fs-delivery">
        {hasSources && (
          <label>
            {t("Location", "供货地点")}
            <SelectField
              value={locationId ?? "any"}
              onValueChange={(next) => {
                choose(next === "any" ? "" : next)
                setPickup(false)
                changeRoute(undefined)
              }}
            >
              {!customSources && <SelectItem value="any">{t("Any location", "不限地点")}</SelectItem>}
              {sources.map((l) => {
                const item = offers.find((o) => o.locationId === l._id)
                return (
                  <SelectItem key={l._id} value={l._id}>
                    {[
                      l.name,
                      r?.tracked === false
                        ? null
                        : stockAt(v, { locationId: l._id }) + t(" in stock", " 件可售"),
                      item?.pickup && t("Pickup · ", "自提 · ") + item.pickup,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </SelectItem>
                )
              })}
            </SelectField>
          </label>
        )}
        {offer?.pickup && (
          <label className="fs-pickup">
            <input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} />
            {t("Store pickup", "门店自提")} · {offer.pickup}
          </label>
        )}
        {(ships || !!r?.markets?.length) && (
          <label>
            {t("Country / Region", "国家或地区")}
            <CountryCombobox
              t={t}
              options={countries.map((code) => ({
                code,
                label: names ? names.of(code) + " (" + code + ")" : code,
              }))}
              name="destination"
              value={country}
              onValueChange={(value) => {
                setDestination(value)
                changeRoute(undefined)
              }}
            />
          </label>
        )}
        {ships && services.length > 0 && (
          <label>
            {t("Delivery service", "配送线路")}
            <SelectField value={service} onValueChange={(next) => changeRoute(next)}>
              {services.map((row) => (
                <SelectItem key={row.service} value={row.service}>
                  {row.service}
                </SelectItem>
              ))}
            </SelectField>
          </label>
        )}
        {!price ? (
          <p role="alert">
            {r?.maximum && total > r.maximum
              ? t("Maximum quantity reached", "已达购买上限")
              : t(
                  "No rate available. Check the location and destination.",
                  "暂无报价，请检查供货地点和目的地。",
                )}
          </p>
        ) : (
          <>
            {ships ? (
              <p>
                {t("Estimated shipping", "预计运费")} · {money(price.shippingMinor, price.currency)}{" "}
                {price.days && " · " + price.days}
                <br />
                {t("Final shipping is calculated at checkout.", "实际运费以结账为准。")}
              </p>
            ) : (
              !pickup && <p>{t("No shipping required", "无需配送")}</p>
            )}
            {price.taxBps > 0n && (
              <p>
                {t("Tax rate", "税率")} · {Number(price.taxBps) / 100}%
              </p>
            )}
          </>
        )}
      </div>
      {!saveDelivery && (
        <>
          {!!tiers.length && (
            <div className="fs-tiers">
              {tiers.map((tier) => (
                <span key={String(tier.minimum)}>
                  {tier.minimum}+ · {money(tier.priceMinor)}
                </span>
              ))}
            </div>
          )}
          {(minimum > 1n || step > 1n || !!r?.maximum) && (
            <p className="fs-limit">
              {[
                t("Minimum ", "起购 ") + minimum,
                t("Step ", "递增 ") + step,
                r?.maximum && t("Maximum ", "限购 ") + r.maximum,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <div className="fs-qty">
            <div>
              <button
                disabled={qty <= (count ? step : minimum)}
                aria-label={t("Decrease quantity", "减少数量")}
                onClick={() => setAmount(qty - step)}
              >
                <Minus />
              </button>
              {qty}
              <button
                disabled={!canOrder(v, total + step, selection) && !canOrder(v, qty + step, selection)}
                aria-label={t("Increase quantity", "增加数量")}
                onClick={() => setAmount(qty + step)}
              >
                <Plus />
              </button>
            </div>
            <span data-low={stock < total}>
              {r?.tracked === false
                ? t("Available", "可购买")
                : stock < total && backorder
                  ? t("Backorder · shipment date unconfirmed", "可预订 · 发货时间待确认")
                  : stock > 0n
                    ? t(stock + " in stock", "库存 " + stock + " 件")
                    : t("Sold out", "已售罄")}
            </span>
          </div>
          {count > 0n && (
            <p className="fs-limit">
              {t("In your bag · ", "购物车已有 ") +
                count +
                t(" · This selection applies to all ", " · 当前选择将用于全部 ") +
                total +
                t(" items.", " 件。")}
            </p>
          )}
        </>
      )}
      {saveDelivery && stock < total && !backorder && (
        <p role="alert">{t("Not enough stock for this quantity.", "可售库存不足，请减少数量。")}</p>
      )}
      {price && otherDestination && (
        <p role="alert">
          {t(
            "Choose the same destination as the other items in your bag.",
            "请选择与购物车其他商品一致的目的地。",
          )}
        </p>
      )}
      {price && otherCurrency && (
        <p role="alert">
          {t(
            "Choose the same currency as your bag or check out separately.",
            "请选择与购物车相同的币种，或分开结账。",
          )}
        </p>
      )}
      {saveDelivery ? (
        <button
          className="btn"
          disabled={disabled || otherCurrency || otherDestination}
          onClick={() => saveDelivery(selection)}
        >
          {t("Save delivery", "保存配送方式")}
        </button>
      ) : (
        <>
          <button
            className="btn"
            disabled={disabled || otherCurrency || otherDestination}
            onClick={() => {
              add(v, qty, false, selection)
              setAmount(undefined)
            }}
          >
            {t("Add to bag", "加入购物车")}
            {price && qty > 1n && " · " + money(price.priceMinor * qty, price.currency)}
          </button>
          <button
            className="btn secondary"
            disabled={saving || !canOrder(v, qty, selection) || !quoteFor(v, qty, selection, shop)}
            onClick={() => add(v, qty, true, selection)}
          >
            {t("Buy now", "立即购买")}
          </button>
        </>
      )}
    </>
  )
}
