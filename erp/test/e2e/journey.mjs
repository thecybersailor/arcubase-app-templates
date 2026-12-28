import assert from "node:assert/strict";
import { chromium } from "playwright";

import {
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
} from "./browser.mjs";

async function order(page, purchase) {
  const sheet = panel(page);
  await click(page, purchase ? "新建询价" : "新建报价");
  await choose(sheet, "往来方", purchase ? "远洲照明" : "松石设计事务所");
  await choose(sheet, "仓库", "甲仓");
  await choose(sheet, "商品规格", sku);
  await fill(sheet, "数量", purchase ? 20 : 15);
  await fill(sheet, "单价", purchase ? 300 : 450);
  if (!purchase) {
    await text(sheet, "库存不足 · 缺 15 件，仍可确认");
    await sheet.filter({ hasText: /可用 0 · 预测 0/ }).waitFor();
    await shot(page, "02-quotation");
  }
  await click(sheet, purchase ? "保存询价" : "保存报价");
  const no = await sheetNumber(page, purchase ? /^PO\d+$/ : /^SO\d+$/);
  await text(sheet, purchase ? "询价" : "报价");
  await click(sheet, purchase ? "确认采购" : "确认销售");
  if (purchase) {
    await text(sheet, "待审批");
    await text(sheet, "等待采购经理审批，尚未生成收货单。");
    assert.equal(await button(sheet, "审批通过").count(), 0);
    assert.equal(await sheet.getByText("关联作业").count(), 0);
  } else {
    await text(sheet, "已确认");
    await sheet.getByText(/^台灯 · 黑色\s*预占 0 \/ 15 件$/).waitFor();
  }
  await close(page);
  return no;
}

async function checkNet(page, no, expected) {
  await open(page, no);
  await text(panel(page), expected + " 件");
  await close(page);
}

async function stock(page, a, b, forecast) {
  await navigate(page, "库存结存");
  await fill(page, "搜索", "LAMP-BK");
  await records(page, 2);
  for (const [name, amount, projection] of [
    ["甲仓", a, forecast],
    ["乙仓", b, b],
  ]) {
    const row = rows(page).filter({ hasText: name });
    await text(row, "LAMP-BK");
    await text(row, `${amount} 件`);
    await row
      .locator('[data-title="整仓预测"]')
      .filter({ hasText: new RegExp("^" + projection + "$") })
      .waitFor();
    if (amount) await text(row, "A");
  }
  assert.equal(await rows(page).count(), 2);
  await navigate(page, "仓库作业");
}

async function operation(page, source, prefix, amount) {
  const row = rows(page).filter({
    has: page.getByText(source, { exact: true }),
  });
  await text(row, amount + " 件");
  const reference = row.getByRole("link", {
    name: new RegExp("^" + prefix + "\\d+$"),
  });
  const no = await reference.innerText();
  await open(page, no);
  await text(panel(page), "LAMP-BK");
  return no;
}

async function backorder(page, action, left) {
  const prompt = dialog(page, "处理剩余需求");
  const check = async () => {
    await click(panel(page), action);
    await text(prompt, "剩余 " + left + " 件");
  };
  await check();
  if (action === "验证收货") {
    await click(prompt, "返回修改");
    await prompt.waitFor({ state: "detached" });
    assert.equal(await field(panel(page), "实际数量").inputValue(), "12");
    assert.equal(await field(panel(page), "批次").inputValue(), "A");
    await check();
  }
  await click(prompt, "创建欠单");
  await prompt.waitFor({ state: "detached" });
  const child = panel(page).getByRole("link", { name: /^欠单 · (IN|OUT)\d+$/ });
  const no = (await child.innerText()).split(" · ")[1];
  await text(panel(page), "验证完成，已创建欠单 " + no);
  await close(page);
  return no;
}

async function finish(page, action, quantity) {
  const sheet = panel(page);
  await click(sheet, action);
  await text(sheet, "验证完成，库存与履约已更新");
  await text(sheet, "完成 " + quantity + " 件");
  await text(sheet, "A " + quantity + " 件");
  await close(page);
}

