import { experienceTables } from "./schema/experience.js"
import { aftercareTables } from "./schema/aftercare.js"
import { benefitsTables } from "./schema/benefits.js"
import { careTables } from "./schema/care.js"
import { defineSchema } from "arcubase/server"
import { shopTables } from "./schema/shop.js"
import { customersTables } from "./schema/customers.js"
import { productsTables } from "./schema/products.js"
import { checkoutTables } from "./schema/checkout.js"
import { ordersTables } from "./schema/orders.js"
import { fulfillmentTables } from "./schema/fulfillment.js"
import { returnsTables } from "./schema/returns.js"
import { paymentsTables } from "./schema/payments.js"
import { walletTables } from "./schema/wallet.js"
import { serviceTables } from "./schema/service.js"
export default defineSchema({
  ...experienceTables,
  ...aftercareTables,
  ...benefitsTables,
  ...careTables,
  ...shopTables,
  ...customersTables,
  ...productsTables,
  ...checkoutTables,
  ...ordersTables,
  ...fulfillmentTables,
  ...returnsTables,
  ...paymentsTables,
  ...walletTables,
  ...serviceTables,
})
