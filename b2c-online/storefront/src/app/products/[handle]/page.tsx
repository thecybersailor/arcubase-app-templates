import { summary, mediaUrl, localize } from "../../../merchandising"
import { catalogOffers, displayPrice } from "../../../pricing"
import { notFound } from "next/navigation"
import { Browse } from "../../../main"
import { absolute, metadata, catalog, isChinese } from "../../../server"
type Props = { params: Promise<{ handle: string }> }
async function detail({ params }: Props) {
  const { handle } = await params
  const { products, shop, variants } = await catalog()
  const product = products.find((p) => p.handle === handle)
  if (!product) notFound()
  const path = "/products/" + encodeURIComponent(handle)
  return {
    product,
    content: localize(product, await isChinese()),
    shop,
    variants: variants.filter((v) => v.productId === product._id),
    path,
  }
}
export async function generateMetadata(props: Props) {
  const { product: p, content, shop, path } = await detail(props)
  return metadata(
    path,
    p.details?.seoTitle || content.title + " · " + shop.name,
    p.details?.seoDescription || summary(content.description) || content.title,
    p.details?.media?.[0]?.poster || p.imageUrls[0],
  )
}
export default async function Product(props: Props) {
  const { product: p, content, shop, variants, path } = await detail(props)
  const schema = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: content.title,
    description: summary(content.description),
    brand: p.details?.brand,
    image: p.imageUrls.map((url) => absolute(mediaUrl(url))),
    offers: variants.flatMap((v) => {
      const offer = displayPrice(catalogOffers(v, shop))
      if (!offer) return []
      return [
        {
          "@type": "Offer",
          url: absolute(path + "?variant=" + encodeURIComponent(v._id)),
          sku: v.sku,
          price: (Number(offer.priceMinor) / 100).toFixed(2),
          priceCurrency: offer.currency,
          availability: "https://schema.org/" + (offer.inStock ? "InStock" : "BackOrder"),
        },
      ]
    }),
  }
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
      />
      <Browse product slug={encodeURIComponent(p.handle)} />
    </>
  )
}