async function reserve(sheet, qty) {
  await click(sheet, "检查可用量并预占");
  await text(sheet, "已按当前可用量更新预占");
  await text(sheet, "预占 " + qty);
  assert.equal(await field(sheet, "批次").inputValue(), "A");
  assert.equal(await field(sheet, "实际数量").inputValue(), String(qty));
}

async function receiveAndShip(page, po, out) {
  const sheet = panel(page);
  const receipt = await operation(page, po, "IN", 20);
  await fill(sheet, "实际数量", 12);
  await click(sheet, "验证收货");
  await text(sheet, "第 1 行 台灯 · 黑色，请填写批号");
  await fill(sheet, "批次", "A");
  const secondIn = await backorder(page, "验证收货", 8);
  await stock(page, 12, 0, 5);
  await open(page, out);
  await reserve(sheet, 12);
  await fill(sheet, "实际数量", 10);
  const secondOut = await backorder(page, "验证发货", 5);
  await stock(page, 2, 0, 5);
  await open(page, secondOut);
  await text(sheet, "需求 5 件");
  await text(sheet, "预占 2");
  await close(page);
  await records(page, 4);
  await shot(page, "01-operations");
  await open(page, secondIn);
  await text(sheet, "需求 8 件");
  await fill(sheet, "批次", "A");
  await fill(sheet, "实际数量", 8);
  await finish(page, "验证收货", 8);
  await stock(page, 10, 0, 5);
  await open(page, secondOut);
  await reserve(sheet, 5);
  await finish(page, "验证发货", 5);
  await stock(page, 5, 0, 5);
  return [receipt, out, secondIn, secondOut];
}

async function returnGoods(page, out, sales, so) {
  const sheet = panel(page);
  await open(page, out);
  await click(sheet, "创建退货单");
  const prompt = dialog(page, "创建退货单");
  await fill(prompt, "退货数量", 11);
  await click(prompt, "生成反向单");
  await text(prompt, "超过原明细可退量，请重新核对");
  await fill(prompt, "退货数量", 2);
  await click(prompt, "生成反向单");
  await prompt.waitFor({ state: "detached" });
  const no = await sheetNumber(page, /^RMA\d+$/);
  await text(sheet, "退货单已创建，等待验证");
  await text(sheet, "A 2 件");
  await checkNet(sales, so, "净已发 15");
  await finish(page, "验证退货", 2);
  await checkNet(sales, so, "净已发 13");
  await stock(page, 7, 0, 7);
  return no;
}

async function transfer(page) {
  const sheet = panel(page);
  await click(page, "新建内部调拨");
  await choose(sheet, "来源仓库", "甲仓");
  await choose(sheet, "目标仓库", "甲仓");
  await choose(sheet, "调拨商品", sku);
  await fill(sheet, "需求量", 3);
  await click(sheet, "创建调拨单");
  await text(sheet, "请选择两个不同的仓库");
  await choose(sheet, "目标仓库", "乙仓");
  await click(sheet, "创建调拨单");
  const no = await sheetNumber(page, /^INT\d+$/);
  await text(sheet, "预占 3");
  assert.equal(await field(sheet, "批次").inputValue(), "A");
  await finish(page, "验证内部调拨", 3);
  await stock(page, 4, 3, 4);
  return no;
}

async function countStock(page) {
  await navigate(page, "库存盘点");
  await fill(page, "搜索", "LAMP-BK");
  await records(page, 2);
  const row = rows(page).filter({ hasText: "甲仓" });
  await text(row, "4 件");
  await fill(row, "实盘 甲仓 LAMP-BK A", 3);
  await text(row, "-1");
  await click(row, "应用");
  const prompt = dialog(page, "应用盘点差异");
  await text(prompt, "在手 4 实盘 3 差异 -1");
  await shot(page, "04-count");
  await click(prompt, "确认应用");
  await prompt.waitFor({ state: "detached" });
  await text(page, "台灯 · 黑色 · 已应用盘点，当前在手 3 件");
  await stock(page, 3, 3, 3);
}

