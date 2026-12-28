import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line } from "./fixtures.js";

test("盘盈、盘亏和零差异，流水仅关联调整号，空白与实盘零区分", async () => {
  const f = await fixture();
  const before = await f.list("warehouse", "counts.list", {
    warehouseId: f.a,
    q: "LAMP-BK",
  });
  assert.equal(before.length, 1);
  assert.deepEqual(
    [before[0].skuId, before[0].base, before[0].balanceVersion],
    [f.lamp, "0", 0],
  );
  for (const actual of ["", " ", "-1", "NaN"]) {
    await f.deny("warehouse", "counts.apply", f.countArgs(f.lamp, actual, "A"));
  }
  for (const id of [f.bag, f.service])
    await f.deny("warehouse", "counts.apply", f.countArgs(id, "1"));
  await f.deny("warehouse", "counts.apply", f.countArgs(f.lamp, "1"));
  const gain = await f.count(f.lamp, "4", "A");
  f.one("moves", {
    adjustmentId: gain.adjustmentId,
    fromId: f.adjustment,
    toId: f.source,
    demand: "4",
    pickingId: undefined,
  });
  const loss = await f.count(f.lamp, "3", "A");
  assert.equal(loss.difference, "-1");
  const record = f.one("adjustments", {
    _id: loss.adjustmentId,
    base: "4",
    actual: "3",
    appliedBy: f.member("warehouse"),
  });
  const move = f.one("moves", {
    adjustmentId: record._id,
    fromId: f.source,
    toId: f.adjustment,
    demand: "1",
    orderLineId: undefined,
  });
  f.one("moveDetails", { moveId: move._id, phase: "完成", qty: "1" });
  const ledger = await f.list("warehouse", "ledger.list", { q: record.no });
  assert.deepEqual(
    ledger.map((r) => [r.adjustmentId, r.pickingId, r.fromId, r.toId, r.qty]),
    [[record._id, undefined, f.source, f.adjustment, "1"]],
  );
  const root = f.snapshot().get("root");
  const same = await f.count(f.lamp, "3", "A");
  assert.equal(same.difference, "0");
  assert.equal(same.adjustmentId, undefined);
  assert.deepEqual(f.snapshot().get("root"), root);
  await f.count(f.lamp, "0", "A");
  await f.stock(f.a, f.lamp, "0", "0", "0");
  assert.equal(f.rows("pickings").length, 0);
  assert.equal(f.rows("adjustments").length, 3);
  assert.equal(f.rows("moves").length, 3);
});

test("单件实盘只允许零或一，同一号码不可跨仓重复", async () => {
  const f = await fixture();
  for (const n of ["2", "0.5"])
    await f.deny("warehouse", "counts.apply", f.countArgs(f.serial, n, "S"));
  await f.count(f.serial, "1", "S");
  await f.deny(
    "warehouse",
    "counts.apply",
    f.countArgs(f.serial, "1", "S", f.b),
  );
  await f.count(f.serial, "0", "S");
  await f.count(f.serial, "1", "S", f.b);
  await f.stock(f.b, f.serial, "1", "0", "1");
});

test("同底数竞争，余额变化后还原仍拒绝旧版本，刷新后可提交", async () => {
  const f = await fixture();
  const old = f.countArgs(f.lamp, "4", "A");
  await f.compete("warehouse", "counts.apply", old);
  const draft = f.countArgs(f.lamp, "3", "A");
  await f.count(f.lamp, "0", "A");
  await f.deny("warehouse", "counts.apply", old);
  await f.deny("warehouse", "counts.apply", draft);
  await f.count(f.lamp, "4", "A");
  await f.deny("warehouse", "counts.apply", draft);
  const fresh = f.countArgs(f.lamp, draft.actual, "A");
  assert.ok(fresh.balanceVersion > draft.balanceVersion);
  await f.deny("warehouse", "counts.apply", { ...fresh, base: "1" });
  await f.ok("warehouse", "counts.apply", fresh);
  await f.stock(f.a, f.lamp, "3", "0", "3");
});

test("盘亏先保留早单，后单部分预占再转等待，作业版本同步失效", async () => {
  const f = await fixture();
  await f.count(f.lamp, "6", "A");
  const first = await f.order("sales", [line(f.lamp, "3")]);
  const last = await f.order("sales", [line(f.lamp, "3")]);
  const stale = f.version(last.pickingId);
  await f.count(f.lamp, "4", "A");
  f.one("moveDetails", {
    moveId: f.moves(first.pickingId)[0]._id,
    phase: "预占",
    qty: "3",
  });
  f.one("moveDetails", {
    moveId: f.moves(last.pickingId)[0]._id,
    phase: "预占",
    qty: "1",
  });
  assert.equal(f.moves(last.pickingId)[0].state, "部分预占");
  await f.deny("warehouse", "operations.reserve", stale);
  await f.count(f.lamp, "2", "A");
  f.one("pickings", { _id: last.pickingId, status: "等待" });
  f.one("pickings", { _id: first.pickingId, status: "就绪" });
  assert.deepEqual(
    f
      .rows("moveDetails")
      .filter((d) => d.phase === "预占")
      .map((d) => [d.moveId, d.qty]),
    [[f.moves(first.pickingId)[0]._id, "2"]],
  );
  await f.stock(f.a, f.lamp, "2", "2", "-4");
});

test("Additional lots and serials start at zero and leave previous numbers intact", async () => {
  const f = await fixture();
  for (const skuId of [f.lamp, f.serial]) {
    for (const trackingCode of ["A", "B"]) {
      await f.ok("warehouse", "counts.apply", {
        skuId,
        warehouseId: f.a,
        trackingCode,
        actual: "1",
        base: "0",
        balanceVersion: 0,
      });
    }
    const rows = await f.list("warehouse", "counts.list", { warehouseId: f.a });
    assert.deepEqual(
      rows
        .filter((r) => r.skuId === skuId)
        .map((r) => [r.trackingCode, r.base]),
      [
        ["A", "1"],
        ["B", "1"],
      ],
    );
  }
});
