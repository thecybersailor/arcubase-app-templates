import assert from "node:assert/strict";
import { chromium } from "playwright";
import {
  ERP_URL,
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
  navigate,
  close,
  open,
  sheetNumber,
} from "./browser.mjs";

const unavailable = "记录不可用或无权访问";

async function access(browser) {
  for (const username of ["unbound", "inactive"]) {
    const page = await login(browser, username);
    await click(page, "退出登录");
    await page.locator("input[autocomplete=username]").waitFor();
    await page.context().close();
  }
  const first = await login(browser, "sales", "许宁", "销售订单");
  const own = first.locator("tbody a").last();
  const href = await own.getAttribute("href");
  const no = await own.innerText();
  await own.focus();
  await first.keyboard.press("Enter");
  await sheetNumber(first, /^SO\d+$/);
  await first.reload();
  assert.equal(await sheetNumber(first, /^SO\d+$/), no);
  await close(first);
  const second = await login(browser, "sales2", "陈雨", "销售订单");
  await fill(second, "搜索", no);
  await text(second, "没有匹配的记录");
  assert.equal(await button(second, "清空筛选").count(), 1);
  await click(second, "清空筛选");
  await records(second, 0);
  await second.goto(new URL(href, ERP_URL).href);
  await text(second, unavailable);
  assert.equal(await second.getByText(no).count(), 0);
  await click(second, "返回工作区");
  await navigate(second, "商品目录");
  await link(second, "台灯").waitFor();
  assert.equal(await button(second, "新建商品").count(), 0);
  assert.equal(await link(second, "仓库作业").count(), 0);
  const tab = await first.context().newPage();
  await tab.goto(ERP_URL);
  await link(tab, no).waitFor();
  await click(first, "用户菜单，许宁");
  await first.getByRole("menuitem", { name: "退出登录" }).click();
  for (const page of [first, tab]) {
    await page.locator("input[autocomplete=username]").waitFor();
    assert.equal(await page.locator("header.top, table").count(), 0);
  }
  await first.context().close();
  await second.context().close();
  console.log(
    "PASS: unbound and inactive users, cross-owner deep link, reload and cross-tab sign-out.",
  );
}

async function catalog(browser) {
  const page = await login(browser, "warehouse", "沈知远", "仓库作业");
  await text(page, "全仓作业统计 · 筛选仅影响下方列表");
  await records(page, 6);
  await fill(page, "搜索", "no-matching-operation");
  await records(page, 0);
  await text(page.locator(".metric").first(), "6");
  await click(page, "清空筛选");
  await navigate(page, "商品目录");
  await click(page, "新建商品");
  await click(panel(page), "取消");
  await click(page, "新建商品");
  const name = "检验灯座-" + crypto.randomUUID().slice(0, 8);
  await fill(panel(page), "商品名称", name);
  const variants = panel(page).getByPlaceholder("如 黑色，白色");
  await variants.fill("白色，白色");
  await click(panel(page), "保存商品");
  await text(panel(page), "商品规格重复");
  await variants.fill("");
  await click(panel(page), "保存商品");
  await text(panel(page), "商品规格 · 1 个 SKU");
  const code = await panel(page)
    .getByText(/^SKU\d+$/)
    .innerText();
  await close(page);
  await fill(page, "搜索", code);
  await records(page, 1);
  await open(page, name);
  await page.goBack();
  await panel(page).waitFor({ state: "detached" });
  assert.equal(await field(page, "搜索").inputValue(), code);
  await choose(page, "筛选", "服务");
  await text(page, "没有匹配的记录");
  await click(page.locator(".tools"), "清空筛选");
  await link(page, "台灯").waitFor();
  await navigate(page, "库存结存");
  await fill(page, "搜索", code);
  await records(page, 2);
  await choose(page, "筛选", "甲仓");
  await records(page, 1);
  await text(rows(page), "0 件");
  await page.context().close();
  console.log(
    "PASS: duplicate specifications, default SKU, keyboard navigation and warehouse filters.",
  );
}

