import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, lot } from "./fixtures.js";

test("同一 SKU 两行按各自订单行预占，连续检查不多占、不动在手", async () => {
  const f = await fixture();
  await f.count(f.lamp, "12", "A");
  const { pickingId, orderId } = await f.order("sales", [
    line(f.lamp, "7"),
    line(f.lamp, "8"),
  ]);
  const moves = f.moves(pickingId);
  assert.deepEqual(
    moves.map((m) => m.orderLineId),
    f
      .rows("orderLines")
      .filter((l) => l.orderId === orderId)
      .map((l) => l._id),
  );
  assert.deepEqual(
    moves.map((m) => m.state),
    ["全部预占", "部分预占"],
  );
  for (let i = 0; i < 2; i++) {
    const data = await f.reserve(pickingId);
    assert.deepEqual(
      data.lines.map((l: { reserved: string; shortage: string }) => [
        l.reserved,
        l.shortage,
      ]),
      [
        ["7", "0"],
        ["5", "3"],
      ],
    );
    await f.stock(f.a, f.lamp, "12", "12", "-3");
  }
  assert.deepEqual(
    f
      .rows("moveDetails")
      .filter((d) => d.phase === "预占")
      .map((d) => d.qty),
    ["7", "5"],
  );
  await f.post(pickingId, [[{ qty: "0" }], [lot("4")]], "cancel");
  assert.deepEqual(
    f.rows("orderLines").map((r) => r.net),
    ["0", "4"],
  );
  assert.deepEqual(
    f.moves(pickingId).map((m) => m.state),
    ["取消", "完成"],
  );
  await f.stock(f.a, f.lamp, "8", "0", "8");
  assert.ok(!f.rows("moveDetails").some((d) => d.phase === "预占"));
});

test("两单争同一件，至多一笔预占，另一单仍等待", async () => {
  const f = await fixture();
  const ids = [];
  for (const actor of ["sales", "sales2"] as const)
    ids.push((await f.order("sales", [line(f.stand, "1")], actor)).pickingId);
  await f.count(f.stand, "1");
  const results = await Promise.all(ids.map((id) => f.reserve(id)));
  assert.deepEqual(
    results.map((r) => r.status).sort(),
    ["就绪", "等待"].sort(),
  );
  f.one("moveDetails", { skuId: f.stand, phase: "预占", qty: "1" });
  await f.stock(f.a, f.stand, "1", "1", "-1");
  assert.equal((await f.list("warehouse", "ledger.list")).length, 1);
});

test("在手三件手填实发四件，审计记录实发与前后值，负数无法自动分配", async () => {
  const f = await fixture();
  await f.count(f.lamp, "3", "A");
  const { pickingId } = await f.order("sales", [line(f.lamp, "4")]);
  const key = f.request();
  await f.ok(
    "warehouse",
    "operations.validate",
    f.postArgs(pickingId, [[lot("4")]]),
    key,
  );
  await f.stock(f.a, f.lamp, "-1", "0", "-1");
  const events = f.audits(key);
  assert.ok(
    events.some((e) => {
      const d = e.details as Record<string, unknown>;
      return d && d.before === "3" && d.after === "-1" && d.qty === "4";
    }),
    JSON.stringify(events),
  );
  const next = await f.order("sales", [line(f.lamp, "2")]);
  assert.equal((await f.reserve(next.pickingId)).status, "等待");
  await f.stock(f.a, f.lamp, "-1", "0", "-3");
});
