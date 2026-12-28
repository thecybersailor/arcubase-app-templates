import assert from "node:assert/strict";
import { browser, login, open, button } from "./browser.mjs";
import { expand } from "./controls.mjs";
const errors = [];
try {
  const p = await login("admin");
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", async (d) => {
    errors.push(d.type());
    await d.dismiss();
  });
  await open(p, "/production/mrp");
  const trigger = p.getByRole("combobox", { name: "需求计算记录" });
  await trigger.focus();
  await p.keyboard.press("ArrowDown");
  const list = p.getByRole("listbox");
  await list.waitFor();
  await p.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });
  assert.equal(
    await trigger.evaluate((t) => document.activeElement === t),
    true,
  );
  await open(p, "/production/work-orders");
  await button(p, "创建工单").click();
  const dialog = p.getByRole("dialog");
  const select = dialog.locator("button[role=combobox]").first();
  await expand(select);
  await p.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });
  assert.equal(await dialog.isVisible(), true);
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await open(p, "/board/machines");
  await button(p, "全屏").click();
  await p.waitForFunction(() => document.fullscreenElement);
  await p.getByRole("button", { name: "统计日期" }).click();
  const picker = p.locator('.board [data-slot="popover-content"]');
  await picker.getByRole("button", { name: "今天", exact: true }).click();
  await picker.waitFor({ state: "hidden" });
  await p.evaluate(() => document.exitFullscreen());
  await p.goto(new URL("/kiosk", p.url()).href);
  const machine = p.getByRole("combobox");
  await machine.waitFor();
  await button(p, "进入工作站").click();
  assert.equal(await machine.getAttribute("aria-invalid"), "true");
  await expand(machine);
  await p.keyboard.press("Escape");
  await p.setViewportSize({ width: 390, height: 844 });
  await open(p, "/m/work-orders");
  const sort = p.getByRole("combobox", { name: "排序" });
  const menu = await expand(sort);
  const bounds = await menu.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
  await p.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  console.log("Keyboard, nested dialog and mobile dropdown checks passed");
} finally {
  await browser.close();
}
