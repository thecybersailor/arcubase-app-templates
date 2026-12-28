import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, lot, product } from "./fixtures.js";
import type { Actor } from "./harness.js";

test("W1–W12 以原键核对原结果，原版本重放只追加复核审计", async () => {
  const f = await fixture();
  async function write(
    actor: Actor,
    operation: string,
    args: Record<string, unknown>,
  ) {
    const key = f.request();
    const targetId = args.orderId ?? args.pickingId;
    const lookup = targetId ? { operation, targetId } : { operation };
    const first = await f.ok(actor, operation, args, key);
    const state = f.snapshot(false);
    const found = await f.ok(actor, "requests.lookup", lookup, key);
    assert.deepEqual(found, { status: "succeeded", result: first }, operation);
    assert.deepEqual(await f.ok(actor, operation, args, key), first, operation);
    assert.deepEqual(f.snapshot(false), state, operation);
    const receipts = f.receipts(key);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].status, "succeeded");
    const writes = f.audits(key).filter((r) => r.action === operation);
    assert.deepEqual(
      writes.map((r) => (r.details as Record<string, unknown>).outcome),
      ["succeeded", "replayed"],
      operation,
    );
    return first;
  }
  await write("warehouse", "products.create", product);
  const draft = await write(
    "buyer",
    "purchase.save",
    f.orderArgs("purchase", [line(f.lamp, "20", "300")]),
  );
  await write(
    "buyer",
    "purchase.confirm",
    f.confirmArgs("purchase", draft.orderId),
  );
  const receipt = await write(
    "manager",
    "purchase.approve",
    f.orderVersion(draft.orderId),
  );
  const quote = await write(
    "sales",
    "sales.save",
    f.orderArgs("sales", [line(f.lamp, "10")]),
  );
  const out = await write(
    "sales",
    "sales.confirm",
    f.orderVersion(quote.orderId),
  );
  await write(
    "warehouse",
    "operations.validate",
    f.postArgs(receipt.pickingId, [[lot("20")]]),
  );
  await write("warehouse", "operations.reserve", f.version(out.pickingId));
  await write(
    "warehouse",
    "operations.validate",
    f.postArgs(out.pickingId, [[lot("10")]]),
  );
  const reverse = await write(
    "warehouse",
    "returns.create",
    f.returnArgs(out.pickingId, "2"),
  );
  await write("warehouse", "returns.validate", f.version(reverse.pickingId));
  await write("warehouse", "operations.transfer", f.transferArgs(f.lamp, "1"));
  await write("warehouse", "counts.apply", f.countArgs(f.lamp, "10", "A"));
});

test("处理中只返回状态，同键按成员、操作与目标隔离，同值小数规范化，换行序拒绝", async () => {
  const f = await fixture();
  const key = f.request(),
    operation = "sales.save";
  const args = f.orderArgs("sales", [line(f.lamp, "1", "3"), line(f.bag, "2")]);
  const own = await f.ok("sales", operation, args, key);
  const same = {
    ...args,
    lines: [line(f.lamp, "1.0", "3.00"), line(f.bag, "2")],
  };
  assert.deepEqual(await f.ok("sales", operation, same, key), own);
  await f.deny(
    "sales",
    operation,
    { ...args, lines: [...args.lines].reverse() },
    key,
  );
  assert.deepEqual(
    await f.ok("sales2", "requests.lookup", { operation }, key),
    { status: "not_found" },
  );
  const other = await f.ok("sales2", operation, args, key);
  assert.notEqual(other.orderId, own.orderId);
  const draft = await f.save("sales", [line(f.lamp, "2")]);
  for (const orderId of [own.orderId, draft.orderId]) {
    const result = await f.ok(
      "sales",
      "sales.confirm",
      f.orderVersion(orderId),
      key,
    );
    assert.deepEqual(
      await f.ok(
        "sales",
        "requests.lookup",
        { operation: "sales.confirm", targetId: orderId },
        key,
      ),
      { status: "succeeded", result },
    );
  }
  assert.equal(f.receipts(key).length, 4);
  const ticket = f.receipts(key)[0];
  const pending = f.request();
  await f.componentDb("idempotency").insert("idempotencyRecords", {
    operation: ticket.operation,
    scope: ticket.scope,
    key: pending,
    status: "processing",
    attemptCount: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  assert.deepEqual(
    await f.ok("sales", "requests.lookup", { operation }, pending),
    { status: "processing" },
  );
  await f.deny("sales", operation, args, pending);
});

test("归属变更后原调用人不能核对或重放已保存、已确认的销售单", async () => {
  const f = await fixture();
  const save = f.request(),
    confirm = f.request();
  const args = f.orderArgs("sales", [line(f.lamp, "3")]);
  const { orderId } = await f.ok("sales", "sales.save", args, save);
  const version = f.orderVersion(orderId);
  await f.ok("sales", "sales.confirm", version, confirm);
  await f.db.patch("orders", orderId, { owner: f.member("sales2") });
  await f.deny("sales", "requests.lookup", { operation: "sales.save" }, save);
  await f.deny(
    "sales",
    "requests.lookup",
    { operation: "sales.confirm", targetId: orderId },
    confirm,
  );
  await f.deny("sales", "sales.save", args, save);
  await f.deny("sales", "sales.confirm", version, confirm);
});
