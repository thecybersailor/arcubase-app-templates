import test from "node:test"
import assert from "node:assert/strict"
import { createTestEnv } from "./harness.js"
import { importHibi, hibiModule } from "./hibi.js"

test("hibi imports priced color variants and never overwrites an existing catalog", async () => {
  const { call } = createTestEnv()
  const manager = (name: string, args = {}) => call("manager", hibiModule(name) + "." + name, args)
  await call("admin", "admin.initialize", { identity: "manager", name: "hibi", currency: "CNY" })
  await importHibi(manager)
  const catalog = await manager("snapshot")
  assert.equal(catalog.products.length, 16)
  assert.equal(catalog.productVariants.length, 41)
  assert.equal(catalog.collections.length, 4)
  assert.equal(catalog.discounts[0].code, "HIBI10")
  assert.deepEqual(catalog.discounts[0].rule, { kind: "percentage", basisPoints: 1000n })
  const prices = [468, 189, 238, 268, 198, 138, 298, 248, 208, 168, 158, 158, 108, 198, 118, 168]
  for (const [i, product] of catalog.products.entries()) {
    assert.ok(product.details.translations[0].description)
    const variants = catalog.productVariants.filter(
      (v: { productId: string }) => v.productId === product._id,
    )
    assert.equal(variants.length, product.details.swatches.length)
    for (const [j, variant] of variants.entries()) {
      assert.equal(variant.priceMinor, BigInt(prices[i]) * 100n)
      assert.equal(variant.imageUrl, product.imageUrls[j])
      assert.equal(variant.selectedOptions[0].value, product.details.swatches[j].value)
    }
  }
  await assert.rejects(importHibi(manager), /empty hibi store/)
  assert.deepEqual(await manager("snapshot"), catalog)
})
