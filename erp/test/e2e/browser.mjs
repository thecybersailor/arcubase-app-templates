import assert from "node:assert/strict";
const { ERP_URL, ERP_PASSWORD } = process.env;
assert(
  ERP_URL && ERP_PASSWORD,
  "Set ERP_URL and ERP_PASSWORD before running the journey.",
);

const sku = "台灯 · 黑色 · LAMP-BK";
const errors = [];
const button = (root, name) => root.getByRole("button", { name, exact: true });
const click = (root, name) => button(root, name).click();
const link = (root, name) => root.getByRole("link", { name, exact: true });
const field = (root, name) => root.getByLabel(name, { exact: true });
const fill = (root, name, value) => field(root, name).fill(String(value));
const choose = (root, name, label) => field(root, name).selectOption({ label });
const text = (root, value) => root.getByText(value, { exact: true }).waitFor();
const panel = (page) => page.locator(".panel");
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const title = (page, name) =>
  page.getByRole("heading", { name, exact: true, level: 1 }).waitFor();
const records = (page, n) => text(page, "共 " + n + " 条记录");
const rows = (page) => page.locator("tbody tr");

async function login(browser, username, member, home, mobile = false) {
  const context = await browser.newContext({
    ...(process.env.ERP_LOCAL_HTTPS === "1"
      ? { ignoreHTTPSErrors: true, permissions: ["local-network-access"] }
      : {}),
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    locale: "zh-CN",
    reducedMotion: "reduce",
  });
  context.on("page", (page) => {
    page.setDefaultTimeout(15000);
    page.on("console", (message) => {
      if (message.type() === "error")
        errors.push(
          username + " console.error at line " + message.location().lineNumber,
        );
    });
    page.on("pageerror", (error) =>
      errors.push(username + " pageerror " + error.name),
    );
    page.on("crash", () => errors.push(username + " page crashed"));
  });
  const page = await context.newPage();
  await page.goto(ERP_URL, { waitUntil: "domcontentloaded" });
  await page.locator('input[autocomplete="username"]').fill(username);
  const password = page.locator('input[autocomplete="current-password"]');
  await password.waitFor();
  await password
    .fill(ERP_PASSWORD)
    .catch(() => assert.fail("Could not fill the password for " + username));
  await page.locator('form button[type="submit"]').click();
  if (!member) {
    await text(
      page,
      "当前账号未绑定有效组织成员或没有可用岗位，请联系管理员。",
    );
    assert.equal(await page.locator("header.top, table").count(), 0);
    return page;
  }
  await title(page, home);
  const header = page.locator("header.top");
  assert.equal(await header.getByText(member, { exact: true }).count(), 0);
  assert.equal(await button(header, "退出登录").count(), 0);
  if (mobile) await click(page, "切换导航");
  const account = button(page, "用户菜单，" + member);
  await account.click();
  await page.getByRole("menuitem", { name: "退出登录" }).waitFor();
  await page.keyboard.press("Escape");
  if (mobile) {
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  }
  assert.deepEqual(errors, []);
  return page;
}

async function shot(page, name) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  assert.deepEqual(errors, []);
  await page.screenshot({
    path: "/tmp/erp-delivery-shots/" + name + ".png",
    animations: "disabled",
    caret: "hide",
  });
}

async function navigate(page, name) {
  await link(page, name).click();
  await title(page, name);
}

async function close(page) {
  await page.keyboard.press("Escape");
  await panel(page).waitFor({ state: "detached" });
}

async function open(page, no) {
  await link(page, no).click();
  await text(panel(page).locator('[data-slot="sheet-header"]'), no);
}

async function sheetNumber(page, pattern) {
  const number = panel(page)
    .locator('[data-slot="sheet-title"]')
    .filter({ hasText: pattern });
  await number.waitFor();
  return (await number.innerText()).trim();
}
export {
  sku,
  errors,
  button,
  click,
  link,
  field,
  fill,
  choose,
  text,
  panel,
  dialog,
  title,
  records,
  rows,
  login,
  shot,
  navigate,
  close,
  open,
  sheetNumber,
  ERP_URL,
};
