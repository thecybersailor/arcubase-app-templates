import { choose, toggle, confirmRelease } from "./controls.mjs";
import { browser, button, row, login, open } from "./browser.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
async function switchLanguage(page, current, next) {
  await page.locator("button.ws-user:visible").click();
  const option = (name) =>
    page.getByRole("menuitemradio", { name, exact: true });
  assert.equal(await option(current).getAttribute("aria-checked"), "true");
  assert.equal(await option(next).getAttribute("aria-checked"), "false");
  await option(next).click();
}

async function balances(p) {
  await open(p, "/inventory/balance");
  return Promise.all(
    ["YCL001", "BCP001"].map(async (code) =>
      Number(await row(p, code).locator("b").first().innerText()),
    ),
  );
}
try {
  const p = await login("admin");
  await p
    .locator(".ws-account")
    .getByRole("button", { name: "消息中心" })
    .waitFor();
  assert.equal(await p.locator("header .inbox-button").count(), 0);
  const before = await balances(p);
  await open(p, "/sales/orders");
  await button(p, "新建销售订单").click();
  const dialog = p.getByRole("dialog");
  await choose(
    dialog.locator("label").filter({ hasText: /^产品/ }).getByRole("combobox"),
    "BCP001 · 半成品A",
  );
  await p.getByLabel("订单数量").fill("37");
  await button(p, "保存订单").click();
  await dialog.waitFor({ state: "hidden" });
  const sale = await row(p, "37").locator("td").first().innerText();
  console.log("Sale", sale);
  await open(p, "/production/mrp");
  await button(p, "发起需求计算").click();
  await toggle(row(dialog, sale).getByRole("checkbox"));
  await toggle(
    dialog.getByRole("checkbox", { name: "生产在制", exact: true }),
    false,
  );
  await p.getByRole("button", { name: /开始计算/ }).click();
  await dialog.waitFor({ state: "hidden" });
  await button(p, "查看生产计划").click();
  const plan = row(p, sale);
  await button(plan, "确认并下发").click();
  await button(p, "确认下发").click();
  const order = plan.getByRole("button", { name: /^GD/ });
  const no = await order.innerText();
  console.log("Work order", no);
  await order.click();
  await button(p, "下发").click();
  await confirmRelease(p);
  const qty = Number(await row(p, "下料").locator("td").nth(2).innerText());
  assert.ok(qty > 0);
  for (const step of ["下料", "机加工"]) {
    await button(row(p, step), "分配").click();
    await toggle(dialog.getByRole("checkbox", { name: "周航", exact: true }));
    await button(p, "确认分配").click();
    await row(p, step).getByText("周航").waitFor();
  }
  await button(p, "打印流转卡").click();
  await p.locator("main img").first().waitFor();
  const download = p.waitForEvent("download");
  await button(p, "下载 PDF").click();
  const pdf = await readFile(await (await download).path());
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  console.log("PDF", pdf.length, "bytes");
  const w = await login("operator1");
  await w.setViewportSize({ width: 390, height: 844 });
  for (const seq of [1, 2]) {
    await open(w, "/m/scan");
    const scanner = w.getByLabel("工单号或工序码");
    await scanner.fill(no + "-" + seq);
    if (seq === 1) {
      await w.locator(".bottom-nav .inbox-button").waitFor();
      await switchLanguage(w, "简体中文", "English");
      const code = w.getByLabel("Work order or operation code");
      assert.equal(await code.inputValue(), no + "-" + seq);
      await switchLanguage(w, "English", "简体中文");
      assert.equal(await scanner.inputValue(), no + "-" + seq);
    }
    await scanner.press("Enter");
    await button(w, "进入报工").click();
    await button(w, "开始作业").click();
    await button(w, "暂停作业").waitFor();
    await w.locator("input[name=good]").fill(String(qty));
    await button(w, "提交报工").click();
    await w.getByText("报工成功").waitFor();
    console.log(
      "Report",
      seq,
      qty,
      await w.getByText(/本次报工预计工资/).innerText(),
    );
  }
  const after = await balances(p);
  assert.deepEqual(after, [before[0] - qty, before[1] + qty]);
  console.log("Stock", before, after);
  await open(p, "/reports/wages");
  console.log("Wages", await row(p, "周航").innerText());
  await open(p, "/board/machines");
  await p.getByText("01 号机", { exact: true }).first().waitFor();
  console.log("Machine board OK");
} catch (e) {
  for (const c of browser.contexts())
    for (const p of c.pages())
      console.log(p.url(), (await p.locator("body").innerText()).slice(-500));
  throw e;
} finally {
  await browser.close();
}
