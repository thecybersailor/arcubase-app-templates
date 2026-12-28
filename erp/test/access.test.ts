import assert from "node:assert/strict";
import test from "node:test";
import auth from "../arcubase/auth.config.js";
import { env } from "../arcubase/_generated/server.js";
import { createTestEnv, endpoint } from "./harness.js";
import { fixture, line, product, setup, unavailable } from "./fixtures.js";

test("演示初始化仅限开发管理员，六个成员、四岗与独立附加权，重复初始化无副作用", async () => {
  const f = createTestEnv();
  const empty = f.snapshot();
  for (const identity of [
    null,
    { tokenIdentifier: "admin" },
    { tokenIdentifier: "demo|warehouse" },
  ]) {
    await assert.rejects(f.call(identity, "demo.seed", {}), {
      name: "BusinessError",
    });
    assert.deepEqual(f.snapshot(), empty);
  }
  await f.call("admin", "demo.seed", {});
  const state = f.snapshot();
  await f.call("admin", "demo.seed", {});
  assert.deepEqual(f.snapshot(), state);
  const members = f.component("organization", "members");
  assert.deepEqual(
    members.map((m) => m.identityKey).sort(),
    ["warehouse", "buyer", "manager", "sales", "sales2", "inactive"]
      .map((id) => "demo|" + id)
      .sort(),
  );
  const extra = f
    .component("permissions", "roles")
    .find((role) => role.key === "catalog_creator");
  assert.ok(extra);
  const assigned = f
    .component("permissions", "memberRoles")
    .filter((m) => m.roleId === extra._id);
  assert.deepEqual(
    assigned.map((r) => r.memberId),
    [members.find((m) => m.identityKey === "demo|warehouse")!._id],
  );
  assert.deepEqual(
    f
      .component("permissions", "rolePermissions")
      .filter((r) => r.permission === "product.create")
      .map((r) => r.roleId),
    [extra._id],
  );
});

test("受信签发方和受众由部署配置限定，未登录、同名不同主体、错误签发方与离职身份无业务数据", async () => {
  assert.deepEqual(auth.providers, [
    { domain: env.OIDC_ISSUER, applicationID: env.OIDC_CLIENT_ID },
  ]);
  const f = await setup();
  const name = String(
    f
      .component("organization", "members")
      .find((m) => m.identityKey === "demo|buyer")!.name,
  );
  for (const actor of [
    null,
    "inactive",
    {
      tokenIdentifier: "foreign|buyer",
      issuer: "foreign",
      subject: "buyer",
      name,
    },
    {
      tokenIdentifier: "demo|stranger",
      issuer: "demo",
      subject: "stranger",
      name,
    },
  ] as const) {
    const result = await f.call(actor, "session.me");
    assert.equal(
      result.status,
      actor === null ? "unauthenticated" : "unavailable",
    );
    assert.doesNotMatch(
      JSON.stringify(result),
      /permissions|roles|memberId|青松商贸/,
    );
    const denied = await f.deny(actor, "products.list");
    const event = f.audits(denied.requestId)[0];
    assert.equal(event.actorType, "system");
    assert.equal(event.actorId, undefined);
  }
  for (const actor of [
    "warehouse",
    "sales",
    "sales2",
    "manager",
    "buyer",
  ] as const) {
    const result = await f.call(actor, "session.me");
    assert.equal(result.status, "active");
    assert.ok(result.permissions.includes("stock.read"));
    assert.equal(
      result.permissions.includes("product.create"),
      actor === "warehouse",
    );
  }
});

test("权限范围和角色每次调用重核，仓管不得读取价格，其他岗位不得读取仓库流水和盘点", async () => {
  const f = await fixture();
  const po = await f.save("purchase", [line(f.lamp, "3", "142.62")]);
  for (const actor of ["buyer", "manager", "sales"] as const) {
    for (const op of ["ledger.list", "operations.list", "counts.list"])
      await f.deny(actor, op);
    await f.deny(actor, "counts.apply", f.countArgs(f.lamp, "2", "A"));
  }
  await f.deny("warehouse", "purchase.get", { orderId: po.orderId });
  const role = f
    .component("permissions", "roles")
    .find((r) => r.key === "buyer")!;
  const grant = f
    .component("permissions", "rolePermissions")
    .find((r) => r.roleId === role._id && r.permission === "purchase.read")!;
  await f
    .componentDb("permissions")
    .patch("rolePermissions", grant._id, { scope: "department" });
  await f.deny("buyer", "purchase.get", { orderId: po.orderId });
  await f
    .componentDb("permissions")
    .patch("roles", role._id, { status: "disabled" });
  await f.deny(
    "buyer",
    "purchase.confirm",
    f.confirmArgs("purchase", po.orderId),
  );
  assert.equal((await f.call("buyer", "session.me")).status, "unavailable");
});

test("内部采购阈值仅开发管理员可改，旧版本、负值与冒充管理员均拒绝", async () => {
  const f = await setup();
  const op = "settings.setPurchaseThreshold";
  const fn = await endpoint(op);
  assert.ok(fn.isInternal && !fn.isPublic);
  const args = { amount: "7000", expectedVersion: 1 };
  f.one("companySettings", {
    key: "default",
    purchaseThreshold: "5000",
    version: 1,
  });
  for (const actor of [
    null,
    "buyer",
    "manager",
    "warehouse",
    "sales",
    { tokenIdentifier: "admin" },
  ] as const) {
    await f.deny(actor, op, args);
  }
  await f.deny("admin", op, { ...args, amount: "-1" });
  const result = await f.ok("admin", op, args);
  assert.equal(result.version, 2);
  f.one("companySettings", {
    key: "default",
    purchaseThreshold: "7000",
    version: 2,
  });
  await f.deny("admin", op, args);
});

