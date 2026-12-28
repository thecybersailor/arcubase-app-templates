import { notFound } from "next/navigation"
export const metadata = { robots: { index: false, follow: false } }
export default async function Private({ params }: { params: Promise<{ section: string }> }) {
  if (
    !["checkout","buy","reviews","invoices","support","history","membership","points","coupons", "cart", "account", "addresses", "orders", "wallet", "profile", "help", "returns"].includes(
      (await params).section,
    )
  )
    notFound()
  return null
}
