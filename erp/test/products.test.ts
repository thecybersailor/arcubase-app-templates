import assert from "node:assert/strict";
import test from "node:test";
import { fixture, product, setup } from "./fixtures.js";
import { endpoint } from "./harness.js";

test("无规格建默认 SKU，双规格按编码、名称及规格查，计库存商品两仓从零开始", async () => {
  const f = await setup();
  const basic = await f.ok("warehouse", "products.create", product);
  assert.equal(basic.skuIds.length, 1);
  f.one("skus", {
    _id: basic.skuIds[0],
    templateId: basic.templateId,
    spec: "",
  });
  const created = await f.ok("warehouse", "products.create", {
    ...product,
    name: "  落地灯  ",
    unit: " 台 ",
    tracking: "lot",
    specs: ["黑 ", "白"],
  });
  f.one("productTemplates", {
    _id: created.templateId,
    name: "落地灯",
    unit: "台",
    createdBy: f.member("warehouse"),
  });
  const detail = await f.ok("sales", "products.get", {
    templateId: created.templateId,
  });
  assert.equal(detail.templateId, created.templateId);
  assert.deepEqual(
    detail.skus.map((s: { skuId: string }) => s.skuId).sort(),
    [...created.skuIds].sort(),
  );
  assert.deepEqual(
    detail.skus.map((s: { spec: string }) => s.spec).sort(),
    ["白", "黑"].sort(),
  );
  for (const sku of detail.skus) {
    f.one("skus", {
      _id: sku.skuId,
      templateId: created.templateId,
      code: sku.code,
      spec: sku.spec,
    });
    const result = await f.list("manager", "products.list", {
      q: " " + sku.code.toLowerCase() + " ",
      kind: "stock",
    });
    assert.deepEqual(
      result.map((r) => r.templateId),
      [created.templateId],
    );
    const rows = await f.list("buyer", "stock.list", { skuId: sku.skuId });
    assert.deepEqual(
      rows.map((r) => r.warehouseId).sort(),
      f
        .rows("warehouses")
        .map((w) => w._id)
        .sort(),
    );
    for (const r of rows)
      assert.deepEqual(
        [r.onHand, r.reserved, r.available, r.forecast, r.unit],
        ["0", "0", "0", "0", "台"],
      );
  }
  for (const q of ["落地", "黑"])
    assert.ok(
      (await f.list("warehouse", "products.list", { q })).some(
        (r) => r.templateId === created.templateId,
      ),
    );
  assert.deepEqual(
    await f.list("sales", "products.list", { q: "落地灯", kind: "service" }),
    [],
  );
});

test("无效建档整批拒绝，附加权撤回后不能新建或重放", async () => {
  const f = await setup();
  for (const bad of [
    { name: " " },
    { unit: " " },
    { specs: ["黑", " 黑"] },
    { specs: ["白", " "] },
    { kind: "service", tracking: "lot" },
    { kind: "physical", tracking: "serial" },
  ]) {
    await f.deny("warehouse", "products.create", { ...product, ...bad });
  }
  for (const actor of ["buyer", "manager", "sales"] as const)
    await f.deny(actor, "products.create", product);
  const key = f.request();
  const first = await f.ok("warehouse", "products.create", product, key);
  const state = f.snapshot(false);
  assert.deepEqual(
    await f.ok("warehouse", "products.create", product, key),
    first,
  );
  assert.deepEqual(f.snapshot(false), state);
  await f.deny("warehouse", "products.create", { ...product, unit: "台" }, key);
  const role = f
    .component("permissions", "roles")
    .find((r) => r.key === "catalog_creator");
  assert.ok(role);
  const grant = f
    .component("permissions", "memberRoles")
    .find((r) => r.roleId === role._id && r.memberId === f.member("warehouse"));
  assert.ok(grant);
  await f.componentDb("permissions").delete("memberRoles", grant._id);
  await f.deny("warehouse", "products.create", product, key);
  await f.deny("warehouse", "products.create", product);
  await f.list("warehouse", "products.list");
  await f.list("warehouse", "operations.list");
});

test("并发取号无重复，同请求只创建一次", async () => {
  const f = await setup();
  const before = f.rows("skus").length;
  const keys = ["same", "same", "next", "last"];
  const results = await Promise.all(
    keys.map((requestId) =>
      f.call("warehouse", "products.create", { ...product, requestId }),
    ),
  );
  assert.ok(results.every((r) => r.ok));
  assert.deepEqual(results[0].data, results[1].data);
  assert.equal(f.rows("skus").length, before + 3);
  assert.equal(new Set(f.rows("skus").map((k) => k.code)).size, before + 3);
  assert.equal(f.receipts("same").length, 1);
});

