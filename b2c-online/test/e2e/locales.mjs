import assert from "node:assert/strict";

async function switchLanguage(page, label, current, next) {
  const user = page.locator("button.ws-user:visible");
  await user.waitFor();
  assert.equal(
    await page.getByRole("button", { name: label, exact: true }).count(),
    0,
  );
  await user.click();
  const option = (name) =>
    page.getByRole("menuitemradio", { name, exact: true });
  assert.equal(await option(current).getAttribute("aria-checked"), "true");
  assert.equal(await option(next).getAttribute("aria-checked"), "false");
  await option(next).click();
}

export async function checkLanguages(page, url) {
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 3000 });
  const visit = (hash) => page.goto(new URL("/#" + hash, url).href);
  const heading = (text) =>
    page.getByRole("heading", { name: text, exact: true }).first().waitFor();
  await visit("Products?status=active&q=CAST&sort=Price");
  const address = page.url();
  await switchLanguage(page, "Change language", "English", "简体中文");
  await heading("商品");
  assert.equal(page.url(), address);
  await page.reload();
  await heading("商品");
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
  assert.equal(
    await page.getByLabel("搜索商品", { exact: true }).inputValue(),
    "CAST",
  );
  assert.equal(
    await page
      .getByRole("button", { name: "在售", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  await page.locator('tbody a[href^="#Products/"]').first().click();
  await heading("CAST Glass Teapot with Strainer");
  await page.getByLabel("价格", { exact: true }).fill("37.80");
  const product = page.url();
  await switchLanguage(page, "切换语言", "简体中文", "English");
  assert.equal(page.url(), product);
  assert.equal(
    await page.getByLabel("Price", { exact: true }).inputValue(),
    "37.80",
  );
  await switchLanguage(page, "Change language", "English", "简体中文");
  await page.getByLabel("价格", { exact: true }).fill("1.234");
  await click("保存");
  await page.getByText("金额最多保留两位小数。", { exact: true }).waitFor();
  await click("放弃更改");
  await visit("Discounts");
  await page.locator("tbody tr").filter({ hasText: "HIBI10" }).getByText("生效中", { exact: true }).waitFor();
  await page.getByLabel("搜索店铺", { exact: true }).fill("订单");
  await page.locator('.search-results a[href="#Orders"]').click();
  await heading("订单");
  await page.locator('tbody a[href^="#Orders/"]').first().click();
  await page.locator(".detail-header").waitFor();
  const order = page.url();
  assert.match(await page.locator("main").innerText(), /\d+月\d+日/);
  assert.match(await page.locator("main").innerText(), /待发货/);
  assert.match(await page.locator("main").innerText(), /189\.00/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".mobile-nav button").first().click();
  await switchLanguage(page, "切换语言", "简体中文", "English");
  assert.equal(page.url(), order);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await page.locator(".detail-header").waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "en-US");
  await visit("Home");
  await heading("Home");
}
