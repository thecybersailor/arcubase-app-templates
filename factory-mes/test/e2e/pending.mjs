// Run after npm test. Keep responses under test control, without timing sleeps.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
import { setup } from "../../.test-dist/test/productionFixture.js";

const env = await setup();
const snapshot = await env.call("admin", "mes.snapshot", {});
const server = await createServer({
  envFile: false,
  define: { "import.meta.env.VITE_ARCUBASE_URL": "location.origin" },
  logLevel: "error",
  server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
  plugins: [
    {
      name: "mes-pending-test",
      enforce: "pre",
      resolveId(id, importer) {
        if (
          importer?.includes("/src/") &&
          [
            "./lib/clients.js",
            "@arcubase-packages/auth-react/arcubase",
            "arcubase/react",
          ].includes(id)
        )
          return "\0test:session";
      },
      load(id) {
        if (id !== "\0test:session") return;
        return `
        import {useState,useEffect} from "react";
        export function createClients(){return {authClient:{
          getSession:()=>({user:{id:"sample"}}),
          fetchToken:async()=>"test",
          signOut:()=>new Promise((_,reject)=>{window.failLogout=()=>reject(Error("Offline"))}),
        }}}
        export function ServiceProvider({children}){return children}
        export function useArcubaseAuth(){return {isAuthenticated:true}}
        export function useQuery(fn,args){
          const [result,setResult]=useState();
          useEffect(()=>{if(args!=="skip"){if("cursor" in args) window.resolveMessages=setResult;else window.resolveSnapshot=setResult;}}, []);
          return result;
        }
        export function useMutation(){return async args=>{
          (window.actions??=[]).push(args);
          return new Promise((resolve,reject)=>{ window.fail=()=>reject(Error("Offline"));window.done=()=>resolve("{}") });
        }}
      `;
      },
    },
  ],
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(6000);
  for (const [width, path] of [
    [390, "m/tasks"],
    [1440, "settings"],
  ]) {
    await page.setViewportSize({ width, height: 840 });
    await page.goto(url + path);
    await page.waitForFunction(
      () => typeof window.resolveSnapshot === "function",
    );
    assert.ok(
      (await page.locator('[aria-busy="true"] [data-slot=skeleton]').count()) >
        1,
      "Show a structured skeleton before the snapshot",
    );
    await page.evaluate((data) => window.resolveSnapshot(data), snapshot);
    await page
      .locator("[data-slot=skeleton]")
      .first()
      .waitFor({ state: "hidden" });
  }
  const save = page.getByRole("button", { name: "保存设置" });
  await save.evaluate((button) => {
    button.click();
    button.form.requestSubmit();
    button.click();
  });
  assert.ok(await save.isDisabled(), "Block duplicate submit");
  assert.equal(await save.getAttribute("aria-busy"), "true");
  assert.equal(await page.evaluate(() => window.actions.length), 1);
  await page.evaluate(() => window.fail());
  await page.getByRole("alert").waitFor();
  assert.ok(await save.isEnabled(), "Allow retry after failure");
  await page.locator("input[name=factoryName]").press("Enter");
  await page.waitForFunction(() => window.actions.length === 2);
  const [original, retry] = await page.evaluate(() => window.actions);
  assert.equal(retry.requestId, original.requestId);
  await page.evaluate(() => window.done());
  await page.getByText("设置已保存").waitFor();
  assert.ok(await save.isEnabled());
  await page.goto(url + "messages");
  await page.waitForFunction(
    () => typeof window.resolveSnapshot === "function",
  );
  await page.evaluate((data) => window.resolveSnapshot(data), snapshot);
  await page.waitForFunction(
    () => typeof window.resolveMessages === "function",
  );
  assert.ok(
    (await page.locator("main [data-slot=skeleton]").count()) > 1,
    "Show loading rows while reading messages",
  );
  await page.evaluate(() =>
    window.resolveMessages({
      page: [
        { id: "1", title: "First" },
        { id: "2", title: "Second" },
      ],
    }),
  );
  const reads = page.getByRole("button", { name: "标为已读" });
  await reads.first().evaluate((button) => {
    button.click();
    button.click();
  });
  assert.equal(await page.evaluate(() => window.actions.length), 1);
  assert.ok(await reads.first().isDisabled());
  assert.ok(await reads.last().isEnabled(), "Do not lock unrelated messages");
  await page.evaluate(() => window.done());
  await page.locator("button[aria-busy=true]").waitFor({ state: "hidden" });
  assert.ok(await reads.first().isEnabled());
  await page.locator("button.ws-user:visible").click();
  await page.getByRole("menuitem", { name: "退出登录" }).click();
  const leaving = page.getByRole("button", { name: "退出登录" });
  await leaving.waitFor();
  assert.ok(await leaving.isDisabled());
  await page.evaluate(() => window.failLogout());
  await page.getByRole("alert").getByRole("button", { name: "重试" }).waitFor();

  const operationId = env.first._id;
  const lineId = env.rows("lines").find((line) => line.kind === "machine")._id;
  await env.write("claim", { operationId }, "operator1");
  await env.write("start", { operationId, lineId }, "operator1");
  const operator = await env.call("operator1", "mes.snapshot", {});
  for (const kiosk of [false, true]) {
    await page.setViewportSize({ width: kiosk ? 1280 : 390, height: 844 });
    await page.goto(url + (kiosk ? "kiosk" : "m/report/" + operationId));
    await page.waitForFunction(
      () => typeof window.resolveSnapshot === "function",
    );
    if (kiosk)
      await page.evaluate(
        (id) => localStorage.setItem("mes.kiosk.machine", id),
        lineId,
      );
    await page.evaluate((data) => window.resolveSnapshot(data), operator);
    if (kiosk) {
      const scan = page.getByLabel("工单号或工序码");
      await scan.fill(env.first.qrCode);
      await scan.press("Enter");
    }
    await page.locator("input[name=good]").fill("1");
    await page.getByRole("button", { name: "提交报工" }).evaluate((button) => {
      button.click();
      button.form.requestSubmit();
    });
    await page.locator("button[aria-busy=true]:disabled").waitFor();
    assert.equal(await page.evaluate(() => window.actions.length), 1);
    await page.evaluate(() => window.fail());
    const retryBtn = page.getByRole("button", {
      name: kiosk ? "核对本次提交" : "提交报工",
    });
    await retryBtn.click();
    await page.waitForFunction(() => window.actions.length === 2);
    const [report, check] = await page.evaluate(() => window.actions);
    assert.equal(report.action, "report");
    assert.equal(report.requestId, check.requestId);
    await page.evaluate(() => window.done());
    await page.getByText(/^报工成功/).waitFor();
  }
  let requests = 0;
  let rejectDecision;
  await page.route("**/v1/mcp/consent", async (route) => {
    const { action } = route.request().postDataJSON();
    if (action === "inspect")
      return route.fulfill({
        json: {
          clientName: "Demo",
          redirectUri: "https://example.invalid/callback",
        },
      });
    requests++;
    await new Promise((resolve) => {
      rejectDecision = resolve;
    });
    await route.fulfill({ status: 503 });
  });
  await page.goto(url + "mcp-connect?request=test");
  await page.waitForFunction(
    () => typeof window.resolveSnapshot === "function",
  );
  await page.evaluate((data) => window.resolveSnapshot(data), snapshot);
  const approve = page.getByTestId("mcp-approve");
  const deny = page.getByTestId("mcp-deny");
  const sent = page.waitForRequest(
    (request) =>
      request.url().endsWith("/v1/mcp/consent") &&
      request.postDataJSON().action === "approve",
  );
  await approve.evaluate((button) => {
    button.click();
    document.querySelector('[data-testid="mcp-deny"]').click();
    button.click();
  });
  await sent;
  assert.ok((await approve.isDisabled()) && (await deny.isDisabled()));
  assert.equal(await approve.getAttribute("aria-busy"), "true");
  assert.equal(requests, 1);
  rejectDecision();
  await page.getByRole("button", { name: "重试" }).click();
  await approve.waitFor();
  assert.ok(await approve.isEnabled());
} finally {
  await browser.close();
  await server.close();
}
