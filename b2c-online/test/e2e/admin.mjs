import { createServer } from "vite";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { tmpdir } from "node:os";
import { join } from "node:path";

const browser = await chromium.launch({ channel: "chrome" });
let server;
try {
  let url = process.argv[2];
  if (!url) {
    server = await createServer({
      server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
      logLevel: "error",
    });
    const env = server.config.env;
    assert.ok(
      !env.VITE_ARCUBASE_URL &&
        !env.VITE_AUTH_CLIENT_ID &&
        !env.VITE_AUTH_ISSUER,
      "The merchant test requires an unconfigured development store.",
    );
    await server.listen();
    const address = server.httpServer.address();
    assert.equal(address.address, "0.0.0.0");
    url = "http://127.0.0.1:" + address.port;
  }

  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) => {
    const request = new URL(route.request().url());
    if (
      request.origin !== new URL(url).origin ||
      (route.request().method() === "POST" && request.pathname !== "/__demo")
    )
      return route.abort();
    return route.continue();
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const fill = (name, value) =>
    page
      .getByLabel(name, { exact: true })
      .filter({ visible: true })
      .first()
      .fill(value);
  const shot = (name) =>
    page.screenshot({
      path: join(tmpdir(), "merchant-" + name + ".png"),
      fullPage: name !== "mobile",
    });
  await page.goto(url);
  await page.getByText("Local demo", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "Home" }).waitFor();
  await page.waitForFunction(
    () =>
      document.images.length >= 4 &&
      Array.from(document.images).every((img) => img.naturalWidth > 0),
  );
  await shot("overview");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("mobile");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await click("Products");
  await click("Add product");
  const title = "Oak shelf " + Date.now();
  await fill("Product title", title);
  await fill("SKU", "OAK-" + Date.now());
  await fill("Price", "39.90");
  await fill("On hand", "9");
  await page.getByText("Product options", { exact: true }).click();
  await fill("Option name", "Finish");
  await fill("Option values", "Oak, Walnut");
  await page.getByLabel("Initial variant").selectOption("Oak");
  await click("Create product");
  await page.getByText(title).first().waitFor();
  await page.getByRole("button", { name: title }).first().click();
  await fill("Variant SKU", "WAL-" + Date.now());
  await fill("Variant price", "42.50");
  await page.getByLabel("Finish").selectOption("Walnut");
  await click("Add variant");
  await page
    .getByText(/Finish: Walnut/)
    .first()
    .waitFor();
  await click("Close");
  await click("Inventory");
  await fill("Search inventory", title);
  await click("Adjust");
  await fill("On hand", "12");
  await click("Save stock");
  await page
    .locator("tbody tr")
    .filter({ hasText: title })
    .getByText("12", { exact: true })
    .first()
    .waitFor();
  await click("Orders");
  await page
    .locator("tbody tr")
    .filter({ hasText: "Ready to ship" })
    .first()
    .getByRole("button")
    .first()
    .click();
  await shot("order");
  await fill("Carrier", "UPS");
  const tracking = "TRACK-" + Date.now();
  await fill("Tracking number", tracking);
  await click("Ship items");
  await page.getByText(tracking, { exact: false }).first().waitFor();
  await click("Close");
  await click("Returns");
  await click("Approve return");
  await page.getByLabel("Restock").first().fill("1");
  await click("Receive return");
  await page.getByText("received", { exact: true }).first().waitFor();
  await page
    .locator("tbody tr")
    .filter({ hasText: "received" })
    .first()
    .getByRole("button")
    .first()
    .click();
  await page
    .locator("summary")
    .filter({ hasText: "Refund FS-" })
    .first()
    .click();
  await page.getByLabel("Returned items").first().selectOption({ index: 1 });
  await fill("Refund reason", "Returned in good condition");
  await click("Issue refund");
  await page.getByText(/Returned in good condition ·/).waitFor();
  await click("Close");
  await click("Finance");
  async function reconcile(status) {
    await page
      .locator("tbody tr")
      .filter({ hasText: "refund" })
      .filter({ hasText: "pending" })
      .first()
      .locator("summary")
      .click();
    await fill("External receipt ID", "receipt-" + Date.now());
    await page
      .getByRole("combobox", { name: "Result" })
      .filter({ visible: true })
      .first()
      .selectOption(status);
    await page
      .getByLabel("I verified the receipt and amount")
      .filter({ visible: true })
      .first()
      .check();
    await click("Record result");
  }
  await reconcile("failed");
  await page
    .locator("tbody tr")
    .filter({ hasText: "refund" })
    .filter({ hasText: "failed" })
    .first()
    .waitFor();
  await click("Returns");
  await page
    .locator("tbody tr")
    .filter({ hasText: "received" })
    .first()
    .getByRole("button")
    .first()
    .click();
  await page.getByRole("button", { name: "Void refund" }).waitFor();
  await click("Retry refund");
  await page
    .getByText(/refund · manual/)
    .last()
    .waitFor();
  await click("Close");
  await click("Finance");
  await reconcile("succeeded");
  await page
    .locator("tbody tr")
    .filter({ hasText: "refund" })
    .filter({ hasText: "succeeded" })
    .first()
    .waitFor();
  await click("Customers");
  await click("Maya Chen");
  await page.locator("summary").filter({ hasText: "Freeze funds" }).click();
  await fill("Amount", "2.50");
  await fill("Reason", "Account review");
  await click("Freeze funds");
  await page.locator("summary").filter({ hasText: "Release $2.50" }).click();
  await page
    .getByLabel("Reason", { exact: true })
    .last()
    .fill("Review complete");
  await click("Release funds");
  await page
    .locator("summary")
    .filter({ hasText: "Release $2.50" })
    .waitFor({ state: "detached" });
  await click("Close");
  await click("Support");
  await click("Update delivery instructions");
  await fill("Reply", "Afternoon delivery noted.");
  await click("Save reply");
  await page
    .getByText(/Internal note · Afternoon delivery noted/)
    .first()
    .waitFor();
  await click("Close");
  await click("Collections");
  await click("Add collection");
  await fill("Title", "Office essentials");
  await page.getByLabel("Sora Table Lamp").check();
  await click("Create collection");
  await page.getByText("Office essentials", { exact: true }).waitFor();
  await click("Discounts");
  await click("Add discount");
  await fill("Discount code", "SUMMER25");
  await fill("Percentage (%)", "25");
  await click("Create discount");
  await page.getByText("SUMMER25", { exact: true }).waitFor();
  for (const name of ["Content", "Analytics", "Online Store", "Settings"]) {
    await click(name);
    await page.getByRole("heading", { name, exact: true }).waitFor();
  }
  await fill("Store name", "Forma Studio Test");
  await click("Save settings");
  await page.locator(".identity").getByText("Forma Studio Test").waitFor();
  await fill("Search store", "Sora");
  await page
    .getByRole("button", { name: /Sora Table Lamp/ })
    .first()
    .click();
  await page.getByRole("dialog", { name: "Product details" }).waitFor();
  await click("Close");
  // Exercise the restricted view; authorization itself is checked by the backend tests.
  await page.route("**/__demo", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.value.role = "fulfillment";
    await route.fulfill({ response, json });
  });
  await page.goto(new URL("/?role-test#Home", url).href);
  await page.getByRole("heading", { name: "Home" }).waitFor();
  assert.equal(await page.getByText("Order value", { exact: true }).count(), 0);
  assert.equal(
    await page.getByRole("button", { name: "Customers" }).count(),
    0,
  );
  await click("Orders");
  await page.getByRole("heading", { name: "Orders" }).waitFor();
  assert.equal(
    await page.getByRole("columnheader", { name: "Total" }).count(),
    0,
  );
  await click("Products");
  await page.getByRole("heading", { name: "Products" }).waitFor();
  assert.equal(
    await page.getByRole("columnheader", { name: "Price" }).count(),
    0,
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server?.close();
}
