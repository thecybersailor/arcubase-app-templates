import type { ArcubaseHttpClient } from "arcubase/browser"
import type { FunctionResult } from "arcubase/server"
import type { Id } from "../../arcubase/_generated/dataModel"
import type { api } from "../../arcubase/_generated/api"

export type Catalog = FunctionResult<typeof api.storefront.catalog>
export type Product = Catalog["products"][number]
export type Variant = Catalog["variants"][number]
export type AccountData = FunctionResult<typeof api.storefront.account>
export type Cart = { cartId: Id<"carts">; guestToken?: string }
export type CartLine = FunctionResult<typeof api.storefront.getCart>["lines"][number]
export type Line = CartLine &
  ReturnType<typeof import("./pricing").lineDetails> & { title: string; options: string }
export type Store = {
  client: ArcubaseHttpClient
  t: (en: string, zh: string) => string
  zh: boolean
  money: (n: bigint, currency?: string, showCode?: boolean) => string
  catalog: Catalog
  account: AccountData | null
  cart: Cart | null
  lines: Line[]
  discountCode: string
  refresh: () => Promise<void>
  go: (path: string) => void
  logout: () => Promise<void>
  complete: (id: Id<"orders">) => void
}
export function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) => n.toString(16).padStart(2, "0")).join(
    "",
  )
}
