import { choose, toggle, confirmRelease } from "./controls.mjs";
import { browser, button, login, open, MES_URL } from "./browser.mjs";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const dir = ".local-artifacts/screenshots/";
await mkdir(dir, { recursive: true });
const name = "首件测量" + Date.now().toString().slice(-6);
const p = await login("admin");
try {
  await open(p, "/master/processes");
  await button(p, "新建工序").click();
  const d = p.getByRole("dialog");
  await d.locator("[name=name]").fill(name);
  await d.locator("[name=pieceRate]").fill("3.75");
  await toggle(
    d.getByRole("checkbox", { name: "仅允许指定人员报工", exact: true }),
  );
  await toggle(d.getByRole("checkbox", { name: "王磊", exact: true }));
  await button(d, "添加采集项").click();
  await d.getByPlaceholder("字段名称").fill("首件实测直径");
  await choose(
    d
      .locator(".toolbar")
      .filter({ has: p.getByPlaceholder("字段名称") })
      .getByRole("combobox"),
    "数字",
  );
  await toggle(d.getByRole("checkbox", { name: "必填", exact: true }));
  await p.screenshot({ path: dir + "12-process-configuration.png" });
  await button(d, "保存").click();
  await d.waitFor({ state: "hidden" });
  await open(p, "/production/work-orders");
  await button(p, "创建工单").click();
  await choose(
    d.locator(".fields button[role=combobox]").first(),
    "BCP001 · 半成品A",
  );
  await d.locator(".fields input[type=number]").first().fill("3");
  for (let i = 0; i < 2; i++) await d.getByLabel("移除工序").first().click();
  await button(d, "从工序中选择").click();
  await button(d, name).click();
  await button(d, "追加所选工序").click();
  await choose(
    d.getByRole("combobox", { name: "默认机台", exact: true }),
    "01 号机",
  );
  await toggle(d.getByRole("checkbox", { name: "保存为模板", exact: true }));
  await d.locator("[name=templateName]").fill(name);
  await p.screenshot({ path: dir + "13-custom-route.png" });
  await button(d, "确认创建").click();
  await d.waitFor({ state: "hidden" });
  const no = await p
    .locator("main h2")
    .filter({ hasText: /GD/ })
    .first()
    .innerText();
  console.log("Order", no, name);
  await button(p, "下发").click();
  await confirmRelease(p);
  await button(p, "分配").waitFor();
  await button(p, "打印流转卡").click();
  await p.locator("main img").first().waitFor();
  const download = p.waitForEvent("download");
  await button(p, "下载 PDF").click();
  await (await download).saveAs(".local-artifacts/traveler.pdf");

  const w = await login("operator1");
  try {
    await w.setViewportSize({ width: 1280, height: 800 });
    await w.goto(new URL("/kiosk", MES_URL).href);
    await choose(w.locator("button[role=combobox][name=line]"), "01 号机");
    await button(w, "进入工作站").click();
    const scan = w.getByLabel("工单号或工序码");
    await scan.fill(no + "-1");
    await scan.press("Enter");
    await button(w, "领取任务").click();
    await button(w, "开始作业").click();
    await w.locator("input[name=good]").fill("3");
    const diameter = w.getByLabel(/首件实测直径/);
    assert.equal(await diameter.evaluate((i) => i.required), true);
    await diameter.fill("12.4");
    await w.screenshot({ path: dir + "14-kiosk.png" });
    await button(w, "提交报工").click();
    await w.getByText(/报工成功/).waitFor();
    await w.waitForFunction(
      () =>
        document.activeElement?.getAttribute("aria-label") === "工单号或工序码",
    );
    assert.equal(await scan.inputValue(), "");
    console.log("Station ready for next job");
  } catch (e) {
    console.log((await w.locator("body").innerText()).slice(-500));
    throw e;
  }
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 550));
  throw e;
} finally {
  await browser.close();
}
