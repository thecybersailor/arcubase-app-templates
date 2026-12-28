import type {
  ProductOption,
  SelectedOption,
  TrackingEvent,
} from "@arcubase-packages/ecommerce-shared"

const maxInt64 = 9223372036854775807n

export function assertQuantity(quantity: bigint, maximum = maxInt64) {
  if (
    typeof quantity !== "bigint" ||
    quantity <= 0n ||
    quantity > maximum ||
    quantity > maxInt64
  )
    throw Error("Invalid quantity")
  return quantity
}

export function assertAmount(amountMinor: bigint) {
  if (
    typeof amountMinor !== "bigint" ||
    amountMinor < 0n ||
    amountMinor > maxInt64
  )
    throw Error("Invalid minor-unit amount")
  return amountMinor
}

export function allocateRefund(
  amountMinor: bigint,
  walletRemainingMinor: bigint,
  externalRemainingMinor: bigint,
) {
  const available = assertAmount(
    assertAmount(walletRemainingMinor) + assertAmount(externalRemainingMinor),
  )
  if (!assertAmount(amountMinor) || amountMinor > available)
    throw Error("Refund exceeds remaining payment")
  const walletMinor = (amountMinor * walletRemainingMinor) / available
  return { walletMinor, externalMinor: amountMinor - walletMinor }
}

export function refundForQuantity(
  item: {
    netMinor: bigint
    reservedMinor: bigint
    refundedMinor: bigint
    quantity: bigint
    usedQuantity: bigint
  },
  quantity: bigint,
) {
  const remaining = assertAmount(
    assertAmount(item.netMinor) -
      assertAmount(item.reservedMinor) -
      assertAmount(item.refundedMinor),
  )
  const units = assertQuantity(item.quantity) - assertAmount(item.usedQuantity)
  assertQuantity(quantity, units)
  const amount =
    quantity === units ? remaining : (item.netMinor * quantity) / item.quantity
  if (amount > remaining)
    throw Error("Refund exceeds remaining merchandise amount")
  return amount
}

export function optionKey(
  options: readonly ProductOption[],
  selected: readonly SelectedOption[],
) {
  const choices = new Map(selected.map((o) => [o.name, o.value]))
  if (
    options.length !== selected.length ||
    new Set(options.map((o) => o.name)).size !== options.length
  )
    throw Error("Invalid product options")
  return JSON.stringify(
    options.map(({ name, values }) => {
      const value = choices.get(name)
      if (
        !name.trim() ||
        !value?.trim() ||
        !values.includes(value) ||
        values.some((v) => !v.trim()) ||
        new Set(values).size !== values.length
      )
        throw Error("Invalid variant selection")
      return [name, value]
    }),
  )
}

export function uniqueTrackingEvents(
  events: readonly TrackingEvent[],
  existingKeys: readonly string[] = [],
) {
  const seen = new Set(existingKeys)
  return events.filter((event) => {
    if (!event.eventKey.trim()) throw Error("Missing tracking event key")
    if (seen.has(event.eventKey)) return false
    seen.add(event.eventKey)
    return true
  })
}
