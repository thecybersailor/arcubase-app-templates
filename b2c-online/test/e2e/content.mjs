import { strict as assert } from "node:assert";
import { createServer } from "vite";
import { chromium } from "playwright";
const server = await createServer({
  server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
  logLevel: "error",
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const env = server.config.env;
  assert(
    !env.VITE_ARCUBASE_URL && !env.VITE_AUTH_ISSUER && !env.VITE_AUTH_CLIENT_ID,
  );
  await server.listen();
  const address = server.httpServer.address();
  assert.equal(address.address, "0.0.0.0");
  const url = "http://127.0.0.1:" + address.port;
  const p = await browser.newPage({ locale: "en-US" });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(5200);
  const click = (name) =>
    p
      .getByRole("button", { name, exact: true })
      .or(p.getByRole("link", { name, exact: true }))
      .first()
      .click();
  const field = (name) => p.getByLabel(name, { exact: true });
  await p.goto(url + "/#Content");
  await click("Add shared content");
  await field("Content title").fill("Apparel sizes");
  await field("Content body").fill("One size");
  await click("Save");
  await p.waitForURL(/#Content$/);
  await click("Apparel sizes");
  await field("Content body").fill("S to XL");
  await click("Add translation");
  await field("Language").selectOption("zh");
  await field("Translated title").fill("Apparel measurements");
  await field("Translated content").fill("S, M, L, XL");
  await click("Save");
  await p.waitForURL(/#Content$/);
  await click("Products");
  await p
    .locator('main a[href^="#Products/"]:not([href="#Products/new"])')
    .first()
    .click();
  await click("Size guide and product sections");
  await field("Shared size guide").selectOption({ label: "Apparel sizes" });
  await field("Add shared section or guarantee").selectOption({
    label: "Apparel sizes",
  });
  await field("Show in").selectOption("guarantee");
  await click("Save");
  await p
    .getByRole("button", { name: "Save", exact: true })
    .waitFor({ state: "hidden" });
  await p.reload();
  await click("Size guide and product sections");
  assert.equal(
    await field("Shared size guide").locator("option:checked").innerText(),
    "Apparel sizes",
  );
  assert.equal(await field("Show in").inputValue(), "guarantee");
  await click("Content");
  await click("Apparel sizes");
  assert.equal(await field("Content body").inputValue(), "S to XL");
  assert.equal(await field("Translated content").inputValue(), "S, M, L, XL");
  assert.equal(
    await p.getByRole("button", { name: "Delete", exact: true }).isEnabled(),
    false,
  );
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Content reuse, persistence, mobile layout and delete guard passed",
  );
} finally {
  await browser.close();
  await server.close();
}
