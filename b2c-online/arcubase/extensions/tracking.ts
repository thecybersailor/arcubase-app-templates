import type { TrackingProvider } from "@arcubase-packages/ecommerce-shared"
import { defineRetailExtensions } from "../lib/commerce/index.js"

// Select a registered adapter for automatic tracking. Manual shipments retain their waybill only.
export const trackingProvider: string = "manual"
const adapters: TrackingProvider[] = []
if (adapters.some((t) => t.code === "manual")) throw Error("Reserved tracking provider")
export const { tracker } = defineRetailExtensions({
  calculators: [],
  actions: [],
  gateways: [],
  tracking: adapters,
})

export async function requestTracking(
  {
    trackingProvider,
    carrier,
    trackingNumber,
    trackingState,
  }: Pick<
    import("../_generated/dataModel.js").Doc<"fulfillments">,
    "trackingProvider" | "carrier" | "trackingNumber" | "trackingState"
  >,
  provider: TrackingProvider = tracker(trackingProvider),
) {
  if (provider.code !== trackingProvider || trackingState === "stopped")
    throw Error("Invalid tracking request")
  const shipment = { trackingNumber, carrier }
  if (trackingState !== "active") await provider.register(shipment)
  const update = await provider.query(shipment)
  if (update.trackingNumber !== trackingNumber || update.carrier !== carrier)
    throw Error("Unexpected tracking response")
  return [...update.events]
}
