import type { Line, Store } from "./store"
import { quoteFor, stockAt } from "./pricing"

export function bagSummary(lines: Line[], t: Store["t"]) {
  const mixed = new Set(lines.filter((l) => l.quoted).map((l) => l.currency)).size > 1
  const unavailable = lines.some((l) => !l.valid)
  const issue = mixed
    ? t(
        "Use one currency. Change delivery or remove items from your bag.",
        "请修改配送或移除商品，使购物车内商品的结算币种一致。",
      )
    : unavailable
      ? t(
          "Review unavailable items and quantities in your bag.",
          "请在购物车中核对失效商品、配送方式和数量。",
        )
      : ""
  return {
    mixed,
    issue,
    subtotal: issue ? undefined : lines.reduce((sum, l) => sum + l.priceMinor * l.quantity, 0n),
  }
}

export function bagLine(line: Line, { catalog, t, money }: Store, mixed: boolean) {
  const { variant, selection, quantity, minimum, increment } = line
  const amount = line.quoted ? money(line.priceMinor * quantity, line.currency, mixed) : "—"
  if (!variant) return { amount, issue: t("Unavailable. Remove this item.", "商品已下架，请移除。") }
  const stock = stockAt(variant, selection)
  let limit = quantity - 1n
  const maximum = variant.rules?.maximum
  if (maximum !== undefined && maximum < limit) limit = maximum
  if ((!variant.rules?.allowBackorder || selection?.pickup) && stock < limit) limit = stock
  const lower = minimum + ((limit - minimum) / increment) * increment
  const price = quoteFor(variant, minimum, selection, catalog.shop)
  const decrease = line.valid && quantity === minimum ? 0n : price && limit >= minimum ? lower : undefined
  const issue = line.valid
    ? ""
    : !price
      ? t(
          "No price for this selection. Change delivery or remove this item.",
          "当前选择无法报价，请修改配送或移除商品。",
        )
      : decrease !== undefined
        ? t("Stock or purchase limits changed. Reduce to ", "库存或限购规则已变，请将数量减至 ") + decrease
        : t(
            "No smaller quantity available. Remove this item or select it again.",
            "没有符合要求的更小数量，请移除或重新选购。",
          )
  return { amount, decrease, issue }
}
