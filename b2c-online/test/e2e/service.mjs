import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({
  server: { host: "0.0.0.0", port: 0, hmr: false, watch: null },
  logLevel: "error",
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const env = server.config.env;
  assert.ok(
    !env.VITE_ARCUBASE_URL && !env.VITE_AUTH_CLIENT_ID && !env.VITE_AUTH_ISSUER,
  );
  await server.listen();
  const address = server.httpServer.address();
  assert.equal(address.address, "0.0.0.0");
  const page = await browser.newPage({ locale: "en-US" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  const url = "http://127.0.0.1:" + address.port;
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const field = (name) => page.getByLabel(name, { exact: true });
  const fill = (name, value) => field(name).fill(value);
  const snapshot = async () =>
    (
      await (
        await page.request.post(url + "/__demo", {
          data: { method: "admin.snapshot", args: {} },
        })
      ).json()
    ).value;
  const initial = await snapshot();
  const order = (number) => initial.orders.find((o) => o.number === number)._id;
  await page.goto(url + "/#Support");
  await click("Update delivery instructions");
  await click("Close ticket");
  await click("Reopen ticket");
  await fill("Reply", "Checking the account");
  await field("Freeze funds").check();
  assert.equal(await field("Customer-facing note").count(), 0);
  await field("Visible to customer").check();
  await fill("Customer-facing note", "Funds held for review");
  await fill("Amount", "1.50");
  await fill("Reason", "Review needed");
  await click("Save reply");
  await page
    .getByText(/Funds held for review/)
    .first()
    .waitFor();
  await field("Release funds").check();
  await field("Cancel order").check();
  await fill("Reply", "Cancelled and released");
  await field("Reason").first().fill("Wrong address");
  await field("Reason").last().fill("Review complete");
  await click("Save reply");
  await page
    .getByText(/Review complete/)
    .first()
    .waitFor();
  const data = await snapshot();
  assert.deepEqual(data.serviceActions.map((a) => a.kind).sort(), [
    "cancelOrder",
    "freezeFunds",
    "releaseFunds",
  ]);
  assert.equal(data.serviceActions.filter((a) => a.publicNote).length, 1);
  assert.ok(data.serviceActions.every((a) => a.replyId));
  await click("Close");
  await click("When will my order ship?");
  await field("Issue refund").check();
  await page.getByRole("checkbox", { name: /^Refund HIBI-/ }).first().check();
  await fill("Reply", "Refund requested");
  await fill("Reason", "Late shipment");
  await click("Save reply");
  await page
    .getByText(/Late shipment/)
    .first()
    .waitFor();
  assert.equal((await snapshot()).serviceActions.at(-1).kind, "refundOrder");
  await field("Cancel order").waitFor();
  await click("Close");
  await page.goto(url + "/#Orders/" + order("#1032"));
  await click("Add tracking event");
  await field("Tracking status").selectOption("delivered");
  await fill("Description", "Front desk");
  await fill("Place", "Portland");
  await click("Save tracking event");
  await page
    .getByText(/Delivered at/)
    .first()
    .waitFor();
  assert.ok(
    (await snapshot()).trackingEvents.some(
      (e) => e.description === "Front desk" && e.status === "delivered",
    ),
  );
  await page.goto(url + "/#Returns");
  await page.getByRole("button", { name: "Approve return" }).first().click();
  await page.getByLabel("Restock").first().fill("1");
  await click("Receive return");
  await page.getByText(/Restocked: 1/).waitFor();
  await page
    .locator("tbody tr")
    .filter({ hasText: "Restocked" })
    .locator("a")
    .first()
    .click();
  await page
    .locator(".disclosure-trigger")
    .filter({ hasText: "Refund HIBI-" })
    .first()
    .click();
  await page.getByRole("checkbox", { name: /^Refund HIBI-/ }).first().check();
  await field("Returned items").selectOption({ index: 1 });
  await fill("Refund reason", "Receipt verified");
  await field("Customer-facing note")
    .filter({ visible: true })
    .fill("Return accepted");
  await click("Issue refund");
  await page.getByText(/Linked return/).waitFor();
  assert.ok((await snapshot()).refundLines.some((l) => l.returnLineId));
  // The demo store uses manual payments and single-item orders.
  const requests = [];
  initial.gatewayCodes = ["demo"];
  initial.orderTransactions = [
    "sale",
    "refund",
    "removed",
    "wallet",
    "settled",
    "manual",
  ].map((key) => ({
    ...initial.orderTransactions[0],
    _id: key,
    requestKey: key,
    kind: key === "refund" ? "refund" : "sale",
    provider: ["removed", "manual"].includes(key) ? key : "demo",
    source: key === "wallet" ? "wallet" : "external",
    status: key === "settled" ? "succeeded" : "pending",
  }));
  initial.walletTopUps = [
    {
      ...initial.walletTopUps[0],
      provider: "demo",
      status: "pending",
      requestKey: "topUp",
    },
  ];
  const item = initial.orderAmountItems.find(
    (a) => a.orderId === order("#1032") && a.kind === "merchandise",
  );
  initial.orderAmountItems.push({
    ...item,
    kind: "shipping",
    _id: "postage",
    orderLineId: undefined,
    netMinor: { $bigint: "500" },
  });
  await page.route("**/__demo", (route) => {
    const { method, args } = route.request().postDataJSON();
    if (method !== "admin.snapshot") requests.push({ method, args });
    return route.fulfill({
      json: { value: method === "admin.snapshot" ? initial : null },
    });
  });
  await page.goto(url + "/#Finance");
  await page.reload();
  const lookups = page.getByRole("button", { name: "Check gateway result" });
  await lookups.first().waitFor();
  assert.equal(await lookups.count(), 3);
  for (const lookup of await lookups.all()) {
    await lookup.click();
    await lookups.nth(2).waitFor();
  }
  await page.goto(url + "/#Orders/" + order("#1032"));
  await page
    .locator(".disclosure-trigger")
    .filter({ hasText: "Refund HIBI-" })
    .first()
    .click();
  const items = page.getByRole("checkbox", { name: /Refund / });
  assert.equal(await items.count(), 2);
  assert.equal(await items.first().isChecked(), false);
  for (const row of await items.all()) await row.check();
  await fill("Amount", "2.50");
  await fill("Refund reason", "Together with postage");
  await click("Issue refund");
  await page.waitForFunction(
    () => document.querySelector('input[name="refund-reason"]')?.value === "",
  );
  assert.deepEqual(
    requests
      .filter((r) => r.method === "payments.lookup")
      .map((r) => r.args.operationKey)
      .sort(),
    ["refund", "sale", "topUp"],
  );
  assert.deepEqual(requests.at(-1).args.lines, [
    { amountItemId: item._id, quantity: { $bigint: "1" } },
    { amountItemId: "postage", amountMinor: { $bigint: "250" } },
  ]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
