import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";

test("merchant print previews and downloads", async (t) => {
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
  page.setDefaultTimeout(15000);
  const { value: snapshot } = await (
    await page.request.post(url + "/__demo", {
      data: { method: "admin.snapshot", args: {} },
    })
  ).json();
  const order = (number) =>
    snapshot.orders.find((o) => o.number === number)._id;
  for (const v of snapshot.productVariants) v.barcode = "000345";
  snapshot.orderLines.forEach((l) => (l.title = "陶瓷茶杯"));
  await page.route("**/__demo", (route) =>
    route.request().postDataJSON().method === "admin.snapshot"
      ? route.fulfill({ json: { value: snapshot } })
      : route.continue(),
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function preview(name, batch = false) {
    await button(name).first().click();
    const dialog = page.getByRole("dialog");
    const img = dialog.getByRole("img", { name: "PDF preview" });
    await dialog.locator('img,[role="alert"]').first().waitFor();
    assert.equal(
      await dialog.getByRole("alert").count(),
      0,
      await dialog.textContent(),
    );
    assert.ok(
      await img.evaluate(async (i) => {
        await i.decode();
        return i.naturalWidth > 100;
      }),
    );
    if (batch) {
      const before = await img.getAttribute("src");
      await button("Next page").click();
      await page.waitForFunction(
        (src) =>
          document.querySelector('[role="dialog"] img')?.src &&
          document.querySelector('[role="dialog"] img').src !== src,
        before,
      );
    }
    await dialog.locator("iframe").evaluate((frame) => {
      frame.contentWindow.print = () => (frame.dataset.printed = "true");
    });
    await button("Print").click();
    assert.equal(
      await dialog.locator("iframe").getAttribute("data-printed"),
      "true",
    );
    const download = page.waitForEvent("download");
    await button("Download PDF").click();
    const bytes = await (await download).createReadStream();
    const chunks = [];
    for await (const part of bytes) chunks.push(part);
    assert.equal(Buffer.concat(chunks).subarray(0, 5).toString(), "%PDF-");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  }
  await page.goto(url + "/#Orders/" + order("#1045"));
  await preview("Print order");
  await preview("Print pick list");
  await page.goto(url + "/#Orders/" + order("#1032"));
  await preview("Print packing slip");
  await page.goto(url + "/#Inventory");
  await preview("Print barcodes");
  for (const [path, label] of [
    ["Orders", "Print orders"],
    ["Products", "Print barcodes"],
  ]) {
    await page.goto(url + "/#" + path);
    const boxes = page.locator('tbody [role="checkbox"]');
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    await preview(label, true);
  }
  for (const variant of snapshot.productVariants) delete variant.barcode;
  await page.reload();
  await page.locator('tbody [role="checkbox"]').first().click();
  await button("Print barcodes").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "No barcodes available" })
    .waitFor();
  assert.equal(await button("Download PDF").isDisabled(), true);
  await page.evaluate(() =>
    localStorage.setItem("arcubase.b2c-online.merchant.locale", "zh-CN"),
  );
  snapshot.role = "fulfillment";
  snapshot.orderAmountItems = [];
  await page.goto(url + "/#Orders/" + order("#1045"));
  await page.reload();
  await button("打印拣货单").click();
  await page.getByRole("img", { name: "PDF 预览" }).waitFor();
  assert.ok(
    await page.evaluate(() =>
      document.fonts.check('40px "Noto Sans SC"', "陶瓷茶杯"),
    ),
  );
  await page.keyboard.press("Escape");
  assert.equal(await button("打印订单").count(), 0);
});
