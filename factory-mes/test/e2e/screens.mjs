import { choose, expand } from "./controls.mjs";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
const { MES_URL, MES_PASSWORD } = process.env;
assert(
  MES_PASSWORD && MES_URL,
  "Set MES_URL and MES_PASSWORD for a seeded local factory.",
);
const dir = ".local-artifacts/screenshots";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const failures = [];
const desktop = { width: 1440, height: 1060 },
  phone = { width: 390, height: 844 };
async function session(username, viewport) {
  const p = await browser.newPage({
    ignoreHTTPSErrors: true,
    permissions: ["local-network-access"],
    viewport,
    locale: "zh-CN",
    reducedMotion: "reduce",
    deviceScaleFactor: 1.5,
  });
  p.setDefaultTimeout(18000);
  p.on("pageerror", (error) => failures.push(p.url() + " " + error.name));
  await p.goto(MES_URL, { waitUntil: "domcontentloaded" });
  await p.locator("input[autocomplete=username]").fill(username);
  await p
    .locator("input[autocomplete=current-password]")
    .fill(MES_PASSWORD)
    .catch(() => assert.fail("Could not fill the demo password"));
  await p.locator("form button[type=submit]").click();
  await p.locator(".mes").waitFor();
  return p;
}
async function open(p, route) {
  await p.goto(new URL(route, MES_URL).href, { waitUntil: "domcontentloaded" });
  await p.locator(".mes main").waitFor();
}
async function capture(p, name) {
  await p.evaluate(() => document.fonts.ready);
  await p.mouse.move(2, 2);
  assert.equal(await p.locator("[role=alert]").count(), 0, name);
  assert.ok(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    name + " overflows",
  );
  await p.screenshot({
    path: dir + "/" + name + ".png",
    animations: "disabled",
  });
  console.log(name);
}
try {
  const p = await session("admin", desktop);
  await p.locator(".steps").first().waitFor();
  await capture(p, "01-work-orders");
  await p.getByRole("button", { name: "创建工单", exact: true }).click();
  await p.getByRole("dialog").locator("tbody tr").first().waitFor();
  await capture(p, "12-order-routing");
  await p.keyboard.press("Escape");
  await open(p, "/inventory/balance");
  await capture(p, "02-inventory");
  await open(p, "/reports/wages");
  await capture(p, "03-wages");
  await open(p, "/settings/print");
  await p.locator("main img").first().waitFor();
  await capture(p, "04-print");
  await open(p, "/production/schedule");
  await capture(p, "05-schedule");
  await open(p, "/production/mrp");
  const history = p.getByRole("combobox", {
    name: "需求计算记录",
    exact: true,
  });
  const menu = await expand(history);
  const runs = (await menu.getByRole("option").allTextContents()).map((t) =>
    t.trim(),
  );
  assert.ok(runs.length, "Run an MRP calculation before taking screenshots.");
  assert.equal(
    new Set(runs).size,
    runs.length,
    "MRP batch numbers must be unique.",
  );
  const heading = p.locator("main h2").first();
  const active = (await heading.innerText()).trim();
  assert.ok(
    runs.includes(active),
    "The current MRP batch must appear in the menu.",
  );
  if (runs.length > 1) {
    await capture(p, "06-mrp-batches");
    const alternative = runs.find((no) => no !== active);
    await menu.getByRole("option", { name: alternative, exact: true }).click();
    await menu.waitFor({ state: "hidden" });
    assert.equal((await heading.innerText()).trim(), alternative);
    assert.equal((await history.innerText()).trim(), alternative);
  } else {
    await p.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
  }
  // Prefer a multilevel calculation when one exists in this demo.
  let best = active,
    bestCount = 0;
  for (const no of runs) {
    if ((await heading.innerText()).trim() !== no) await choose(history, no);
    assert.equal((await heading.innerText()).trim(), no);
    const count = await p.locator("main tbody tr").count();
    if (count > bestCount) {
      bestCount = count;
      best = no;
    }
    if (count >= 6) break;
  }
  assert.ok(bestCount, "The selected MRP batch has no calculation rows.");
  if ((await heading.innerText()).trim() !== best) await choose(history, best);
  await capture(p, "06-mrp");
  await open(p, "/board/machines");
  await capture(p, "07-machines");
  await open(p, "/reports/output");
  await capture(p, "08-reports");
  await p.setViewportSize(phone);
  await open(p, "/m/tasks");
  await capture(p, "09-assignment");
  await open(p, "/m/work-orders");
  await capture(p, "01-mobile-orders");
  await p.getByRole("button", { name: "GD-DEMO-09", exact: true }).click();
  await p.getByText("生产进度", { exact: true }).waitFor();
  await capture(p, "02-mobile-detail");
  const worker = await session("operator1", phone);
  await open(worker, "/m/scan");
  const scan = worker.getByLabel("工单号或工序码");
  await scan.fill("GD-DEMO-02-2");
  await scan.press("Enter");
  await worker.getByRole("button", { name: "进入报工" }).click();
  await worker.getByRole("button", { name: "提交报工" }).waitFor();
  await capture(worker, "02-mobile-report");
  await open(worker, "/m/reports");
  await capture(worker, "03-mobile-wages");
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
