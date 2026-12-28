import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, lot } from "./fixtures.js";

test("跨仓调拨预占和预测、两端流水定位，保留原订单且不产生订单行", async () => {
  const f = await fixture();
  const po = await f.order("purchase", [line(f.lamp, "7")]);
  await f.post(po.pickingId, [[lot("7")]]);
  const orders = f.rows("orders"),
    lines = f.rows("orderLines");
  const id = await f.transfer(f.lamp, "3");
  const job = f.one("pickings", {
    _id: id,
    kind: "内部调拨",
    fromId: f.source,
    toId: f.dest,
    orderId: undefined,
  });
  const move = f.one("moves", {
    pickingId: id,
    orderLineId: undefined,
    demand: "3",
  });
  await f.stock(f.a, f.lamp, "7", "3", "4");
  await f.stock(f.b, f.lamp, "0", "0", "3");
  await f.reserve(id);
  await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(id, [[lot("4")]]),
  );
  await f.post(id, [[lot("3")]]);
  await f.stock(f.a, f.lamp, "4", "0", "4");
  await f.stock(f.b, f.lamp, "3", "0", "3");
  assert.deepEqual(f.rows("orders"), orders);
  assert.deepEqual(f.rows("orderLines"), lines);
  const detail = f.one("moveDetails", {
    moveId: move._id,
    phase: "完成",
    qty: "3",
  });
  for (const warehouseId of [f.a, f.b]) {
    const rows = await f.list("warehouse", "ledger.list", {
      warehouseId,
      q: job.no.toLowerCase(),
    });
    assert.deepEqual(
      rows.map((r) => [r.pickingId, r.detailId]),
      [[id, detail._id]],
    );
  }
  await f.deny("warehouse", "returns.create", f.returnArgs(id, "1"));
});

test("同仓、非库存、空仓、错批、拆行累计超在手与非来源仓单件均拒绝", async () => {
  const f = await fixture();
  for (const args of [
    { ...f.transferArgs(f.lamp, "1"), toWarehouseId: f.a },
    f.transferArgs(f.service, "1"),
    f.transferArgs(f.bag, "1"),
    f.transferArgs(f.serial, "0.2"),
    f.transferArgs(f.lamp, "0"),
  ]) {
    await f.deny("warehouse", "operations.transfer", args);
  }
  await f.deny("buyer", "operations.transfer", f.transferArgs(f.lamp, "3"));
  const id = await f.transfer(f.lamp, "3");
  await f.stock(f.a, f.lamp, "0", "0", "-3");
  await f.stock(f.b, f.lamp, "0", "0", "3");
  await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(id, [[lot("3")]]),
  );
  await f.count(f.lamp, "2", "A");
  await f.reserve(id);
  for (const details of [[lot("3", "B")], [lot("1"), lot("2")]]) {
    await f.deny("warehouse", "operations.validate", f.postArgs(id, [details]));
  }
  await f.count(f.serial, "1", "S1", f.b);
  const serial = await f.transfer(f.serial, "1");
  await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(serial, [[lot("1", "S1")]]),
  );
  assert.ok(
    f
      .rows("moveDetails")
      .filter((d) => d.phase === "完成")
      .every((d) => !!f.one("moves", { _id: d.moveId }).adjustmentId),
  );
});
