import { ArcubaseHttpClient } from "arcubase/browser"
import { api } from "../arcubase/_generated/api.ts"
import { importHibi, hibiModule } from "../test/hibi.ts"

export async function importStore(client) {
  await importHibi((method, args) =>
    method === "snapshot"
      ? client.query(api.admin.snapshot, args)
      : client.mutation(api[hibiModule(method)][method], args),
  )
  const state = await client.query(api.admin.snapshot, {})
  console.log("Imported hibi catalog", {
    products: state.products.length,
    variants: state.productVariants.length,
    collections: state.collections.length,
    discounts: state.discounts.length,
  })
}

if (import.meta.main) {
  const { ARCUBASE_URL, ARCUBASE_MERCHANT_TOKEN } = process.env
  if (!ARCUBASE_URL || !ARCUBASE_MERCHANT_TOKEN)
    throw Error("Set ARCUBASE_URL and ARCUBASE_MERCHANT_TOKEN for an empty CNY hibi store.")
  const url = new URL(ARCUBASE_URL)
  if (url.protocol !== "https:" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url.origin))
    throw Error("Use HTTPS or a local Arcubase endpoint.")
  await importStore(new ArcubaseHttpClient(url.href, { auth: ARCUBASE_MERCHANT_TOKEN }))
}
