import { chromium } from "playwright";
import assert from "node:assert/strict";

const { MES_URL, MES_PASSWORD } = process.env;
assert(
  MES_URL && MES_PASSWORD,
  "Set MES_URL and MES_PASSWORD for the isolated local factory.",
);
const browser = await chromium.launch({ channel: "chrome" });
const button = (p, name) => p.getByRole("button", { name, exact: true });
const row = (p, txt) => p.locator("tbody tr").filter({ hasText: txt }).first();
async function open(p, path) {
  await p.goto(new URL(path, MES_URL).href);
  await p.locator(".mes main").waitFor();
}
async function login(name, deviceScaleFactor = 1) {
  const p = await browser.newPage({
    permissions: ["local-network-access"],
    ignoreHTTPSErrors: true,
    locale: "zh-CN",
    deviceScaleFactor,
    viewport: { width: 1440, height: 980 },
  });
  p.setDefaultTimeout(9000);
  await p.goto(MES_URL);
  await p.locator("[autocomplete=username]").fill(name);
  await p
    .locator("[autocomplete=current-password]")
    .fill(MES_PASSWORD)
    .catch(() => assert.fail("Enter the local demo password."));
  await p.locator("form button[type=submit]").click();
  await p.locator(".mes").waitFor();
  return p;
}
export { browser, button, row, login, open, MES_URL };