test("敏感访问、写入、拒绝有可追溯目标，日志不含搜索词、商业字段或猜测号，审计失败不交付数据", async () => {
  const f = await fixture();
  const args = f.orderArgs("purchase", [line(f.lamp, "2", "297.83")]);
  const key = f.request();
  const data = await f.ok("buyer", "purchase.save", args, key);
  const event = f.audits(key)[0];
  assert.equal(event.source, "erp");
  assert.equal(event.result, "success");
  assert.deepEqual(
    [event.actorId, event.action],
    [f.member("buyer"), "purchase.save"],
  );
  assert.ok(
    f
      .component("auditlog", "targets")
      .some((t) => t.entryId === event._id && t.targetId === data.orderId),
  );
  await f.ok("buyer", "purchase.get", { orderId: data.orderId });
  await f.list("manager", "purchase.list", { q: "PRIVATE-QUERY" });
  const error = await f.deny("sales", "purchase.get", {
    orderId: "orders_PRIVATE-GUESS",
  });
  assert.equal(error.message, unavailable);
  const rejected = f.audits(error.requestId)[0];
  assert.equal(rejected.result, "failed");
  const targets = f.component("auditlog", "targets");
  assert.ok(
    targets.some(
      (t) =>
        t.entryId === rejected._id &&
        t.targetType === "view" &&
        t.targetId === "purchase",
    ),
  );
  assert.doesNotMatch(
    JSON.stringify([targets, f.component("auditlog", "entries")]),
    /PRIVATE-|297\.83|595\.66|远洲照明|松石设计|demo\||unitPrice|partnerId|tokenIdentifier/,
  );
  await f.rollback(
    "buyer",
    "purchase.get",
    { orderId: data.orderId },
    (e) => e.instance === "auditlog" && e.table === "targets",
  );
});

test("非法请求号不占回执，不回写原始非法字符串到审计", async () => {
  const f = await setup();
  for (const requestId of ["", "x ".repeat(2), "含中文", "x".repeat(129)]) {
    const state = f.snapshot(false);
    const n = f.component("auditlog", "entries").length;
    const result = await f.call("warehouse", "products.create", {
      ...product,
      requestId,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(f.snapshot(false), state);
    const events = f.component("auditlog", "entries").slice(n);
    assert.equal(events.length, 1);
    assert.notEqual(events[0].requestId, requestId);
  }
  await f.ok("warehouse", "products.create", product, "x".repeat(128));
});

test("R1 销售、采购、作业、流水无可见记录与无权访问时返回相同的空标识", async () => {
  const f = await fixture();
  await f.save("sales", [line(f.stand, "1")], "sales2");
  const mismatches: string[] = [];
  for (const [view, reader, outsider] of [
    ["sales", "sales", "buyer"],
    ["purchase", "buyer", "sales"],
    ["operations", "warehouse", "sales"],
    ["ledger", "warehouse", "sales"],
  ] as const) {
    assert.deepEqual(await f.list(reader, view + ".list"), []);
    const denied = await f.call(outsider, "session.watch", { view });
    assert.equal(denied, "");
    if ((await f.call(reader, "session.watch", { view })) !== denied)
      mismatches.push(view);
  }
  assert.deepEqual(mismatches, [], "授权列表为空时仍返回非空标识的视图");
});

test("销售订阅不因他人订单、读取审计或回执变化，归属改变后立即失去原单", async () => {
  const f = await fixture();
  const watch = () => f.call("sales", "session.watch", { view: "sales" });
  const empty = await watch();
  const other = await f.save("sales", [line(f.lamp, "2")], "sales2");
  assert.equal(await watch(), empty);
  const own = await f.save("sales", [line(f.lamp, "2")]);
  const visible = await watch();
  assert.notEqual(visible, empty);
  assert.doesNotMatch(visible, /orders_|SO0|松石设计/);
  await f.list("sales", "sales.list");
  await f.ok("sales", "requests.lookup", { operation: "sales.save" });
  await f.ok("sales2", "sales.confirm", f.orderVersion(other.orderId));
  assert.equal(await watch(), visible);
  await f.db.patch("orders", own.orderId, { owner: f.member("sales2") });
  assert.equal(await watch(), empty);
  const before = f.snapshot();
  assert.equal(await f.call("buyer", "session.watch", { view: "sales" }), "");
  assert.equal(await f.call(null, "session.watch", { view: "sales" }), "");
  assert.deepEqual(f.snapshot(), before);
});

test("结存、作业和履约订阅响应仅预占变化，完成后流水订阅更新", async () => {
  const f = await fixture();
  const sale = await f.order("sales", [line(f.stand, "2")]);
  await f.count(f.stand, "2");
  const watch = (view: string) =>
    f.call(view === "sales" ? "sales" : "warehouse", "session.watch", { view });
  const views = ["stock", "operations", "sales", "ledger"];
  const before = await Promise.all(views.map(watch));
  await f.reserve(sale.pickingId);
  const reserved = await Promise.all(views.map(watch));
  for (const i of [0, 1, 2]) assert.notEqual(reserved[i], before[i], views[i]);
  assert.equal(reserved[3], before[3]);
  await f.post(sale.pickingId, [[{ qty: "2" }]]);
  assert.notEqual(await watch("ledger"), reserved[3]);
});
