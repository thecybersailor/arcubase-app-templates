import { Browse } from "../main"
import { metadata, catalog, isChinese } from "../server"
import { collectionLabel } from "../merchandising"
export async function generateMetadata() {
  const zh = await isChinese()
  const { shop, collections, products } = await catalog()
  return metadata(
    "/",
    shop.name,
    [shop.name, ...collections.map((c) => collectionLabel(c.title, (en, cn) => (zh ? cn : en)))].join(" · "),
    products.some((p) => p.imageUrls.some((url) => url.startsWith("/hibi/")))
      ? "/hibi/table.webp"
      : "/forma.webp",
  )
}
export default function Home() {
  return <Browse home />
}
