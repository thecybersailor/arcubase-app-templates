import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, lot } from "./fixtures.js";

test("原发十件，两次各退六件仅一单可建，待验与已退共同占用额度，退尽后拒绝", async () => {
  const f = await fixture();
  await f.count(f.lamp, "10", "A");
  const { orderId, pickingId: id } = await f.order("sales", [
    line(f.lamp, "10"),
  ]);
  const reserved = f.one("moveDetails", { phase: "预占" });
  await f.deny("warehouse", "returns.create", {
    ...f.version(id),
    detailId: reserved._id,
    qty: "1",
  });
  await f.post(id, [[lot("10")]]);
  const args = f.returnArgs(id, "6");
  const original = f.one("moveDetails", { _id: args.detailId });
  await f.deny("warehouse", "returns.create", { ...args, offset: true });
  await f.deny("warehouse", "returns.create", {
    ...args,
    detailId: f.rows("moveDetails")[0]._id,
  });
  const reverse = await f.compete("warehouse", "returns.create", args);
  const rid = reverse.pickingId;
  const parent = f.moves(id)[0];
  f.one("moves", {
    pickingId: rid,
    demand: "6",
    originMoveId: parent._id,
    originDetailId: args.detailId,
    orderLineId: parent.orderLineId,
    fromId: f.customer,
    toId: f.source,
  });
  await f.deny("warehouse", "returns.create", f.returnArgs(id, "6"));
  const remaining = async () =>
    (await f.ok("warehouse", "operations.get", { pickingId: id })).lines[0]
      .details[0].returnable;
  assert.equal(await remaining(), "4");
  await f.net("sales", orderId, "10", "10");
  await f.stock(f.a, f.lamp, "0", "0", "6");
  await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(rid, [[lot("6", "B")]]),
  );
  await f.finishReturn(rid);
  assert.equal(await remaining(), "4");
  await f.deny("warehouse", "returns.validate", f.version(rid));
  await f.deny("warehouse", "returns.create", f.returnArgs(rid, "1"));
  await f.deny("warehouse", "returns.create", f.returnArgs(id, "5"));
  const last = await f.reverse(id, "4");
  await f.finishReturn(last);
  assert.equal(await remaining(), "0");
  await f.deny("warehouse", "returns.create", f.returnArgs(id, "1"));
  await f.net("sales", orderId, "10", "0");
  await f.stock(f.a, f.lamp, "10", "0", "10");
  assert.deepEqual(f.one("moveDetails", { _id: args.detailId }), original);
});

for (const offset of [true, false])
  test("采购退二件，冲减=" + offset + "，库存均减少二件", async () => {
    const f = await fixture();
    const { orderId, pickingId: id } = await f.order("purchase", [
      line(f.lamp, "4"),
    ]);
    await f.post(id, [[lot("4")]]);
    await f.deny("warehouse", "returns.create", f.returnArgs(id, "2"));
    const rid = await f.reverse(id, "2", offset);
    await f.stock(f.a, f.lamp, "4", "2", "2");
    await f.net("purchase", orderId, "4", "4");
    const key = f.request(),
      args = f.version(rid);
    const first = await f.ok("warehouse", "returns.validate", args, key);
    assert.deepEqual(
      await f.ok("warehouse", "returns.validate", args, key),
      first,
    );
    await f.net("purchase", orderId, "4", offset ? "2" : "4");
    await f.stock(f.a, f.lamp, "2", "0", "2");
    assert.equal(f.balance(f.lamp, f.supplier, "A")?.onHand, "-2");
    assert.equal(f.rows("moveDetails").length, 2);
  });

test("采购退货仅取原批，其他批次库存充足也不能替代，失败保留待验单和额度", async () => {
  const f = await fixture();
  const { pickingId: id } = await f.order("purchase", [line(f.lamp, "4")]);
  await f.post(id, [[lot("4")]]);
  await f.count(f.lamp, "1", "A");
  await f.count(f.lamp, "8", "B");
  const rid = await f.reverse(id, "3", true);
  assert.equal(f.balance(f.lamp, f.source, "A")?.reserved, "1");
  assert.equal(f.balance(f.lamp, f.source, "B")?.reserved, "0");
  await f.deny("warehouse", "returns.validate", f.version(rid));
  await f.deny("warehouse", "returns.create", f.returnArgs(id, "2", true));
  await f.count(f.lamp, "3", "A");
  await f.finishReturn(rid);
  assert.equal(f.balance(f.lamp, f.source, "A")?.onHand, "0");
  assert.equal(f.balance(f.lamp, f.source, "B")?.onHand, "8");
});