async function ledger(page, numbers) {
  await navigate(page, "库存流水");
  await fill(page, "搜索", "LAMP-BK");
  await records(page, 7);
  const entries = await rows(page).evaluateAll((list) =>
    list
      .map((row) =>
        Array.from(row.cells, (cell) => cell.textContent.replace(/\s/g, "")),
      )
      .reverse(),
  );
  const moves = [
    ["供应商", "甲仓", 12],
    ["甲仓", "客户", 10],
    ["供应商", "甲仓", 8],
    ["甲仓", "客户", 5],
    ["客户", "甲仓", 2],
    ["甲仓", "乙仓", 3],
    ["甲仓", "盘点调整", 1],
  ];
  assert.equal(entries.length, moves.length);
  assert.match(entries[6][0], /^ADJ\d+$/);
  assert.equal(new Set(numbers).size, 6);
  const balances = { 甲仓: 0, 乙仓: 0, 客户: 0, 供应商: 0, 盘点调整: 0 };
  for (const [i, [from, to, qty]] of moves.entries()) {
    assert.deepEqual(
      entries[i],
      [
        numbers[i] ?? entries[6][0],
        "台灯·黑色LAMP-BK",
        "A",
        from + to,
        qty + "件",
      ],
      "流水 " + (i + 1),
    );
    balances[from] -= qty;
    balances[to] += qty;
    assert.equal(
      Object.values(balances).reduce((sum, value) => sum + value, 0),
      0,
    );
  }
  assert.deepEqual(balances, {
    甲仓: 3,
    乙仓: 3,
    客户: 13,
    供应商: -20,
    盘点调整: 1,
  });
  await shot(page, "05-ledger");
}

async function mobileView(browser, out) {
  const page = await login(browser, "warehouse", "沈知远", "仓库作业", true);
  await records(page, 6);
  await link(page, out).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  assert.equal(
    await rows(page)
      .first()
      .evaluate((row) => getComputedStyle(row).display),
    "grid",
  );
  await shot(page, "06-mobile");
  await open(page, out);
  await text(panel(page), "完成 10 件");
  await close(page);
  await click(page, "切换导航");
  await navigate(page, "库存流水");
  await records(page, 7);
}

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

async function journey(browser) {
  const sales = await login(browser, "sales", "许宁", "销售订单");
  const salesUrl = sales.url();
  await fill(sales, "搜索", "报价");
  await switchLanguage(sales, "切换语言", "简体中文", "English");
  await title(sales, "Sales orders");
  assert.equal(sales.url(), salesUrl);
  assert.equal(await field(sales, "Search").inputValue(), "报价");
  await sales.reload();
  await title(sales, "Sales orders");
  await switchLanguage(sales, "Change language", "English", "简体中文");
  await title(sales, "销售订单");
  await records(sales, 0);
  const so = await order(sales, false);
  const warehouse = await login(browser, "warehouse", "沈知远", "仓库作业");
  await stock(warehouse, 0, 0, -15);
  const out = await operation(warehouse, so, "OUT", 15);
  await click(panel(warehouse), "验证发货");
  await text(
    panel(warehouse),
    "请至少填写一条正数实绩，缺货时请补货后重新检查",
  );
  await close(warehouse);

  const buyer = await login(browser, "buyer", "林晓", "采购订单");
  const po = await order(buyer, true);
  await records(warehouse, 1);
  const manager = await login(browser, "manager", "陈卓", "采购订单");
  await open(manager, po);
  const approval = panel(manager);
  await text(approval, "待审批");
  await text(approval, "审批阈值 ¥5,000.00");
  await text(approval, "等待采购经理审批，尚未生成收货单。");
  await button(approval, "审批通过").waitFor();
  await shot(manager, "03-approval");
  await click(approval, "审批通过");
  await text(approval, "已确认");
  await text(approval, "关联作业");
  await close(manager);
  await stock(warehouse, 0, 0, 5);
  const numbers = await receiveAndShip(warehouse, po, out);
  await checkNet(buyer, po, "净已收 20");
  await checkNet(sales, so, "净已发 15");
  numbers.push(await returnGoods(warehouse, out, sales, so));
  numbers.push(await transfer(warehouse));
  await countStock(warehouse);
  await ledger(warehouse, numbers);
  await mobileView(browser, out);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  await journey(browser);
} catch (error) {
  console.error(errors);
  throw error;
} finally {
  await browser.close();
}
assert.deepEqual(errors, []);
console.log(
  "PASS: seven stock movements, six screenshots, no console errors or page exceptions.",
);
