import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, unavailable } from "./fixtures.js";

for (const [actor, price, status] of [
  ["buyer", "4999.99", "已确认"],
  ["buyer", "4999.999", "已确认"],
  ["buyer", "5000", "待审批"],
  ["buyer", "6000", "待审批"],
  ["manager", "6000", "已确认"],
] as const)
  test(actor + " 确认 " + price + " 元 → " + status, async () => {
    const f = await fixture();
    const result = await f.order("purchase", [line(f.lamp, "1", price)], actor);
    assert.equal(result.status, status);
    const po = f.one("orders", {
      _id: result.orderId,
      threshold: "5000",
      owner: f.member(actor),
      status,
    });
    const pending = status === "待审批";
    const processes = f.component("purchaseWorkflow", "processes");
    assert.equal(processes.length, pending ? 1 : 0);
    assert.equal(f.rows("pickings").length, pending ? 0 : 1);
    const detail = await f.ok("manager", "purchase.get", { orderId: po._id });
    assert.equal(detail.canApprove, pending);
    assert.equal(detail.total, price);
    if (pending) {
      assert.equal(processes[0]._id, po.processId);
      assert.equal(processes[0].owner, f.member("buyer"));
      assert.deepEqual(JSON.parse(String(processes[0].state)).data, {
        orderId: po._id,
      });
      const inbox = f.component("purchaseWorkflow", "tasks");
      assert.equal(inbox.length, 1);
      assert.deepEqual(
        [inbox[0].processId, inbox[0].assignee, inbox[0].status],
        [po.processId, "manager", "pending"],
      );
      await f.deny("buyer", "purchase.approve", f.orderVersion(po._id));
    } else {
      f.one("moves", {
        pickingId: result.pickingId,
        fromId: f.supplier,
        toId: f.source,
        demand: "1",
      });
    }
    await f.stock(f.a, f.lamp, "0", "0", pending ? "0" : "1");
    await f.deny(actor, "purchase.confirm", f.confirmArgs("purchase", po._id));
  });

test("设置版本冲突和原阈值快照，经理并发审批仅完成一个流程、派一张收货单", async () => {
  const f = await fixture();
  const lines = [line(f.lamp, "20", "300")];
  const old = await f.order("purchase", lines);
  const draft = await f.save("purchase", lines);
  const stale = f.confirmArgs("purchase", draft.orderId);
  await f.ok("admin", "settings.setPurchaseThreshold", {
    amount: "7000",
    expectedVersion: 1,
  });
  await f.deny("buyer", "purchase.confirm", stale);
  const next = await f.ok(
    "buyer",
    "purchase.confirm",
    f.confirmArgs("purchase", draft.orderId),
  );
  f.one("orders", { _id: next.orderId, status: "已确认", threshold: "7000" });
  const pending = await f.list("manager", "purchase.list", {
    q: old.no.toLowerCase(),
    status: "待审批",
  });
  assert.deepEqual(
    pending.map((p) => p.orderId),
    [old.orderId],
  );
  const detail = await f.ok("manager", "purchase.get", {
    orderId: old.orderId,
  });
  assert.deepEqual(
    [detail.threshold, detail.purchaseThreshold, detail.canApprove],
    ["5000", "7000", true],
  );
  const approved = await f.compete(
    "manager",
    "purchase.approve",
    f.orderVersion(old.orderId),
  );
  const record = f.one("orders", {
    _id: old.orderId,
    no: old.no,
    threshold: "5000",
    status: "已确认",
    approvedBy: f.member("manager"),
  });
  assert.ok(record.approvedAt);
  const job = f.one("pickings", { orderId: old.orderId, relation: "首次" });
  assert.equal(job._id, approved.pickingId);
  assert.equal(
    f.component("purchaseWorkflow", "processes")[0].status,
    "completed",
  );
  assert.ok(
    !f
      .component("purchaseWorkflow", "tasks")
      .some((t) => t.status === "pending"),
  );
  await f.deny("manager", "purchase.approve", f.orderVersion(old.orderId));
  const denied = await f.deny("sales", "purchase.get", {
    orderId: old.orderId,
  });
  assert.equal(denied.message, unavailable);
  await f.stock(f.a, f.lamp, "0", "0", "40");
});

test("服务参与精确金额，纯服务无收货，混合单只派实物", async () => {
  const f = await fixture();
  const pure = await f.order("purchase", [line(f.service, "2", "100")]);
  assert.equal(pure.pickingId, undefined);
  assert.equal(f.rows("moves").length, 0);
  const mixed = await f.order("purchase", [
    line(f.lamp, "3", "0.1"),
    line(f.service, "1", "4999.7"),
  ]);
  assert.equal(mixed.status, "待审批");
  const receipt = await f.approve(mixed.orderId);
  assert.deepEqual(
    f.moves(receipt.pickingId).map((m) => m.skuId),
    [f.lamp],
  );
  f.one("orderLines", { skuId: f.service, orderId: mixed.orderId, net: "0" });
});

test("流程启动后和审批派单中断，根库与流程、审计、回执全部回滚，同键重试", async () => {
  const f = await fixture();
  const draft = await f.save("purchase", [line(f.lamp, "20", "300")]);
  await f.rollback(
    "buyer",
    "purchase.confirm",
    f.confirmArgs("purchase", draft.orderId),
    (e) =>
      e.table === "orders" && e.row.status === "待审批" && !!e.row.processId,
  );
  await f.rollback(
    "manager",
    "purchase.approve",
    f.orderVersion(draft.orderId),
    (e) => e.table === "moves" && e.op === "insert",
  );
  f.one("pickings", { orderId: draft.orderId });
  assert.equal(f.component("purchaseWorkflow", "processes").length, 1);
});

test("审批任务与岗位不匹配不得派单", async () => {
  const f = await fixture();
  const draft = await f.order("purchase", [line(f.lamp, "20", "300")]);
  const task = f.component("purchaseWorkflow", "tasks")[0];
  await f
    .componentDb("purchaseWorkflow")
    .patch("tasks", task._id, { assignee: "buyer" });
  await f.deny("manager", "purchase.approve", f.orderVersion(draft.orderId));
  assert.equal(f.rows("pickings").length, 0);
});

test("经理查看待办后撤销审批权，不得沿用旧权限通过原单或直接确认超额采购", async () => {
  const f = await fixture();
  const lines = [line(f.lamp, "20", "300")];
  const po = await f.order("purchase", lines);
  const { orderId } = po;
  assert.equal(
    (await f.ok("manager", "purchase.get", { orderId })).canApprove,
    true,
  );
  const grant = f
    .component("permissions", "rolePermissions")
    .find((p) => p.permission === "purchase.approve")!;
  await f.componentDb("permissions").delete("rolePermissions", grant._id);
  assert.equal(
    (await f.ok("manager", "purchase.get", { orderId })).canApprove,
    false,
  );
  await f.deny("manager", "purchase.approve", f.orderVersion(orderId));
  assert.equal((await f.order("purchase", lines, "manager")).status, "待审批");
  assert.equal(f.rows("pickings").length, 0);
});