async function overdraw(browser) {
  const sales = await login(browser, "sales", "许宁", "销售订单");
  const warehouse = await login(browser, "warehouse", "沈知远", "仓库作业");
  await navigate(warehouse, "库存盘点");
  await fill(warehouse, "搜索", "LAMP-BK");
  await records(warehouse, 2);
  const actual = field(warehouse, "实盘 甲仓 LAMP-BK A");
  const row = rows(warehouse).filter({ hasText: "甲仓" });
  await text(row, "3 件");
  await click(row, "补录批次");
  const extra = rows(warehouse).filter({
    has: field(warehouse, "实盘 甲仓 LAMP-BK"),
  });
  await fill(extra, "盘点批次", "A");
  await text(extra, "该追踪号已存在，请在原行盘点");
  await fill(extra, "盘点批次", "B");
  await fill(extra, "实盘 甲仓 LAMP-BK", 2);
  await click(extra, "应用");
  await text(dialog(warehouse, "应用盘点差异"), "在手 0 实盘 2 差异 2");
  await click(dialog(warehouse, "应用盘点差异"), "取消");
  await click(extra, "清除");
  await actual.fill("2");
  await click(row, "应用");
  await click(dialog(warehouse, "应用盘点差异"), "取消");
  assert.equal(await actual.inputValue(), "2");
  await click(sales, "新建报价");
  const sheet = panel(sales);
  await choose(sheet, "往来方", "松石设计事务所");
  await choose(sheet, "仓库", "甲仓");
  await choose(sheet, "商品规格", sku);
  await fill(sheet, "数量", 2);
  await click(sheet, "添加商品行");
  const secondLine = sheet.locator("section").filter({ hasText: "商品行 2" });
  await choose(secondLine, "商品规格", sku);
  await fill(secondLine, "数量", 2);
  await text(secondLine, "本行可预占 1 件");
  await text(secondLine, "库存不足 · 缺 1 件，仍可确认");
  await secondLine.getByTitle("移除商品行").click();
  await fill(sheet, "数量", 4);
  await fill(sheet, "单价", 450);
  await text(sheet, "库存不足 · 缺 1 件，仍可确认");
  await click(sheet, "保存报价");
  const no = await sheetNumber(sales, /^SO\d+$/);
  await click(sheet, "确认销售");
  await text(sheet, "已确认");
  const dispatch = await login(browser, "warehouse", "沈知远", "仓库作业");
  const job = rows(dispatch).filter({
    has: dispatch.getByText(no, { exact: true }),
  });
  await job.getByRole("link").click();
  await text(panel(dispatch), "预占 3");
  await fill(panel(dispatch), "实际数量", 4);
  await panel(dispatch)
    .getByText(/实发超过在手量.*结存为 -1 件/)
    .waitFor();
  await click(panel(dispatch), "验证发货");
  await text(panel(dispatch), "完成 4 件");
  await text(sheet, "净已发 4 件");
  await button(row, "采用最新底数").waitFor();
  assert.equal(await actual.inputValue(), "2");
  await click(row, "采用最新底数");
  await click(row, "应用");
  await text(dialog(warehouse, "应用盘点差异"), "在手 -1 实盘 2 差异 3");
  await click(dialog(warehouse, "应用盘点差异"), "取消");
  await navigate(warehouse, "库存结存");
  await fill(warehouse, "搜索", "LAMP-BK");
  await records(warehouse, 2);
  await text(rows(warehouse).filter({ hasText: "甲仓" }), "-1 件");
  console.log(
    "PASS: negative stock warning, shipment and stale count draft review.",
  );
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  await access(browser);
  await catalog(browser);
  await overdraw(browser);
} finally {
  await browser.close();
}
assert.deepEqual(errors, []);
console.log("PASS: no console errors or page exceptions.");
