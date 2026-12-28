import type { PriceCalculator, CheckoutContext } from "@arcubase-packages/ecommerce-shared"
import type { Middleware } from "@arcubase-packages/middleware"
import { catalogPrice, flatShipping, orderDiscount } from "../lib/commerce/index.js"
import type { CancellationContext, FulfillmentContext } from "@arcubase-packages/ecommerce-shared"

export const calculators: readonly PriceCalculator[] = [catalogPrice, orderDiscount, flatShipping]
export const checkoutSteps: readonly Middleware<CheckoutContext>[] = []
export const pricingVersion = "1"
export const cancellationSteps: readonly Middleware<CancellationContext>[] = []
export const fulfillmentSteps: readonly Middleware<FulfillmentContext>[] = []
