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
  const link = (name) => page.getByRole("link", { name, exact: true }).click();
  const visit = (name) => page.goto(url + "/#" + name);
  const form = (text) => page.locator("form").filter({ hasText: text });
  const save = async (row, label) => {
    const done = page.waitForResponse(
      (r) =>
        r.url().endsWith("/__demo") &&
        r.request().postData()?.includes("admin.snapshot"),
    );
    await row.getByRole("button", { name: label, exact: true }).click();
    await done;
  };
  await visit("Settings");
  await page.getByText("Your access is managed by another manager.").waitFor();
  assert.equal(
    await form("manager").getByRole("button", { name: "Save staff" }).count(),
    0,
  );
  await fill("Token identifier", "issuer|alex");
  await field("Confirm access change").first().check();
  await click("Grant access");
  const staff = form("issuer|alex");
  await staff.getByLabel("Role").selectOption("manager");
  await staff.getByLabel("Enabled").uncheck();
  await staff.getByLabel("Confirm access change").check();
  await save(staff, "Save staff");
  await visit("Inventory");
  await page.getByText("Backordered", { exact: true }).first().waitFor();
  await visit("Settings");
  assert.equal(await staff.getByLabel("Role").inputValue(), "manager");
  assert.equal(await staff.getByLabel("Enabled").isChecked(), false);
  await staff.getByLabel("Enabled").check();
  await staff.getByLabel("Confirm access change").check();
  await save(staff, "Save staff");
  const pdx = form("PDX");
  await pdx.getByLabel("Enabled").uncheck();
  await pdx.getByRole("button", { name: "Save location" }).click();
  await pdx.getByText("Location has pending fulfillment orders").waitFor();
  const sea = form("SEA");
  await sea.getByLabel("Location name").fill("West");
  await sea.getByLabel("Priority").fill("9");
  await sea.getByLabel("Enabled").uncheck();
  await save(sea, "Save location");
  await visit("Inventory");
  await field("Location").waitFor();
  assert.equal(await field("Location").locator("option").count(), 2);
  await visit("Settings");
  assert.equal(await sea.getByLabel("Priority").inputValue(), "9");
  assert.equal(await sea.getByLabel("Location name").inputValue(), "West");
  await sea.getByLabel("Enabled").check();
  await save(sea, "Save location");
  await visit("Collections");
  await link("Coffee & Tea");
  await fill("Title", "Studio set");
  await field("Published").uncheck();
  await field("MUI Deep Bowl").check();
  await page.getByRole("button", { name: "Move down" }).first().click();
  await click("Save collection");
  await link("Studio set");
  assert.equal(await field("Published").isChecked(), false);
  assert.equal(await field("MUI Deep Bowl").isChecked(), true);
  assert.match(
    await page.locator(".catalog-picker .check").first().innerText(),
    /LUX Glass Mug/,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    (await page.locator(".catalog-picker label").first().boundingBox()).width >=
      140,
    "Keep the product name readable on narrow screens.",
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit("Discounts");
  await link("HIBI10");
  assert.equal(await field("Discount code").isEditable(), false);
  await field("Type").selectOption("fixed");
  await fill("Amount", "7.25");
  await field("Enabled").uncheck();
  await click("Save discount");
  await link("HIBI10");
  assert.equal(await field("Amount").inputValue(), "7.25");
  assert.equal(await field("Enabled").isChecked(), false);
  await page.route("**/__demo", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.value.orders.forEach((o, i) => {
      o.currency = i ? "USD" : "CAD";
      o.placedAt = Date.now() - i * 60000;
      o.status = "open";
    });
    await route.fulfill({ response, json });
  });
  await page.goto(url + "/?reports#Analytics");
  await field("Order currency").selectOption("CAD");
  await page.waitForFunction(() => location.hash.includes("CAD"));
  assert.equal(await page.locator(".recent-orders tbody tr").count(), 1);
  await page.unroute("**/__demo");
  // Exercise the restricted snapshot, where variant rules are private.
  await page.route("**/__demo", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const data = json.value;
    data.role = "fulfillment";
    const variant = data.productVariants.find((v) => v.sku === "HIBI-119-CLEAR");
    const location = data.locations.find((l) => l.code === "PDX");
    const matches = (row) =>
      row.variantId === variant._id && row.locationId === location._id;
    const amount = (n) => ({ $bigint: String(n) });
    Object.assign(data.inventoryLevels.find(matches), {
      onHand: amount(5),
      committed: amount(2),
      backordered: amount(2),
    });
    for (const row of data.availability)
      if (row.variantId === variant._id) row.available = amount(matches(row) ? 1 : 0);
    await route.fulfill({ response, json });
  });
  await page.goto(url + "/?restricted#Inventory");
  const teapot = page.locator("tbody tr").filter({ hasText: "HIBI-119-CLEAR" });
  const stock = teapot.filter({ hasText: "Portland Studio" });
  assert.equal(
    await stock.locator('[data-label="Available"]').innerText(),
    "1",
  );
  assert.equal(
    await stock.locator('[data-label="Backordered"]').innerText(),
    "2",
  );
  assert.equal(await page.getByRole("link", { name: "Settings" }).count(), 0);
  await page.goto(url + "/?restricted#Products");
  assert.equal(await teapot.locator('[data-label="Available"]').innerText(), "1");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
