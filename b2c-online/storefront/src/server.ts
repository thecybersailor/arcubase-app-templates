import { mediaUrl } from "./merchandising"
import { cookies, headers } from "next/headers"
import { cache } from "react"
import { ArcubaseHttpClient } from "arcubase/browser"
import { api } from "../../arcubase/_generated/api"
import type { Metadata } from "next"
export const absolute = (path: string) => new URL(path, process.env.STOREFRONT_URL).href
export const catalog = cache(async () => {
  const client = new ArcubaseHttpClient(
    process.env.ARCUBASE_URL || process.env.NEXT_PUBLIC_ARCUBASE_URL || absolute("/").slice(0, -1),
  )
  return client.query(api.storefront.catalog, {})
})
export function metadata(path: string, title: string, description: string, image?: string): Metadata {
  const url = absolute(path)
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { url, title, description, images: image ? [absolute(mediaUrl(image))] : [] },
  }
}
export async function isChinese() {
  const locale =
    (await cookies()).get("shop-language")?.value || (await headers()).get("accept-language") || "en"
  return locale.startsWith("zh")
}
