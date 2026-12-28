import assert from "node:assert/strict";

export async function checkNavigation(page, url) {
  const visit = async (hash) => {
    await page.goto(new URL("/#" + hash, url).href);
    await page.waitForFunction(
      (name) => document.querySelector("h1")?.textContent.trim() === name,
      hash,
    );
  };
  const first = (kind) =>
    page.locator('main a[href^="#' + kind + '/"]:not([href$="/new"])').first();
  const heading = () => page.locator("main h1").first();
  const detail = async (kind, expected) => {
    await page.waitForURL(new RegExp("#" + kind + "/[^/?]+"));
    await heading().filter({ hasText: expected }).waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
  };
  await page.getByLabel("Date range").selectOption("30");
  await page.waitForURL(/#Home\?days=30$/);
  for (const [kind, label, value] of [
    ["Products", "Search products", "CLK-151"],
    ["Orders", "Search orders", "#1045"],
  ]) {
    await visit(kind);
    const links = page.locator('tbody a[href^="#' + kind + '/"]');
    assert.equal(
      await links.count(),
      kind === "Orders" ? 14 : 16,
      "Every record should have a link",
    );
    const selectRow = page.locator("tbody").getByRole("checkbox");
    assert.equal(await selectRow.count(), await links.count());
    const all = page.getByRole("checkbox", { name: "Select all results" });
    await selectRow.first().check();
    assert.equal(await all.getAttribute("aria-checked"), "mixed");
    await all.click();
    assert.equal(await all.getAttribute("aria-checked"), "true");
    assert.equal(
      await page.locator("tbody [role=checkbox][aria-checked=true]").count(),
      await links.count(),
    );
    await all.press("Space");
    assert.equal(await all.getAttribute("aria-checked"), "false");
    await selectRow.first().check();
    await page.getByRole("button", { name: "Show selected" }).click();
    assert.equal(await links.count(), 1);
    await page.getByRole("button", { name: "Clear selection" }).click();
    const hrefs = await links.evaluateAll((nodes) => nodes.map((n) => n.href));
    assert.equal(new Set(hrefs).size, hrefs.length);
    const names = await links.evaluateAll((nodes) =>
      nodes.map((n) => n.innerText.split("\n")[0].trim()),
    );
    for (const [i, href] of hrefs.entries()) {
      await page.goto(href);
      await detail(kind, names[i]);
      await page.reload();
      await detail(kind, names[i]);
      assert.equal(page.url(), href);
    }
    await visit(kind);
    const view = kind === "Products" ? "Active" : "Ready to ship";
    await page.getByRole("button", { name: view, exact: true }).click();
    await page.getByLabel(label, { exact: true }).fill(value);
    await first(kind).click();
    await detail(kind, value);
    const address = page.url();
    await page.reload();
    await detail(kind, value);
    const copy = await page.context().newPage();
    await copy.goto(address);
    await copy
      .locator("main h1")
      .filter({ hasText: value })
      .waitFor({ timeout: 5000 });
    await copy.close();
    await page.goBack();
    await page.getByLabel(label, { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel(label, { exact: true }).inputValue(),
      value,
    );
    assert.equal(
      await page
        .getByRole("button", { name: view, exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.goForward();
    await detail(kind, value);
    await page.goto(new URL("/#" + kind + "/missing-record", url).href);
    await page
      .locator("main")
      .getByText(/not found|unavailable|not available|couldn.t find/i)
      .first()
      .waitFor();
  }
  await visit("Orders");
  const sort = page
    .locator("th")
    .filter({ hasText: "Total" })
    .locator("button");
  await sort.click();
  const totals = await page
    .locator("tbody tr")
    .evaluateAll((rows) =>
      rows.map((r) =>
        Number(r.innerText.match(/¥([\d,.]+)/)[1].replaceAll(",", "")),
      ),
    );
  assert.deepEqual(
    totals,
    [...totals].sort((a, b) => a - b),
  );
  await visit("Home");
  await page
    .getByText(/3 ready to ship/i)
    .first()
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll("tbody tr").length === 3,
  );
  await visit("Support");
  await page
    .getByText("Update delivery instructions", { exact: true })
    .first()
    .click();
  await page
    .getByLabel("Reply", { exact: true })
    .fill("Check the delivery time");
  await page
    .locator('a[href^="#Orders/"]')
    .filter({ hasText: "#1042" })
    .last()
    .click();
  await detail("Orders", "#1042");
  await page.goBack();
  await page.getByLabel("Reply", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("Reply", { exact: true }).inputValue(),
    "Check the delivery time",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await visit("Inventory");
  for (const width of [390, 680, 768, 900, 901, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    if (width === 390)
      await page.getByRole("button", { name: "Toggle menu" }).click();
    if (width >= 768)
      await page.waitForFunction(() => !document.querySelector("main").inert);
    await page.evaluate(() => document.fonts.ready);
    const overlaps = await page.locator("tbody tr").evaluateAll(
      (rows) =>
        rows.filter((r) => {
          const product = r
            .querySelector(".catalog-link span")
            ?.getBoundingClientRect();
          const code = r
            .querySelector(".catalog-code")
            ?.getBoundingClientRect();
          return (
            product &&
            code &&
            product.right > code.left &&
            product.left < code.right &&
            product.top < code.bottom &&
            product.bottom > code.top
          );
        }).length,
    );
    assert.equal(overlaps, 0, "Product and SKU overlap at " + width);
    const overflow = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll("main .scroll, main td"),
      ]
        .filter((node) => node.scrollWidth > node.clientWidth + 2)
        .map((node) => [node.tagName, node.clientWidth, node.scrollWidth]),
    );
    assert.deepEqual(overflow, [], "Inventory overflow at " + width);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await visit("Home");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("HIBI-");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await detail("Products", "CLK-151 Ceramic Teapot");
  await visit("Home");
}
