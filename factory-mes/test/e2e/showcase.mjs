import { browser, button, open, login, row } from "./browser.mjs";
import { choose } from "./controls.mjs";
import { mkdir } from "node:fs/promises";
const dir = ".local-artifacts/showcase";
await mkdir(dir, { recursive: true });
async function shoot(p, name) {
  await p.mouse.move(1, 1);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(350);
  await p.screenshot({
    path: dir + "/" + name + ".png",
    animations: "disabled",
  });
  console.log(name);
}
try {
  const p = await login("admin", 2);
  await p.setViewportSize({ width: 1440, height: 900 });
  const visit = async (path, name) => {
    await open(p, path);
    await shoot(p, name);
  };
  await visit("/production/schedule", "schedule");
  await choose(p.getByRole("combobox", { name: "时间跨度" }), "1 天");
  await shoot(p, "day");
  await choose(p.getByRole("combobox", { name: "排产视图" }), "按工单查看");
  await shoot(p, "dispatch");
  await visit("/board/machines", "machines");
  await visit("/board/workshop", "workshop");
  await p.setViewportSize({ width: 1440, height: 1040 });
  await visit("/production/work-orders", "orders");
  await button(p, "创建工单").click();
  await p.getByRole("dialog").locator("tbody tr").first().waitFor();
  await shoot(p, "routing");
  await p.setViewportSize({ width: 1440, height: 900 });
  await visit("/production/mrp", "mrp");
  const runs = p.getByRole("combobox", { name: "需求计算记录" });
  if (await runs.count()) {
    await runs.click();
    await p.getByRole("option").last().click();
    await shoot(p, "materials");
  }
  await open(p, "/master/processes");
  await button(row(p, "机加工"), "编辑").click();
  await button(p, "添加采集项").click();
  await p.getByPlaceholder("字段名称").last().fill("首件实测直径（mm）");
  await choose(p.getByRole("dialog").getByRole("combobox").last(), "数字");
  await p.getByLabel("必填").last().check();
  await shoot(p, "process");
  await p.keyboard.press("Escape");
  await visit("/production/tasks", "tasks");
  await visit("/reports/output", "output");
  await visit("/reports/wages", "wages");
  await visit("/inventory/balance", "stock");
  await button(p, "详情").first().click();
  await shoot(p, "balance");
  await visit("/settings", "settings");
  await open(p, "/settings/print");
  await p.locator("main img").first().waitFor();
  await shoot(p, "print");
  await open(p, "/production/work-orders");
  await p.getByPlaceholder(/搜索工单/).fill("GD-DEMO");
  await p.keyboard.press("Tab");
  await shoot(p, "progress");
  await button(p, "导入").click();
  const dialog = p.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "车间生产计划.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "工单编号,产品编号,计划数,产品名称,生产班组",
        ...[260, 120, 80, 150, 300, 240, 100, 180].map(
          (qty, i) =>
            `GD-202612-00${i + 1},${i % 2 ? "BCP001" : "CP001"},${qty},${i % 2 ? "半成品A" : "成品A"},${i % 2 ? "机加工组" : "装配组"}`,
        ),
      ].join("\r\n"),
    ),
  });
  await button(dialog, "下一步").click();
  await dialog.getByText(/已映射 3 列/).waitFor();
  await shoot(p, "import");
  await button(dialog, "取消").click();
  await button(p, "放弃").click();
  await dialog.waitFor({ state: "hidden" });
  await button(row(p, "GD-DEMO-09"), "查看").click();
  await button(p, "生产履历").waitFor();
  await shoot(p, "detail");
  await button(p, "生产履历").click();
  await shoot(p, "history");
  await button(p, "打印流转卡").click();
  await p.locator("main img").first().waitFor();
  await shoot(p, "traveler");
  await p.setViewportSize({ width: 390, height: 844 });
  await visit("/m/tasks", "mobile-tasks");
  await visit("/m/work-orders", "mobile-orders");
  await button(p, "GD-DEMO-09").click();
  await button(p, "生产履历").waitFor();
  await shoot(p, "mobile-detail");
  const w = await login("operator1", 2);
  await w.setViewportSize({ width: 390, height: 844 });
  await open(w, "/m/scan");
  const scan = w.getByLabel("工单号或工序码");
  await scan.fill("GD-DEMO-02-2");
  await scan.press("Enter");
  await button(w, "进入报工").click();
  await w.locator("[name=good]").fill("24");
  await shoot(w, "mobile-report");
  await w.setViewportSize({ width: 1280, height: 720 });
  await w.goto(new URL("/kiosk", w.url()).href);
  await choose(w.getByRole("combobox"), "03 号机");
  await button(w, "进入工作站").click();
  await scan.fill("GD-DEMO-02-2");
  await scan.press("Enter");
  await button(w, "开始作业").waitFor();
  await shoot(w, "kiosk");
} finally {
  await browser.close();
}
