import { chromium } from "playwright"
import { createServer } from "vite"
import assert from "node:assert/strict"

export async function verifyMedia({ url, manage, password }) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  Object.assign(process.env, {
    VITE_ARCUBASE_URL: url,
    VITE_AUTH_ISSUER: url + "/local-auth",
    VITE_AUTH_CLIENT_ID: "local",
    VITE_AUTH_PASSWORD: "true",
  })
  async function productRefs() {
    const response = await fetch(url + "/v1/admin/storage/files/list", {
      method: "POST",
      redirect: "error",
      headers: {
        "content-type": "application/json",
        "x-arcubase-console": "1",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ bucket: "media", state: "all", limit: 200 }),
    })
    assert.equal(response.status, 200)
    const { items } = await response.json()
    return items
      .filter((file) => file.path.startsWith("products/"))
      .map((file) => file.refCount)
      .sort()
  }
  const server = await createServer({
    server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
    logLevel: "error",
  })
  await server.listen()
  const origin = "http://127.0.0.1:" + server.httpServer.address().port
  const browser = await chromium.launch({ channel: "chrome" })
  try {
    assert.equal(server.httpServer.address().address, "0.0.0.0")
    await manage("PUT", "", { origin, redirectUri: "" })
    const p = await browser.newPage({ locale: "en-US" })
    p.setDefaultTimeout(8500)
    const errors = []
    p.on("pageerror", (e) => errors.push(e.message))
    await p.goto(origin + "/#Products/new")
    await p.locator("[autocomplete=username]").fill("merchant")
    await p.locator("[autocomplete=current-password]").fill(password)
    await p.locator("form button[type=submit]").click()
    await p.getByLabel("Product title", { exact: true }).fill("Upload")
    await p.getByLabel("Upload images or videos").setInputFiles("public/products/1.webp")
    await p.locator(".edit-preview").first().waitFor()

    assert.equal(await p.getByText("Changes saved", { exact: true }).count(), 0)
    await p.waitForFunction(() => document.querySelector(".edit-preview")?.naturalWidth > 0)
    const field = (name) => p.getByLabel(name, { exact: true })
    await p.getByRole("button", { name: "Discard", exact: true }).click()
    await p.locator(".edit-preview").first().waitFor({ state: "hidden" })
    assert.deepEqual(await productRefs(), [0])
    const code = "MEDIA-" + Date.now()
    await field("Product title").fill(code)
    await field("SKU").fill(code)
    await field("Price").fill("10.00")
    await field("On hand").fill("5")
    await field("Upload images or videos").setInputFiles("public/products/2.webp")
    await p.waitForFunction(() => document.querySelector(".edit-preview")?.naturalWidth > 0)
    assert.equal(await p.getByText("Changes saved", { exact: true }).count(), 0)
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await p.waitForURL(/#Products\/(?!new).+/)
    await p.getByText("Changes saved", { exact: true }).waitFor()
    await p.reload()
    await p.waitForFunction(() => document.querySelector(".edit-preview")?.naturalWidth > 0)
    assert.equal(await field("SKU").inputValue(), code)
    assert.deepEqual(await productRefs(), [0, 1])
    await p
      .locator(".edit-row:has(.edit-preview)")
      .getByRole("button", { name: "Remove", exact: true })
      .click()
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await p.getByText("Changes saved", { exact: true }).waitFor()
    assert.deepEqual(await productRefs(), [0, 0])
    assert.deepEqual(errors, [])
    console.log("Merchant upload, discard, save, reload and reference counts passed")
  } finally {
    await browser.close()
    await server.close()
  }
}