test("调拨仅列计库存规格且无往来方，服务与不计库存实物不列结存", async () => {
  const f = await fixture();
  const form = await f.ok("warehouse", "options.forForm", { kind: "调拨" });
  assert.deepEqual(form.partners, []);
  assert.ok(form.skus.some((s: { skuId: string }) => s.skuId === f.lamp));
  assert.ok(form.skus.every((s: { kind: string }) => s.kind === "stock"));
  for (const kind of ["销售", "采购"]) {
    const data = await f.ok(
      kind === "销售" ? "sales" : "buyer",
      "options.forForm",
      { kind },
    );
    assert.equal(data.partners.length, f.rows("partners").length);
    assert.equal(data.skus.length, f.rows("skus").length);
    await f.deny("warehouse", "options.forForm", { kind });
  }
  const stock = await f.list("sales", "stock.list");
  assert.ok(!stock.some((r) => r.skuId === f.service || r.skuId === f.bag));
});

test("所有业务函数声明具体返回字段，仓储读数不允许附带商业价格", async () => {
  for (const operation of [
    "session.me",
    "session.watch",
    "requests.lookup",
    "products.create",
    "products.list",
    "products.get",
    "options.forForm",
    "sales.list",
    "sales.get",
    "sales.save",
    "sales.confirm",
    "purchase.list",
    "purchase.get",
    "purchase.save",
    "purchase.confirm",
    "purchase.approve",
    "operations.list",
    "operations.get",
    "operations.transfer",
    "operations.reserve",
    "operations.validate",
    "returns.create",
    "returns.validate",
    "counts.list",
    "counts.apply",
    "stock.list",
    "ledger.list",
    "settings.setPurchaseThreshold",
  ]) {
    const schema = (await endpoint(operation)).exportReturns();
    assert.ok(JSON.parse(schema)?.type, operation);
    assert.doesNotMatch(schema, /"type":"any"/, operation);
    if (/^(operations|stock|ledger|counts|returns)\./.test(operation))
      assert.doesNotMatch(schema, /unitPrice|amount|threshold/i, operation);
  }
});

test("公开入参白名单禁止伪造角色、SKU、库存、订单归属、价格计算、审批任务与作业方向", async () => {
  const fields = async (op: string) =>
    JSON.parse((await endpoint(op)).exportArgs()).value;
  for (const [op, allowed] of Object.entries({
    "products.create": ["name", "kind", "unit", "tracking", "specs"],
    "purchase.save": ["partnerId", "warehouseId", "lines"],
    "sales.save": ["partnerId", "warehouseId", "lines"],
    "purchase.approve": ["orderId", "expectedVersion"],
    "purchase.confirm": ["orderId", "expectedVersion", "settingsVersion"],
    "sales.confirm": ["orderId", "expectedVersion"],
    "operations.reserve": ["pickingId", "expectedVersion"],
    "operations.transfer": ["fromWarehouseId", "toWarehouseId", "skuId", "qty"],
    "operations.validate": [
      "pickingId",
      "expectedVersion",
      "lines",
      "balances",
      "remainder",
    ],
    "returns.create": [
      "pickingId",
      "expectedVersion",
      "detailId",
      "qty",
      "offset",
    ],
    "returns.validate": ["pickingId", "expectedVersion"],
    "counts.apply": [
      "warehouseId",
      "skuId",
      "trackingCode",
      "base",
      "actual",
      "balanceVersion",
    ],
  })) {
    const args = await fields(op);
    assert.deepEqual(
      Object.keys(args).sort(),
      [...allowed, "requestId"].sort(),
      op,
    );
    if (op.endsWith(".save"))
      assert.deepEqual(Object.keys(args.lines.fieldType.value.value).sort(), [
        "qty",
        "skuId",
        "unitPrice",
      ]);
    if (op === "operations.validate") {
      const fields = args.lines.fieldType.value.value;
      assert.deepEqual(Object.keys(fields).sort(), ["details", "moveId"]);
      assert.deepEqual(
        Object.keys(fields.details.fieldType.value.value).sort(),
        ["qty", "trackingCode"],
      );
      assert.deepEqual(
        Object.keys(args.balances.fieldType.value.value).sort(),
        ["balanceVersion", "skuId", "trackingCode"],
      );
    }
  }
  assert.deepEqual(Object.keys(await fields("session.watch")), ["view"]);
  assert.deepEqual(Object.keys(await fields("session.me")), []);
  assert.deepEqual(
    Object.keys(await fields("settings.setPurchaseThreshold")).sort(),
    ["amount", "expectedVersion", "requestId"],
  );
});
