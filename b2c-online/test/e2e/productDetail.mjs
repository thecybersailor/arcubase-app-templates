import { chromium } from "playwright"
import { strict as assert } from "node:assert"
import { api } from "../../arcubase/_generated/api.ts"

export async function verifyProductDetail({ origin, merchant, locationId }) {
  const save = (method, args) => merchant.mutation(api.admin[method], args)
  const path = "Home / Mugs"
  await save("saveCategory", {
    path,
    definitions: [{ name: "Volume", group: "Dimensions", kind: "number", unit: "ml" }],
  })
  const contentId = await save("saveContent", { title: "Capacity", content: "Original guide" })
  const title = "Dune Mug"
  const variants = [
    ["Sand", "S", 5n],
    ["Sand", "M", 0n],
    ["Ink", "M", 8n],
  ].map(([color, size, onHand], i) => ({
    sku: "DUNE-" + color + "-" + size,
    priceMinor: 2000n,
    compareAtMinor: 2600n,
    active: true,
    selectedOptions: [
      { name: "Color", value: color },
      { name: "Size", value: size },
    ],
    stock: [{ locationId, onHand }],
    rules: { position: BigInt(i), tiers: [{ minimum: 2n, priceMinor: 1700n }] },
    privateTerms: { costMinor: 1234n, supplier: "Hidden supplier" },
  }))
  const input = {
    title,
    description: "**Hand glazed**\n- Stoneware\n- Dishwasher safe",
    status: "active",
    handle: "dune-mug",
    collectionIds: [],
    options: [
      { name: "Color", values: ["Sand", "Ink"] },
      { name: "Size", values: ["S", "M"] },
    ],
    variants,
    details: {
      brand: "Forma",
      seoTitle: "Glazed stoneware",
      category: path,
      parameters: [{ name: "Volume", value: "350" }],
      sharedContent: [{ contentId, placement: "sizeGuide" }],
      translations: [{ locale: "zh", title: "沙丘杯" }],
      swatches: [{ option: "Color", value: "Ink", color: "#182942" }],
      media: [
        { url: "/products/6.webp", kind: "image", alt: "Mug" },
        { url: "/products/3.webp", kind: "image", alt: "Detail", option: "Color", value: "Ink" },
      ],
    },
  }
  const { productId } = await save("saveProduct", input)
  await save("createCollection", { title: "Tea & Coffee", productIds: [productId] })
  await save("saveContent", {
    contentId,
    title: "Capacity",
    content: "Small and medium",
    translations: [{ locale: "zh", title: "容量", content: "小号和中号" }],
  })
  const browser = await chromium.launch({ channel: "chrome" })
  try {
    const p = await browser.newPage({ locale: "en-US", viewport: { width: 1280, height: 900 } })
    const errors = []
    p.on("pageerror", (e) => errors.push(e.message))
    p.setDefaultTimeout(12000)
    const crawler = await browser.newPage({ locale: "en-US", javaScriptEnabled: false })
    await crawler.goto(origin + "/collections/all")
    const href = await crawler
      .locator("main nav")
      .getByRole("link", { name: "Tea & Coffee", exact: true })
      .getAttribute("href")
    assert.ok(href)
    await crawler.goto(new URL(href, origin).href)
    await crawler.getByRole("heading", { name: "Tea & Coffee", exact: true }).waitFor()
    await crawler.locator('main a[href="/products/dune-mug"]').first().waitFor()
    await crawler.close()
    const link = origin + "/products/dune-mug"
    await p.goto(origin + "/search?q=Dune")
    await p.getByRole("heading", { name: "Search", exact: true }).waitFor()
    await p.locator('main a[href="/products/dune-mug"]').first().waitFor()
    assert.equal(await p.locator('main a[href="/products/fs-006"]').count(), 0)
    const go = await p.goto(link)
    assert.equal(go.status(), 200)
    assert.ok(!(await go.text()).includes("Hidden supplier"))
    await p.getByRole("heading", { name: title, exact: true }).waitFor()
    assert.equal(await p.title(), "Glazed stoneware")
    await p.getByText("350 ml", { exact: true }).waitFor()
    const button = (name) => p.getByRole("button", { name, exact: typeof name === "string" })
    await button("Size guide").click()
    await p.getByRole("dialog").getByText("Small and medium").waitFor()
    await p.keyboard.press("Escape")
    await button(/M.*Sold out/).waitFor()
    await button("Ink").click()
    await p.getByText("SKU · DUNE-INK-M", { exact: true }).waitFor()
    assert(await button(/^S.*Unavailable/).isDisabled())
    assert.equal(await p.locator(".fs-thumbs button").count(), 2)
    await button("Next image").click()
    await p.locator('.fs-photo img[alt="Detail"]').waitFor()
    await button("Enlarge image").click()
    await p.getByRole("dialog").waitFor()
    await p.keyboard.press("Escape")
    assert(new URL(p.url()).searchParams.get("variant"))
    await p.reload()
    await p.getByText("SKU · DUNE-INK-M", { exact: true }).waitFor()
    await p.setViewportSize({ width: 390, height: 844 })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390)
    await button("Increase quantity").click()
    await button(/Add to bag.*34/).click()
    await p.getByText("Shopping bag (2)", { exact: true }).waitFor()
    await p
      .getByRole("dialog")
      .getByText(/\$34(?:\.00)?/)
      .first()
      .waitFor()
    const zh = await browser.newPage({ locale: "zh-CN" })
    await zh.goto(link)
    await zh.getByRole("heading", { name: "沙丘杯", exact: true }).waitFor()
    await zh.getByRole("button", { name: "尺码指南" }).click()
    await zh.getByRole("dialog").getByText("小号和中号").waitFor()
    assert.deepEqual(errors, [])
    console.log(
      "Published matrix, sold-out and missing options, media, translated title, tier pricing and mobile bag passed",
    )
  } finally {
    await browser.close()
  }
}
