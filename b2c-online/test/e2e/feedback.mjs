import assert from "node:assert/strict";

export async function checkFeedback(page, url) {
  const hold = (method) => {
    let resume;
    const requests = [];
    const started = page.waitForRequest(
      (req) =>
        req.url().endsWith("/__demo") && req.postDataJSON().method === method,
    );
    const wait = new Promise((resolve) => (resume = resolve));
    return {
      requests,
      started,
      resume,
      intercept: async (route) => {
        if (route.request().postDataJSON().method !== method)
          return route.fallback();
        requests.push(route.request());
        const error = await wait;
        return error
          ? route.fulfill({ json: { error: "Temporary failure" } })
          : route.continue();
      },
    };
  };
  const route = "**/__demo";
  const snapshot = hold("admin.snapshot");
  const aftercare = hold("orders.aftercare");
  await page.route(route, snapshot.intercept);
  await page.route(route, aftercare.intercept);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL("/#Aftercare", url).href);
  await snapshot.started;
  const skeleton = page.locator('[role="status"][aria-busy="true"]');
  assert.equal(await skeleton.count(), 1, "initial snapshot skeleton");
  snapshot.resume();
  await aftercare.started;
  await page.locator("main.workspace").waitFor();
  assert.equal(await skeleton.count(), 1, "independent page query skeleton");
  aftercare.resume();
  await page.unroute(route, snapshot.intercept);
  await page.unroute(route, aftercare.intercept);
  const button = page.locator('form button[type="submit"]').first();
  await button.waitFor();
  const save = hold("orders.configureReceipt");
  await page.route(route, save.intercept);
  const submitTwice = () =>
    button.evaluate((button) => {
      button.form.requestSubmit();
      button.form.requestSubmit();
    });
  await submitTwice();
  await save.started;
  assert.equal(await button.getAttribute("aria-busy"), "true");
  assert.ok(await button.isDisabled());
  assert.equal(await skeleton.count(), 0, "refresh keeps the current page");
  save.resume(true);
  await page.getByText(/Refresh to check/).waitFor();
  assert.equal(save.requests.length, 1, "one write per submission");
  assert.ok(await button.isEnabled());
  await page.unroute(route, save.intercept);
  for (const [pageName, method] of [
    ["Reviews", "care.manage"],
    ["Invoices", "care.manage"],
    ["Banners", "experience.banners"],
    ["Benefits", "benefits.settings"],
  ]) {
    const request = hold(method);
    await page.route(route, request.intercept);
    await page.goto(new URL("/#" + pageName, url).href);
    await request.started;
    assert.equal(await skeleton.count(), 1, pageName + " query skeleton");
    request.resume();
    await skeleton.waitFor({ state: "detached" });
    await page.unroute(route, request.intercept);
  }
  await page.locator("main .pad").first().waitFor();
  assert.ok(
    await page
      .locator("main .pad")
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft) >= 12),
  );
  await page.goto(new URL("/#Home", url).href);
  await page.locator(".recent-orders tbody tr").first().waitFor();
  assert.ok(
    await page
      .locator(".recent-orders tbody tr")
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft) >= 12),
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL("/#Inventory", url).href);
  await page.getByRole("button", { name: "Add location", exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Location name").fill("Test warehouse");
  const code = form.getByLabel("Code", { exact: true });
  await code.fill("WH-DEMO");
  const location = hold("admin.createLocation");
  await page.route(route, location.intercept);
  await code.press("Enter");
  await location.started;
  const create = form.locator('button[type="submit"]');
  assert.ok(await create.isDisabled());
  assert.equal(await create.getAttribute("aria-busy"), "true");
  assert.ok(
    await create.evaluate(
      (el) => getComputedStyle(el, "::before").content !== "none",
    ),
  );
  await create.evaluate((el) => el.form.requestSubmit());
  location.resume(true);
  await form.getByRole("alert").waitFor();
  assert.equal(location.requests.length, 1);
  assert.equal(await code.inputValue(), "WH-DEMO");
  assert.ok(await create.isEnabled());
  await page.unroute(route, location.intercept);
  await page.keyboard.press("Escape");
  await page.goto(new URL("/#Home", url).href);
  const notification = hold("notifications.read");
  await page.route(route, notification.intercept);
  await page.getByRole("button", { name: "Staff inbox" }).click();
  const unread = page
    .getByRole("dialog")
    .getByRole("button")
    .filter({ hasText: "●" })
    .first();
  await unread.dblclick();
  await notification.started;
  assert.equal(await unread.getAttribute("aria-busy"), "true");
  assert.ok(await unread.isDisabled());
  notification.resume(true);
  await page.getByRole("dialog").getByRole("alert").waitFor();
  assert.ok(await unread.isEnabled());
  assert.equal(notification.requests.length, 1);
  await page.unroute(route, notification.intercept);
  await page.keyboard.press("Escape");
}
