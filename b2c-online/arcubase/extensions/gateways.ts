import type { PaymentGateway, GatewayResult } from "@arcubase-packages/ecommerce-shared"
import { defineRetailExtensions } from "../lib/commerce/index.js"

// Register merchant adapters here. Existing operations keep their recorded provider.
export const defaultProvider: string = "manual"
const adapters: PaymentGateway[] = []
export const gatewayCodes = adapters.map((adapter) => adapter.code)
if (adapters.some((g) => ["manual", "internal"].includes(g.code)))
  throw Error("Reserved payment provider")
export const { gateway } = defineRetailExtensions({
  gateways: adapters,
  calculators: [],
  tracking: [],
  actions: [],
})

export type Operation = Pick<
  GatewayResult,
  "kind" | "operationKey" | "amountMinor" | "currency"
> & {
  provider: string
  originalExternalId?: string
}
export async function requestGateway(
  op: Operation,
  lookup: boolean,
  adapter: PaymentGateway = gateway(op.provider),
) {
  if (adapter.code !== op.provider) throw Error("Gateway mismatch")
  const { operationKey, currency, amountMinor, originalExternalId } = op
  const money = { operationKey, currency, amountMinor }
  if (!lookup && op.kind === "refund" && !originalExternalId)
    throw Error("Missing original sale reference")
  let result: GatewayResult
  if (lookup) result = await adapter.lookup(operationKey)
  else {
    try {
      result =
        op.kind === "refund"
          ? await adapter.refund({ ...money, originalExternalId: originalExternalId! })
          : await adapter.charge({ ...money, purpose: op.kind === "sale" ? "order" : "topUp" })
    } catch {
      // A transport failure may occur after the provider has already accepted the request.
      result = await adapter.lookup(operationKey)
    }
  }
  if (
    result.kind !== op.kind ||
    result.operationKey !== operationKey ||
    result.currency !== currency ||
    result.amountMinor !== amountMinor
  )
    throw Error("Unexpected payment gateway response")
  return {
    provider: op.provider,
    kind: result.kind,
    ...money,
    externalId: result.externalId,
    status: result.status,
  }
}
