import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({
  server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
  logLevel: "error",
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const env = server.config.env;
  assert.ok(
    !env.VITE_ARCUBASE_URL && !env.VITE_AUTH_CLIENT_ID && !env.VITE_AUTH_ISSUER,
  );
  await server.listen();
  const address = server.httpServer.address();
  assert.equal(address.address, "0.0.0.0");
  const page = await browser.newPage({ locale: "en-US" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  const url = "http://127.0.0.1:" + address.port;
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const field = (name) => page.getByLabel(name, { exact: true });
  const fill = (name, value) => field(name).fill(value);
  await page.goto(url + "/#Products/new");
  await fill("Product title", "Two-tone T-shirt");
  await field("Status").selectOption("draft");
  await fill("SKU", "TEE-RS");
  await fill("Price", "39.90");
  await fill("On hand", "9");
  await fill("Compare-at price", "49.00");
  await fill("Barcode", "87654321");
  const tagInput = page.getByPlaceholder("Choose or enter a tag");
  for (const tag of ["summer", "cotton"]) {
    await tagInput.fill(tag);
    await tagInput.press("Enter");
  }
  await page.getByRole("button", { name: "Move cotton earlier" }).click();
  await fill("Category path", "Clothing / Shirts");
  await click("Shared category definitions");
  await click("Add definition");
  await fill("Parameter", "Fabric weight");
  await fill("Parameter group", "Materials");
  await field("Data type").selectOption("number");
  await fill("Unit", "g/m²");
  await click("Save category");
  await click("Product parameters");
  await field("Materials · Fabric weight · g/m²")
    .filter({ visible: true })
    .fill("180");
  await click("Product options");
  await fill("Option name", "Color");
  await fill("Option values", "Red, Blue");
  await click("Add option");
  await field("Option name").last().fill("Size");
  await field("Option values").last().fill("S, M");
  await click("Generate missing combinations");
  assert.equal(await field("Row SKU").count(), 4);
  await page
    .locator(".edit-row")
    .filter({ has: field("Row SKU") })
    .nth(2)
    .getByRole("button", { name: "Remove" })
    .click();
  await field("Row SKU").nth(1).fill("TEE-RM");
  await field("Row SKU").nth(2).fill("TEE-BM");
  await click("Quantity and pricing");
  await fill("Minimum quantity", "2");
  await click("Add price break");
  await fill("From quantity", "10");
  await fill("Item price", "28");
  await click("Add media URL");
  await fill("Image URL", "/tee.jpg");
  await fill("Alternative text", "T-shirt front");
  await click("Color and pattern swatches");
  await click("Add swatch");
  await fill("Color code", "#ff0000");
  await click("Sales channels");
  await click("Add channel");
  await click("Translations");
  await click("Add translation");
  await field("Language").selectOption("zh");
  await fill("Translated title", "Basic shirt");
  await click("Translate option");
  await fill("Translation", "Colour");
  await click("Supplier, margin and customer pricing");
  await fill("Unit cost", "12.50");
  await fill("Supplier", "Sample mill");
  await click("Add customer price");
  await fill("Customer price", "23.50");
  await click("Markets, tax and customs");
  await click("Add market");
  await fill("Country code", "CA");
  await fill("Currency", "CAD");
  await fill("Market price", "44.25");
  await fill("Tax rate (%)", "6.75");
  await click("Shipping, location pricing and pickup");
  await click("Add location price");
  await fill("Location price", "37.00");
  await fill("Pickup time", "2 hours");
  await click("Add shipping route");
  await field("Country code").last().fill("CA");
  await fill("Shipping service", "Ground");
  await fill("Delivery days", "2-4");
  await fill("First item", "6.00");
  await fill("Additional item", "2");
  await click("Save");
  await page.waitForURL(/#Products\/(?!new)/);
  await page.reload();
  await field("Product title").waitFor();
  assert.deepEqual(
    await page
      .getByRole("button", { name: /^Remove (summer|cotton)$/ })
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute("aria-label")),
      ),
    ["Remove cotton", "Remove summer"],
  );
  assert.equal(await field("Status").inputValue(), "draft");
  assert.equal(await field("Compare-at price").inputValue(), "49.00");
  assert.equal(await field("Alternative text").inputValue(), "T-shirt front");
  await click("Edit variant matrix");
  assert.deepEqual(
    await field("Row SKU").evaluateAll((nodes) => nodes.map((n) => n.value)),
    ["TEE-RS", "TEE-RM", "TEE-BM"],
  );
  await click("Quantity and pricing");
  assert.equal(await field("Item price").inputValue(), "28.00");
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Overflow at " + width,
    );
  }
  await click("Supplier, margin and customer pricing");
  assert.equal(await field("Customer price").inputValue(), "23.50");
  assert.equal(await field("Unit cost").inputValue(), "12.50");
  await click("Markets, tax and customs");
  assert.equal(await field("Tax rate (%)").inputValue(), "6.75");
  await click("Shipping, location pricing and pickup");
  assert.equal(await field("Pickup time").inputValue(), "2 hours");
  assert.equal(await field("Additional item").inputValue(), "2.00");
  await field("Compare-at price").fill("");
  await field("Row SKU").nth(1).fill("TEE-M");
  await page
    .getByLabel("On hand · Portland Studio", { exact: true })
    .nth(1)
    .fill("15");
  await click("Save");
  await page.locator(".save-bar").waitFor({ state: "detached" });
  await page.reload();
  assert.equal(await field("Compare-at price").inputValue(), "");
  await click("Edit variant matrix");
  assert.equal(await field("Row SKU").nth(1).inputValue(), "TEE-M");
  assert.equal(
    await field("On hand · Portland Studio").nth(1).inputValue(),
    "15",
  );
  await page.goto(url + "/#Products");
  await fill("Search products", "87654321");
  await page.locator('tbody a[href^="#Products/"]').click();
  assert.equal(await field("SKU").inputValue(), "TEE-RS");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
