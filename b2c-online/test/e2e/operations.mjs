import assert from "node:assert/strict"
import test from "node:test"
import { chromium } from "playwright"
import { createServer } from "vite"
import { checkImports } from "./imports.mjs"

test("merchant inbox, order tags, audit, integrations, email and imports", async (t) => {
  const server = await createServer({
    server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
    logLevel: "error",
  })
  t.after(() => server.close())
  const env = server.config.env
  assert.ok(!env.VITE_ARCUBASE_URL && !env.VITE_AUTH_CLIENT_ID && !env.VITE_AUTH_ISSUER)
  await server.listen()
  const url = "http://127.0.0.1:" + server.httpServer.address().port
  const browser = await chromium.launch({ channel: "chrome" })
  t.after(() => browser.close())
  const page = await browser.newPage({ locale: "en-US" })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  const go = (hash) => page.goto(url + "/#" + hash)
  const button = (name) => page.getByRole("button", { name, exact: true })
  const dialog = page.getByRole("dialog")
  await go("Tags")
  await page.getByLabel("Tag system").selectOption("orders")
  await button("Create tag").click()
  await dialog.getByLabel("Tag name").fill("Urgent")
  await dialog.getByRole("button", { name: "Create tag" }).click()
  await page.getByText("Urgent", { exact: true }).waitFor()
  await button("Staff inbox").first().click()
  await dialog.getByRole("button", { name: /Paid order ready for fulfillment.*#1032/ }).click()
  await page.waitForURL(/#Orders\//)
  await button("Edit tags").click()
  await dialog.getByPlaceholder("Choose or enter a tag").fill("Urgent")
  await button("Add tag").click()
  await button("Save tags").click()
  await dialog.waitFor({ state: "hidden" })
  await page.reload()
  await page.getByText("Urgent", { exact: true }).first().waitFor()
  await button("Preview email").first().click()
  await dialog.getByRole("alert").filter({ hasText: "Configure MAIL_FROM" }).waitFor()
  await page.keyboard.press("Escape")
  await go("Orders")
  await page.getByLabel("Filter by tag").selectOption({ label: "Urgent" })
  await page.getByRole("row").filter({ hasText: "#1032" }).waitFor()
  assert.equal(await page.locator("tbody tr").count(), 1)
  await go("Audit%20log")
  await page.getByLabel("Search audit log").fill("inventory.adjusted")
  await page.getByText("Inventory adjusted", { exact: true }).first().waitFor()
  await go("Integrations")
  await page.getByLabel("Key name").fill("Demo")
  await button("Create API key").click()
  await dialog.getByText("Save this secret now").waitFor()
  await page.keyboard.press("Escape")
  await page.reload()
  await page.getByText("Order API keys").waitFor()
  assert.equal(await dialog.count(), 0)
  await checkImports(page, url)
  assert.deepEqual(errors, [])
})
