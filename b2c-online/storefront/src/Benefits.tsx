import { useEffect, useState } from "react"
import type { FunctionResult } from "arcubase/server"
import { api } from "../../arcubase/_generated/api"
import type { Doc } from "../../arcubase/_generated/dataModel"
import type { Store } from "./store"
import "./benefits.css"

type View = FunctionResult<typeof api.benefits.mine>
export function Benefits({
  store,
  page = "membership",
}: {
  store: Store
  page?: "points" | "coupons" | "membership"
}) {
  const { client, t, money, account, cart, lines, refresh, go } = store
  const [view, setView] = useState<View>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revision, reload] = useState(0)
  useEffect(() => {
    let active = true
    setFailed(false)
    client.query(api.benefits.mine, {}).then(
      (result) => {
        if (active) setView(result)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [client, revision, account])
  async function redeem(discount: Doc<"discounts">, claim: boolean) {
    setBusy(true)
    setFailed(false)
    try {
      if (claim) {
        await client.mutation(api.benefits.claim, { discountId: discount._id })
        await refresh()
        reload((x) => x + 1)
      } else if (cart && lines.length) {
        await client.mutation(api.storefront.setDiscount, { ...cart, discountCode: discount.code })
        await refresh()
        go("/checkout")
      } else go("/collections/all")
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const error = failed && (
    <p role="alert">
      {t("Could not update benefits.", "会员权益更新失败。")}{" "}
      <button className="ca-link" onClick={() => reload((x) => x + 1)}>
        {t("Refresh", "刷新")}
      </button>
    </p>
  )
  if (!view?.summary)
    return (
      error || (
        <p>
          {view === undefined
            ? t("Loading…", "加载中…")
            : t("Membership unavailable", "会员权益未开放")}
        </p>
      )
    )
  const { summary, program, coupons, available, entries } = view
  const labels = {
    spend: t("Redeemed", "下单抵扣"),
    reward: t("Receipt reward", "收货奖励"),
    release: t("Order cancelled", "取消返还"),
    refund: t("Redemption returned", "退款返还"),
    reverse: t("Reward reversal", "退款扣回"),
  }
  const statusText = {
    available: t("Available", "可使用"),
    locked: t("Pending payment", "待付款锁定"),
    used: t("Used", "已使用"),
    inactive: t("Expired or disabled", "已过期或停用"),
    claim: t("Claim", "领取"),
    first: t("First order", "首单专享"),
  }
  function ticket(d: Doc<"discounts">, status: keyof typeof statusText) {
    const terms = d.campaign!
    const usable = status === "available" || status === "first"
    return (
      <article key={d._id} className="benefit-ticket">
        <div>
          <h2>{terms.name}</h2>
          <strong>
            {d.rule.kind === "fixed"
              ? money(d.rule.amountMinor)
              : Number(d.rule.basisPoints) / 100 + "%"}{" "}
            {t("off", "优惠")}
          </strong>
          <small>
            {d.code} · {t("Minimum", "满")} {money(terms.minimumMinor)}
            {t("", "可用")}
          </small>
          {terms.expiresAt !== undefined && (
            <small>
              {t("Expires", "有效期至")}{" "}
              {new Date(terms.expiresAt).toLocaleString(store.zh ? "zh-CN" : "en-US")}
            </small>
          )}
        </div>
        <div>
          {status !== "claim" && <small>{statusText[status]}</small>}
          {(status === "claim" || usable) && (
            <button
              className="ca-link"
              disabled={busy}
              onClick={() => redeem(d, status === "claim")}
            >
              {status === "claim"
                ? statusText.claim
                : lines.length
                  ? t("Apply at checkout", "去使用")
                  : t("Shop now", "去选购")}
            </button>
          )}
        </div>
      </article>
    )
  }
  if (page === "coupons")
    return (
      <div className="ca-stack">
        {error}
        <section className="ca-card">
          <h2>
            {t("My coupons", "我的优惠券")} · {summary.availableCoupons}
          </h2>
          <p>
            {t(
              "Use one coupon or discount code per order.",
              "每笔订单可使用一张优惠券或一个优惠码。",
            )}
          </p>
          {coupons.length ? (
            coupons.map((c) => ticket(c.discount, c.status))
          ) : (
            <p>{t("No coupons yet.", "暂无已领取的优惠券。")}</p>
          )}
        </section>
        {!!available.length && (
          <section className="ca-card">
            <h2>{t("Available offers", "可领取与首单优惠")}</h2>
            {available.map((d) => ticket(d, d.campaign?.audience === "first" ? "first" : "claim"))}
          </section>
        )}
      </div>
    )
  const unit = money(100n)
  const tier = (
    <section className="ca-card">
      <h2>{summary.tier}</h2>
      <p>
        {t("Net merchandise spend", "累计商品实付")} · {money(summary.spendMinor)}
      </p>
      {program.tiers.map((tier) => (
        <div className="ca-between" key={tier.name}>
          <span>{tier.name}</span>
          <strong>{money(tier.fromMinor)}</strong>
        </div>
      ))}
    </section>
  )
  return (
    <div className="ca-stack">
      {error}
      {page === "membership" && tier}
      <section className="ca-card">
        <h2>{t("Points balance", "可用积分")}</h2>
        <strong className="benefit-balance">{summary.points.toLocaleString()}</strong>
        <p>
          {t(
            `Earn ${program.earnPerUnit} points per ${unit} of merchandise paid when you confirm receipt. Redeem ${program.pointsPerUnit} points per ${unit}, up to ${program.capPercent}% of discounted merchandise. Refunds return redeemed points and reverse rewards proportionally.`,
            `确认收货后，商品实付每满 ${unit} 获得 ${program.earnPerUnit} 积分。每 ${program.pointsPerUnit} 积分抵扣 ${unit}，最多抵扣折后商品金额的 ${program.capPercent}%。退款按比例返还抵扣积分并扣回奖励积分。`,
          )}
        </p>
      </section>
      {page === "points" && (
        <section className="ca-card">
          <h2>{t("Points history", "积分明细")}</h2>
          {!entries.length && <p>{t("No activity yet.", "暂无积分变动。")}</p>}
          {entries.map((e) => (
            <div key={e._id} className="ca-between">
              <div>
                {labels[e.kind]} · {account?.orders.find((o) => o._id === e.orderId)?.number}
                <small>
                  {new Date(e._creationTime).toLocaleString(store.zh ? "zh-CN" : "en-US")}
                </small>
              </div>
              <div>
                <strong>
                  {e.delta > 0n ? "+" : ""}
                  {String(e.delta)}
                </strong>
                <small>
                  {t("Balance", "余额")} {String(e.after)}
                </small>
              </div>
            </div>
          ))}
        </section>
      )}
      {page === "points" && tier}
    </div>
  )
}
