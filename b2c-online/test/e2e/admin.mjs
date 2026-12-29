import { checkFeedback } from "./feedback.mjs";
import { checkLanguages } from "./locales.mjs";
import { checkNavigation } from "./navigation.mjs";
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

  const context = await browser.newContext({
    locale: "en-US",
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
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
    page
      .getByRole("button", { name, exact: true })
      .or(page.getByRole("link", { name, exact: true }))
      .first()
      .click();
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
  await checkFeedback(page, url);
  await page.goto(url);
  await page.getByText("Local demo", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "Home" }).waitFor();
  await page.waitForFunction(
    () =>
      document.images.length >= 4 &&
      Array.from(document.images).every((img) => img.naturalWidth > 0),
  );
  await shot("overview");
  await checkLanguages(page, url);
  await checkNavigation(page, url);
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
  assert.equal(
    await page
      .getByLabel("Product title", { exact: true })
      .getAttribute("data-slot"),
    "input",
  );
  await fill("SKU", "OAK-" + Date.now());
  await fill("Price", "39.90");
  await fill("On hand", "9");
  await page.getByText("Product options", { exact: true }).click();
  await fill("Option name", "Finish");
  await fill("Option values", "Oak, Walnut");
  await page.getByLabel("Initial variant").selectOption("Oak");
  await click("Save");
  await page.getByText(title).first().waitFor();
  await page
    .locator("main h1")
    .getByText(title, { exact: true })
    .or(page.locator("main h1").filter({ hasText: title }))
    .first()
    .waitFor();
  await click("Back");
  await page.waitForURL(/#Products$/, { timeout: 3000 });
  await page.goForward();
  await page.locator("main h1").filter({ hasText: title }).waitFor();
  const status = page.getByRole("combobox", { name: "Status", exact: true });
  assert.equal(await status.getAttribute("data-slot"), "native-select");
  await status.selectOption("draft");
  await click("Discard");
  assert.equal(await status.inputValue(), "active");
  await page.getByText("Add variant", { exact: true }).click();
  await fill("Variant SKU", "TEMP");
  await fill("Variant SKU", "");
  await page.getByLabel("Finish", { exact: true }).selectOption("Walnut");
  await page.getByLabel("Finish", { exact: true }).selectOption("Oak");
  await click("Settings");
  await page
    .getByRole("heading", { name: "Store details" })
    .waitFor({ timeout: 3000 });
  await page.goBack();
  await page.getByText("Add variant", { exact: true }).click();
  await fill("Variant SKU", "WAL-" + Date.now());
  await fill("Variant price", "42.50");
  await page.getByLabel("Finish", { exact: true }).selectOption("Walnut");
  await click("Create variant");
  await page
    .getByText(/Finish: Walnut/)
    .first()
    .waitFor();
  const productUrl = page.url();
  await click("Settings");
  await page.waitForURL(/#Settings$/);
  await page.goBack();
  await page.waitForURL(productUrl);
  await fill("Price", "44.50");
  const leaveDialog = page.getByRole("alertdialog", {
    name: "Discard unsaved changes?",
  });
  await page.getByRole("link", { name: "Orders", exact: true }).first().click();
  await leaveDialog.waitFor({ timeout: 2500 });
  await leaveDialog.getByRole("button", { name: "Keep editing" }).click();
  await page.waitForURL(productUrl);
  await page.goForward();
  await leaveDialog.waitFor();
  await leaveDialog.getByRole("button", { name: "Keep editing" }).click();
  await page.waitForURL(productUrl);
  await page.goBack();
  await leaveDialog.waitFor();
  await page.keyboard.press("Escape");
  await page.waitForURL(productUrl);
  assert.equal(
    await page.getByLabel("Price", { exact: true }).inputValue(),
    "44.50",
  );
  for (const width of [320, 390, 768, 1024, 1512]) {
    await page.setViewportSize({ width, height: 844 });
    const bar = await page.locator(".save-bar").boundingBox();
    assert.ok(
      bar.height < 56 && bar.x >= 0 && bar.x + bar.width <= width,
      "Save controls should fit on one line at " + width,
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await click("Discard");
  await page.goForward();
  await page.waitForURL(/#Settings$/, { timeout: 2200 });
  await page.goBack();
  await page.waitForURL(productUrl);
  assert.equal(
    await page.getByLabel("Price", { exact: true }).inputValue(),
    "42.50",
  );
  await fill("Price", "44.50");
  await click("Save");
  await page.locator(".save-bar").waitFor({ state: "detached" });
  await page.reload();
  assert.equal(
    await page.getByLabel("Price", { exact: true }).inputValue(),
    "44.50",
  );
  await fill("Price", "48.00");
  await click("Products");
  await leaveDialog
    .getByRole("button", { name: "Discard", exact: true })
    .click();
  await fill("Search products", title);
  assert.equal(await page.locator("tbody tr").count(), 1);
  await fill("Search products", "WAL-");
  await page.locator('tbody a[href^="#Products/"]').first().click();
  await page.waitForURL(productUrl);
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
    .locator('a[href^="#Orders/"]')
    .first()
    .click();
  await shot("order");
  await fill("Carrier", "UPS");
  const tracking = "TRACK-" + Date.now();
  await fill("Tracking number", tracking);
  await click("Ship items");
  await page.getByText(tracking, { exact: false }).first().waitFor();
  await page
    .locator(".order-shipment")
    .getByText(/1 × HIBI-/)
    .waitFor();
  await click("Back");
  await click("Orders");
  await click("Returns");
  await click("Approve return");
  await page.getByLabel("Restock").first().fill("1");
  await click("Receive return");
  await page.getByText("received", { exact: true }).first().waitFor();
  await page
    .locator("tbody tr")
    .filter({ hasText: "received" })
    .first()
    .locator('a[href^="#Orders/"]')
    .first()
    .click();
  await page
    .locator(".disclosure-trigger")
    .filter({ hasText: "Refund HIBI-" })
    .first()
    .click();
  await page.getByRole("checkbox", { name: /^Refund HIBI-/ }).first().check();
  await page.getByLabel("Returned items").first().selectOption({ index: 1 });
  await fill("Refund reason", "Returned in good condition");
  await click("Issue refund");
  await page.getByText(/Returned in good condition ·/).waitFor();
  await click("Back");
  await click("Finance");
  async function reconcile(status) {
    await page
      .locator("tbody tr")
      .filter({ hasText: "refund" })
      .filter({ hasText: "pending" })
      .first()
      .locator(".disclosure-trigger")
      .filter({ hasText: "Reconcile" })
      .click();
    await fill("External receipt ID", "receipt-" + Date.now());
    await page
      .getByRole("combobox", { name: "Result" })
      .filter({ visible: true })
      .first()
      .selectOption(status);
    await click("Record result");
    const verification = page
      .getByRole("checkbox", { name: "I verified the receipt and amount" })
      .first();
    assert.equal(await verification.isChecked(), false);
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
  await click("Orders");
  await click("Returns");
  await page
    .locator("tbody tr")
    .filter({ hasText: "received" })
    .first()
    .locator('a[href^="#Orders/"]')
    .first()
    .click();
  await page.getByRole("button", { name: "Void refund" }).waitFor();
  await click("Retry refund");
  await page
    .getByText(/refund · manual/)
    .last()
    .waitFor();
  await click("Back");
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
  const customerDialog = page.getByRole("dialog", { name: "Customer details" });
  await customerDialog.waitFor();
  await page.mouse.click(5, 5);
  assert.ok(await customerDialog.isVisible());
  await page.keyboard.press("Control+k");
  assert.ok(
    await customerDialog.evaluate((el) => el.contains(document.activeElement)),
  );
  await page.keyboard.press("Escape");
  await customerDialog.waitFor({ state: "detached" });
  await page.waitForFunction(
    () =>
      document.activeElement?.textContent.includes("Maya Chen") &&
      document.activeElement.tagName === "BUTTON",
  );
  await click("Maya Chen");
  await page
    .locator(".disclosure-trigger")
    .filter({ hasText: "Freeze funds" })
    .click();
  await fill("Amount", "2.50");
  await fill("Reason", "Account review");
  await page
    .getByRole("dialog")
    .locator("button[type=submit]")
    .filter({ hasText: "Freeze funds" })
    .click();
  await page
    .locator(".disclosure-trigger")
    .filter({ hasText: "Release CN¥2.50" })
    .click();
  await page
    .getByLabel("Reason", { exact: true })
    .last()
    .fill("Review complete");
  await click("Release funds");
  await page
    .locator(".disclosure-trigger")
    .filter({ hasText: "Release CN¥2.50" })
    .waitFor({ state: "detached" });
  await click("Close");
  await click("Support");
  await click("Update delivery instructions");
  await fill("Reply", "Afternoon delivery noted.");
  await page.getByRole("checkbox", { name: "Visible to customer" }).check();
  await page.locator('[role=dialog] a[href^="#Orders/"]').first().click();
  await page.locator(".detail-header").waitFor();
  await page.goBack();
  const visibility = page.getByRole("checkbox", {
    name: "Visible to customer",
  });
  assert.equal(await visibility.isChecked(), true);
  await visibility.uncheck();
  await click("Save reply");
  await page.waitForFunction(
    () => document.querySelector("textarea[name=body]")?.value === "",
    "",
    { timeout: 3000 },
  );
  await page
    .getByText(/Internal note · Afternoon delivery noted/)
    .first()
    .waitFor();
  assert.equal(await visibility.isChecked(), false);
  await fill("Reply", "Your delivery window is confirmed.");
  await page.locator('label[for="reply-visible"]').click();
  assert.equal(await visibility.isChecked(), true);
  await click("Save reply");
  await page
    .getByText("Reply · Your delivery window is confirmed.", { exact: true })
    .waitFor();
  assert.equal(await visibility.isChecked(), false);
  await click("Close");
  await click("Products");
  await click("Collections");
  await click("Add collection");
  await fill("Title", "Office essentials");
  await page.getByRole("checkbox", { name: "CLK-151 Ceramic Teapot" }).check();
  await click("Create collection");
  await page.getByText("Office essentials", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Office essentials" }).click();
  await page
    .locator("main h1")
    .filter({ hasText: "Office essentials" })
    .waitFor();
  await click("Discounts");
  await click("Add discount");
  await fill("Discount code", "SUMMER25");
  await fill("Percentage (%)", "25");
  await click("Create discount");
  await page.getByText("SUMMER25", { exact: true }).waitFor();
  await page.getByRole("link", { name: "SUMMER25" }).click();
  await page.locator("main h1").filter({ hasText: "SUMMER25" }).waitFor();
  for (const name of ["Content", "Analytics", "Online Store", "Settings"]) {
    await click(name);
    await page.getByRole("heading", { name, exact: true }).waitFor();
  }
  await fill("Store name", "hibi Test");
  await click("Save settings");
  await page
    .locator(".identity")
    .filter({ hasText: "hibi Test" })
    .waitFor();
  await fill("Search store", "CLK-151");
  await page
    .getByRole("link", { name: /CLK-151 Ceramic Teapot/ })
    .first()
    .click();
  await page
    .locator("main h1")
    .filter({ hasText: "CLK-151 Ceramic Teapot" })
    .waitFor();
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
  assert.equal(await page.getByRole("link", { name: "Customers" }).count(), 0);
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
  await page.locator('tbody a[href^="#Products/"]').first().click();
  await page.locator(".detail-header").waitFor();
  assert.equal(await page.getByLabel("Price", { exact: true }).count(), 0);
  await page.goto(new URL("/?role-test#Products/new", url).href);
  await page.getByRole("heading", { name: "Page unavailable" }).waitFor();
  await click("Orders");
  await page.locator('tbody a[href^="#Orders/"]').first().click();
  await page.locator(".detail-header").waitFor();
  assert.equal(
    await page.getByRole("heading", { name: /Payment|Refunds/ }).count(),
    0,
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server?.close();
}
