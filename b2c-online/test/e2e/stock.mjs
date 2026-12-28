import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";

test("merchant stock and fulfillment", async (t) => {
  const server = await createServer({
    server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
    logLevel: "error",
  });
  t.after(() => server.close());
  const env = server.config.env;
  assert.ok(
    !env.VITE_ARCUBASE_URL && !env.VITE_AUTH_CLIENT_ID && !env.VITE_AUTH_ISSUER,
    "The merchant test requires an unconfigured development store.",
  );
  await server.listen();
  const { address, port } = server.httpServer.address();
  assert.equal(address, "0.0.0.0");
  const url = "http://127.0.0.1:" + port;
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US" });
  page.setDefaultTimeout(5000);
  const { createTestEnv } = await server.ssrLoadModule("/test/harness.ts");
  const { call, db, rows } = createTestEnv();
  const manage = (method, args) => call("manager", "admin." + method, args);
  await call("admin", "admin.initialize", {
    identity: "manager",
    name: "Store",
    currency: "USD",
  });
  const locationId = await manage("createLocation", {
    code: "A",
    name: "Depot",
  });
  const add = async (sku, rules, onHand = 6n) => {
    const item = await manage("createProduct", {
      title: sku,
      sku,
      priceMinor: 100n,
      locationId,
      onHand,
    });
    await db.patch("productVariants", item.variantId, { rules });
    return item;
  };
  const part = await add("Part", { bundle: [] });
  const kit = await add("Kit", {
    bundle: [{ variantId: part.variantId, quantity: 2n }],
  });
  const gift = await add("Gift", { tracked: false });
  const preorder = await add("Preorder", { allowBackorder: true }, 0n);
  const hidden = await add("Hidden");
  await db.patch("products", hidden.productId, {
    details: { channels: [{ name: "online", published: false }] },
  });
  const disabled = await add("Disabled");
  await db.patch("productVariants", disabled.variantId, { active: false });
  const shirt = await manage("saveProduct", {
    title: "Shirt",
    status: "active",
    description: "",
    collectionIds: [],
    options: [{ name: "Size", values: ["S", "M"] }],
    variants: [
      {
        sku: "Shirt-S",
        priceMinor: 100n,
        active: true,
        selectedOptions: [{ name: "Size", value: "S" }],
      },
    ],
  });
  let actor = "manager";
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== url) return route.abort();
    if (request.url() !== url + "/__demo") return route.continue();
    const { method, args } = JSON.parse(request.postData(), (_, v) =>
      v?.$bigint ? BigInt(v.$bigint) : v,
    );
    const result = await call(actor, method, args).then(
      (value) => ({ value }),
      (error) => ({ error: error.message }),
    );
    await route.fulfill({
      body: JSON.stringify(result, (_, v) =>
        typeof v === "bigint" ? { $bigint: String(v) } : v,
      ),
    });
  });
  const visit = async (path) => {
    await page.goto(url + "/#" + path);
    await page.getByText("Local demo", { exact: true }).waitFor();
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const row = (hasText) => page.locator("tbody tr").filter({ hasText });
  await t.test(
    "inventory shows component-based availability and only useful actions",
    async () => {
      await visit("Inventory");
      assert.deepEqual(
        (await row("Part").locator("td").allTextContents()).slice(5, 7),
        ["6", "6"],
      );
      assert.equal(await row("Kit").locator("td").nth(5).textContent(), "3");
      for (const name of ["Kit", "Gift"])
        assert.equal(
          await row(name).getByRole("button", { name: "Adjust" }).count(),
          0,
        );
      await visit("Products/" + kit.productId);
      await page.getByText("Based on component stock").first().waitFor();
      assert.equal(await button("Adjust").count(), 0);
      await button("Edit variant matrix").click();
      assert.equal(await field("On hand · Depot").count(), 0);
    },
  );
  await t.test(
    "online store includes products with no active variants",
    async () => {
      await visit("Online%20Store");
      await row("Part").waitFor();
      await row("Disabled").getByText("No active variants").waitFor();
      assert.equal(await row("Hidden").count(), 0);
    },
  );
  await t.test("content gallery is labeled as images", async () => {
    await visit("Content");
    await page.getByText("No product images").waitFor();
    assert.equal(
      await page.getByRole("heading", { name: "Product images" }).count(),
      1,
    );
  });
  await t.test(
    "new variant draft survives editing and saving product fields",
    async () => {
      await visit("Products/" + shirt.productId);
      await button("Add variant").click();
      await field("Variant SKU").fill("Shirt-M");
      for (const action of ["Discard", "Save"]) {
        await field("Product title").fill("Blue shirt");
        await button(action).click();
        await page.locator(".save-bar").waitFor({ state: "detached" });
        assert.equal(await field("Variant SKU").inputValue(), "Shirt-M");
      }
      await field("Variant SKU").fill("");
      await button("Edit variant matrix").click();
      await field("On hand · Depot").fill("17");
      await button("Inventory policy and bundles").click();
      await page
        .getByRole("checkbox", { name: "Track inventory", exact: true })
        .click();
      assert.equal(await field("On hand · Depot").count(), 0);
      await button("Save").click();
      await page.locator(".save-bar").waitFor({ state: "detached" });
      assert.equal(
        rows("inventoryLevels").some(
          (level) =>
            level.variantId === shirt.variantId && level.onHand === 17n,
        ),
        false,
      );
    },
  );
  await t.test(
    "shipping reflects replenishment, partial shipment and untracked returns",
    async () => {
      await page.goto("about:blank");
      const buyer = (name, args) => call("buyer", "storefront." + name, args);
      const email = "a@example.org";
      await buyer("register", { displayName: "A", email });
      const cartId = await buyer("createCart");
      for (const [item, quantity] of [
        [preorder, 3n],
        [gift, 1n],
      ])
        await buyer("setLine", { cartId, variantId: item.variantId, quantity });
      const address = {
        recipient: "A",
        phone: "555",
        countryCode: "US",
        city: "Tacoma",
        line1: "1 Pine",
      };
      const { cartVersion, confirmation } = await buyer("quote", {
        cartId,
        address,
      });
      const orderId = await buyer("checkout", {
        cartId,
        address,
        email,
        cartVersion,
        confirmation,
        checkoutKey: "buy",
      });
      await call("buyer", "payments.pay", {
        orderId,
        walletMinor: 0n,
        requestKey: "pay",
      });
      const tx = rows("orderTransactions")[0];
      await call("manager", "payments.resolve", {
        kind: "sale",
        provider: "manual",
        operationKey: tx.requestKey,
        amountMinor: tx.amountMinor,
        currency: "USD",
        status: "succeeded",
        externalId: "ext",
      });
      const ship = async (number) => {
        await field("Carrier").fill("Post");
        await field("Tracking number").fill(number);
        await button("Ship items").click();
        await page
          .locator(".order-shipment")
          .filter({ hasText: number })
          .waitFor();
      };
      await visit("Orders/" + orderId);
      assert.equal(
        await page.getByLabel(/PREORDER.*Quantity/).inputValue(),
        "0",
      );
      await ship("FIRST");
      assert.equal(await button("Ship items").count(), 0);
      await page.getByText("Awaiting stock").first().waitFor();
      await visit("Home");
      await page.getByText("0 ready to ship").waitFor();
      for (const onHand of [1n, 2n]) {
        await manage("setStock", {
          variantId: preorder.variantId,
          locationId,
          expectedOnHand: 0n,
          onHand,
        });
        await page.reload();
        await page.getByText("1 ready to ship").click();
        await page.locator("tbody a").first().click();
        const quantity = page.locator('[id^="shipment-quantity-"]');
        assert.equal(await quantity.inputValue(), String(onHand));
        assert.equal(await quantity.getAttribute("max"), String(onHand));
        await ship("POST-" + onHand);
        await visit("Home");
      }
      const returnId = await buyer("requestReturn", {
        orderId,
        requestKey: "r",
        lines: rows("fulfillmentLines")
          .slice(0, 2)
          .map((f) => ({
            fulfillmentLineId: f._id,
            quantity: 1n,
            reason: "Size",
          })),
      });
      await manage("reviewReturn", { returnId, approved: true });
      await visit("Returns");
      await page.reload();
      const fields = page.locator('[id^="restock-"]');
      assert.equal(await fields.first().getAttribute("max"), "0");
      assert.equal(await fields.first().isEditable(), false);
      await fields.nth(1).fill("1");
      await button("Receive return").click();
      await button("Receive return").waitFor({ state: "detached" });
      assert.deepEqual(
        rows("returnLines").map((x) => x.restockedQuantity),
        [0n, 1n],
      );
    },
  );
  await t.test("fulfillment staff see no inferred channel status", async () => {
    await manage("setStaff", {
      identity: "picker",
      role: "fulfillment",
      active: true,
    });
    actor = "picker";
    await visit("Products/" + hidden.productId);
    await page.reload();
    await page.getByText("Local demo", { exact: true }).waitFor();
    await page.getByText("HIDDEN", { exact: true }).first().waitFor();
    assert.equal(
      await page
        .getByText(/appear in the online store|Hidden from the online store/)
        .count(),
      0,
    );
  });
});
