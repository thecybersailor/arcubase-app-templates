import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

export async function checkLocalImports(merchant, api) {
  const run = (method, args) => merchant.mutation(api.imports[method], args)
  const snapshot = () => merchant.query(api.admin.snapshot, {})
  const sku = randomUUID().slice(0, 8).toUpperCase()
  const location = "DEPOT-" + sku
  await merchant.mutation(api.admin.createLocation, { code: location, name: location })
  async function upload(kind, rows) {
    const taskId = await run("prepare", { kind, rows })
    await run("confirm", { taskId })
    while (await run("step", { taskId })) {
      /* Continue until terminal. */
    }
    return (await snapshot()).imports.find((task) => task.taskId === taskId)
  }
  const draft = await upload("products", [{ sku, title: "Imported product" }])
  assert.equal(draft.succeededCount, 1, JSON.stringify(draft))
  const variant = (await snapshot()).productVariants.find((v) => v.sku === sku)
  await merchant.mutation(api.admin.updateProduct, {
    productId: variant.productId,
    status: "active",
    prices: [{ variantId: variant._id, priceMinor: 250n }],
  })
  const stock = await upload("stock", [{ sku, location, onHand: "5" }])
  assert.equal(stock.succeededCount, 1, JSON.stringify(stock))
  const order = {
    sku,
    quantity: "4",
    email: "sam@example.org",
    phone: "123",
    recipient: "Sam",
    countryCode: "US",
    city: "Seattle",
    line1: "1 Pine",
  }
  const orders = await upload("orders", [
    { ...order, externalId: sku },
    { ...order, externalId: sku + "-2" },
  ])
  assert.equal(orders.succeededCount, 1, JSON.stringify(orders))
  assert.equal(orders.failedCount, 1, JSON.stringify(orders))
  const state = await snapshot()
  assert.equal(state.inventoryLevels.find((r) => r.variantId === variant._id).committed, 4n)
  const line = state.orderLines.find((r) => r.variantId === variant._id)
  assert.equal(state.payments.find((p) => p.orderId === line.orderId).status, "pending")
}

export async function checkImports(page, url) {
  await page.goto(new URL("/#Imports", url).href)
  const sku = "CSV-" + randomUUID().slice(0, 8).toUpperCase()
  const select = page.getByRole("button", { name: "Select file", exact: true })
  await select.first().waitFor()
  assert.equal(await select.count(), 3)
  await select.first().click()
  const dialog = page.getByRole("dialog")
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "drafts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("SKU,商品名称,商品描述\r\n" + sku + ",Tea,Green tea\r\n"),
  })
  await dialog.getByRole("button", { name: "Next", exact: true }).click()
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click()
  await page.getByText(sku + " · Tea", { exact: true }).waitFor()
  await page.reload()
  await page.getByRole("button", { name: "Confirm import", exact: true }).first().click()
  await page.getByText("1 of 1 succeeded · 0 failed", { exact: true }).first().waitFor()
}
