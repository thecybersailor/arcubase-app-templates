import { notFound } from "next/navigation"
import { Browse } from "../../../main"
import { catalog, metadata, isChinese } from "../../../server"
import { collectionLabel, localize } from "../../../merchandising"
type Props = { params: Promise<{ handle: string }> }
export async function generateMetadata({ params }: Props) {
  const { handle } = await params
  const { collections, shop, products, members } = await catalog()
  const c = collections.find((c) => c.handle === handle)
  if (!c && handle !== "all") notFound()
  const zh = await isChinese()
  const items = products.filter(
    (p) => !c || members.some((m) => m.productId === p._id && m.collectionId === c._id),
  )
  return metadata(
    "/collections/" + encodeURIComponent(handle),
    (c ? collectionLabel(c.title, (en, cn) => (zh ? cn : en)) : zh ? "全部商品" : "Shop all") +
      " · " +
      shop.name,
    items
      .slice(0, 6)
      .map((p) => localize(p, zh).title)
      .join(", ") || shop.name,
    items[0]?.imageUrls[0],
  )
}
export default async function Collection({ params }: Props) {
  return <Browse slug={(await params).handle} />
}
