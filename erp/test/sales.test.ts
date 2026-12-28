import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, unavailable } from "./fixtures.js";

test("本人、未分配、他人订单的列表、计数、搜索、直调与变更归属", async () => {
  const f = await fixture();
  const items = [line(f.lamp, "15", "92.73")];
  const own = await f.save("sales", items);
  const other = await f.save("sales", items, "sales2");
  const grants = f
    .component("permissions", "rolePermissions")
    .filter((g) => String(g.permission).startsWith("sales."));
  assert.ok(grants.length);
  for (const grant of grants)
    await f
      .componentDb("permissions")
      .patch("rolePermissions", grant._id, { scope: "all" });
  const shared = await f.save("sales", items, "sales2");
  await f.db.patch("orders", shared.orderId, { owner: null });
  const rows = await f.list("sales", "sales.list", { status: "报价" });
  assert.deepEqual(
    rows.map((r) => r.orderId).sort(),
    [own.orderId, shared.orderId].sort(),
  );
  assert.deepEqual(await f.list("sales", "sales.list", { q: other.no }), []);
  await f.deny("sales", "sales.confirm", f.orderVersion(other.orderId));
  assert.equal(
    (
      await f.list("sales", "sales.list", {
        q: " " + own.no.toLowerCase() + " ",
      })
    ).length,
    1,
  );
  for (const orderId of [other.orderId, "orders_999999"]) {
    const error = await f.deny("sales", "sales.get", { orderId });
    assert.equal(error.message, unavailable);
  }
  const read = await f.ok("sales", "sales.get", { orderId: own.orderId });
  assert.equal(read.lines[0].unitPrice, "92.73");
  await f.db.patch("orders", own.orderId, { owner: f.member("sales2") });
  await f.deny("sales", "sales.confirm", {
    orderId: own.orderId,
    expectedVersion: read.version,
  });
  await f.deny("sales", "sales.get", { orderId: own.orderId });
  const confirmed = await f.ok(
    "sales",
    "sales.confirm",
    f.orderVersion(shared.orderId),
  );
  f.one("pickings", { _id: confirmed.pickingId, status: "等待" });
  await f.stock(f.a, f.lamp, "0", "0", "-15");
  await f.deny("sales", "operations.get", { pickingId: confirmed.pickingId });
  await f.deny("buyer", "purchase.get", { orderId: shared.orderId });
  await f.deny("sales", "sales.confirm", f.orderVersion(shared.orderId));
});

test("无效行、错误档案、非正数量、非法单价和小数单件整单拒绝", async () => {
  const f = await fixture();
  for (const kind of ["sales", "purchase"] as const) {
    const actor = kind === "sales" ? "sales" : "buyer";
    const good = f.orderArgs(kind, [line(f.stand, "2")]);
    for (const bad of [
      { partnerId: "partners_9999" },
      { warehouseId: "warehouses_9999" },
      { lines: [] },
    ])
      await f.deny(actor, kind + ".save", { ...good, ...bad });
    for (const item of [
      line("skus_9999", "1"),
      line(f.serial, "1.25"),
      line(f.lamp, "1", "-1"),
      line(f.lamp, "1", "Infinity"),
      ...["0", "-2", " ", "NaN"].map((q) => line(f.lamp, q)),
    ])
      await f.deny(actor, kind + ".save", {
        ...good,
        lines: [...good.lines, item],
      });
  }
});

test("纯服务不发货，包装袋无需预占但保留流向，作业无价格", async () => {
  const f = await fixture();
  await f.order("sales", [line(f.service, "2")]);
  assert.equal(f.rows("pickings").length, 0);
  const data = await f.order("sales", [
    line(f.bag, "2", "196.27"),
    line(f.service, "1"),
  ]);
  const id = data.pickingId;
  const job = f.one("pickings", { _id: id, status: "就绪" });
  f.one("moves", { pickingId: id, skuId: f.bag, state: "无需预占" });
  const view = await f.ok("warehouse", "operations.get", { pickingId: id });
  const rows = await f.list("warehouse", "operations.list", { q: data.no });
  assert.deepEqual(
    rows.map((r) => r.no),
    [job.no],
  );
  assert.doesNotMatch(
    JSON.stringify([view, rows]),
    /196\.27|unitPrice|amount|threshold/i,
  );
  await f.post(id, [[{ qty: "2" }]]);
  assert.equal(f.rows("quants").length, 0);
  f.one("moveDetails", { skuId: f.bag, phase: "完成", qty: "2" });
  f.one("orderLines", { orderId: data.orderId, skuId: f.bag, net: "2" });
  f.one("orderLines", { orderId: data.orderId, skuId: f.service, net: "0" });
});
