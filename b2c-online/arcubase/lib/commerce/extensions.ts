import type {
  ServiceAction,
  Named,
  PriceCalculator,
  Operations,
  TrackingProvider,
  PaymentGateway,
  ActionContext,
} from "@arcubase-packages/ecommerce-shared"
const stages = ["base", "discount", "shipping"] as const
// Bind validated parameters to the executor before dispatch. The application
// constructs scoped ports inside its authorized mutation.
export function bindAction<Args, Ports>(action: ServiceAction<Args, Ports>) {
  return Object.freeze({
    code: action.code,
    version: action.version,
    target: action.target,
    prepare(raw: unknown) {
      const args = action.parse(raw)
      return {
        args,
        run: (context: ActionContext, ports: Ports) =>
          action.execute(context, args, ports),
      }
    },
  })
}

function registry<T extends Named>(entries: readonly T[]) {
  const map = new Map<string, T>()
  for (const entry of entries) {
    if (
      !entry.code.trim() ||
      entry.code.trim() !== entry.code ||
      map.has(entry.code)
    ) {
      throw new Error("Invalid or duplicate registration: " + entry.code)
    }
    map.set(entry.code, entry)
  }
  return (code: string): T => {
    const entry = map.get(code)
    if (!entry) throw new Error("Unknown extension: " + code)
    return entry
  }
}

type BoundAction<Ports> = ReturnType<typeof bindAction<unknown, Ports>>
export function defineRetailExtensions<Ports = Operations>(input: {
  calculators: readonly PriceCalculator[]
  gateways: readonly PaymentGateway[]
  tracking: readonly TrackingProvider[]
  actions: readonly BoundAction<Ports>[]
}) {
  registry(input.calculators)
  for (const action of input.actions) {
    if (!action.version.trim())
      throw new Error("Missing action version: " + action.code)
  }
  const calculators = [...input.calculators].sort(
    (a, b) =>
      stages.indexOf(a.stage) - stages.indexOf(b.stage) ||
      a.priority - b.priority,
  )
  for (const [i, step] of calculators.entries()) {
    const previous = calculators[i - 1]
    if (
      !stages.includes(step.stage) ||
      !Number.isSafeInteger(step.priority) ||
      !step.version.trim() ||
      (previous?.stage === step.stage && previous.priority === step.priority)
    ) {
      throw new Error("Invalid or ambiguous pricing order: " + step.code)
    }
  }
  return Object.freeze({
    calculators: Object.freeze(calculators),
    gateway: registry(input.gateways),
    tracker: registry(input.tracking),
    serviceAction: registry(input.actions),
  })
}
export const catalogPrice: PriceCalculator = {
  code: "catalogPrice",
  version: "1",
  stage: "base",
  priority: 10,
  calculate: (quote) =>
    quote.lines.map((line) => ({
      key: line.key,
      basisMinor: line.unitPriceMinor,
      deltaMinor: line.unitPriceMinor * line.quantity,
      basisJson: JSON.stringify(
        { quantity: line.quantity, ...line.priceBasis },
        (_, value) => (typeof value === "bigint" ? String(value) : value),
      ),
    })),
}
export const freezeFunds = bindAction({
  code: "freezeFunds",
  version: "1",
  target: "customer",
  parse(raw: unknown) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("amountMinor" in raw) ||
      typeof raw.amountMinor !== "string" ||
      !/^[1-9][0-9]{0,18}$/.test(raw.amountMinor) ||
      BigInt(raw.amountMinor) > 9223372036854775807n
    ) {
      throw new Error("Expected a positive minor-unit amount")
    }
    return { amountMinor: raw.amountMinor }
  },
  execute(ctx, args, ports: Pick<Operations, "freezeFunds">) {
    if (!ctx.customerId) throw new Error("Expected a customer")
    return ports.freezeFunds(BigInt(args.amountMinor))
  },
})

export const cancelOrder = bindAction({
  code: "cancelOrder",
  version: "1",
  target: "order",
  parse(raw: unknown) {
    if (
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw) ||
      Object.keys(raw).length
    )
      throw Error("Expected empty cancellation arguments")
    return {}
  },
  execute(ctx, args, ports: Pick<Operations, "cancelOrder">) {
    if (!ctx.orderId) throw Error("Expected an order")
    return ports.cancelOrder()
  },
})
