import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, lot } from "./fixtures.js";

test("全空、漏行、重复行、外单行、缺批号、非法追踪和未选余量均不记账", async () => {
  const f = await fixture();
  const { pickingId: id } = await f.order("purchase", [
    line(f.lamp, "4"),
    line(f.stand, "1"),
  ]);
  const other = await f.order("purchase", [line(f.stand, "1")]);
  const args = f.postArgs(id, [[lot("4")], [{ qty: "1" }]]);
  const [first, second] = args.lines;
  for (const lines of [
    [first],
    [first, first],
    [first, { ...second, moveId: f.moves(other.pickingId)[0]._id }],
  ]) {
    await f.deny("warehouse", "operations.validate", { ...args, lines });
  }
  for (const details of [
    [[], []],
    [[{ qty: "4" }], []],
    [[lot("4", " ")], []],
    [[lot("-1")], []],
    [[lot("4")], [lot("1")]],
  ]) {
    await f.deny(
      "warehouse",
      "operations.validate",
      f.postArgs(id, details, "cancel"),
    );
  }
  const result = await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(id, [[lot("1")], []]),
  );
  assert.match(result.message, /3/);
  await f.deny("warehouse", "operations.reserve", f.version(id));
  await f.deny("sales", "operations.validate", args);
  assert.equal(f.rows("moveDetails").length, 0);
  assert.equal(f.rows("quants").length, 0);
});

test("同规格两行分批实收、零实绩、连续欠单、取消余量，各行独立回写", async () => {
  const f = await fixture();
  const { pickingId: id, orderId } = await f.order("purchase", [
    line(f.lamp, "6"),
    line(f.lamp, "5"),
  ]);
  const initial = f.moves(id);
  const { backorderId: child } = await f.post(
    id,
    [[lot("2"), lot("1", "B")], []],
    "create",
  );
  const filtered = await f.ok("warehouse", "operations.list", {
    kind: "欠单",
    status: "就绪",
  });
  assert.deepEqual(filtered.stats, { all: 2, waiting: 0, ready: 1, done: 1 });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.rows[0].pickingId, child);
  const parentView = await f.ok("warehouse", "operations.get", {
    pickingId: id,
  });
  const childView = await f.ok("warehouse", "operations.get", {
    pickingId: child,
  });
  assert.equal(parentView.children[0].pickingId, child);
  assert.equal(childView.parent.pickingId, id);
  assert.deepEqual(
    parentView.lines[0].details.map(
      (d: { trackingCode: string; returnable: string }) => [
        d.trackingCode,
        d.returnable,
      ],
    ),
    [
      ["A", "2"],
      ["B", "1"],
    ],
  );
  assert.deepEqual(
    f.moves(id).map((m) => [m.demand, m.state]),
    [
      ["6", "完成"],
      ["5", "取消"],
    ],
  );
  assert.deepEqual(
    f.moves(child).map((m) => [m.demand, m.splitFromId, m.orderLineId]),
    initial.map((m, i) => [i ? "5" : "3", m._id, m.orderLineId]),
  );
  const stock = await f.list("buyer", "stock.list", {
    skuId: f.lamp,
    warehouseId: f.a,
  });
  assert.deepEqual(
    stock.map((r) => [r.trackingCode, r.onHand, r.forecast]),
    [
      ["A", "2", "11"],
      ["B", "1", "11"],
    ],
  );
  const { backorderId: last } = await f.post(
    child,
    [[lot("3")], [lot("1", "B")]],
    "create",
  );
  f.one("moves", {
    pickingId: last,
    splitFromId: f.moves(child)[1]._id,
    demand: "4",
  });
  await f.post(last, [[lot("2", "B")]], "cancel");
  assert.equal(f.rows("pickings").length, 3);
  assert.deepEqual(
    f.rows("orderLines").map((l) => [l.qty, l.net]),
    [
      ["6", "6"],
      ["5", "3"],
    ],
  );
  const detail = await f.ok("buyer", "purchase.get", { orderId });
  assert.deepEqual(
    detail.pickings.map((p: { relation: string }) => p.relation),
    ["首次", "欠单", "欠单"],
  );
  for (const [code, n] of [
    ["A", "5"],
    ["B", "4"],
  ]) {
    assert.equal(f.balance(f.lamp, f.source, code)?.onHand, n);
    assert.equal(f.balance(f.lamp, f.supplier, code)?.onHand, "-" + n);
  }
  const rows = await f.list("warehouse", "stock.list", {
    skuId: f.lamp,
    warehouseId: f.a,
  });
  assert.deepEqual(
    rows.map((r) => r.forecast),
    ["9", "9"],
  );
  await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(id, [[lot("6")], [lot("5")]]),
  );
});

test("单件每号一件，整单跨行去重、跨仓在库唯一，不能发不存在的单件", async () => {
  const f = await fixture();
  const lines = [line(f.serial, "1"), line(f.serial, "1")];
  const { pickingId: id } = await f.order("purchase", lines);
  for (const details of [
    [[lot("1", "S1")], [lot("1", " S1 ")]],
    [[lot("2", "S2")], [lot("1", "S1")]],
  ]) {
    await f.deny("warehouse", "operations.validate", f.postArgs(id, details));
  }
  await f.post(id, [[lot("1", "S1")], [lot("1", "S2")]]);
  const second = await f.order("purchase", lines, "buyer", f.b);
  await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(second.pickingId, [[lot("1", "S3")], [lot("1", "S2")]]),
  );
  const out = await f.order("sales", [line(f.serial, "1")]);
  await f.deny(
    "warehouse",
    "operations.validate",
    f.postArgs(out.pickingId, [[lot("1", "S3")]]),
  );
  await f.post(out.pickingId, [[lot("1", "S1")]]);
  assert.equal(f.balance(f.serial, f.source, "S1")?.onHand, "0");
});

test("发货要求实际键的当前底数，缺失、重复、变化均拒绝，竞争验证只完成一次", async () => {
  const f = await fixture();
  const { pickingId: id } = await f.order("sales", [line(f.lamp, "1")]);
  const old = f.postArgs(id, [[lot("1")]]);
  for (const balances of [
    [],
    [...old.balances, ...old.balances],
    [{ ...old.balances[0], trackingCode: "B" }],
  ]) {
    await f.deny("warehouse", "operations.validate", { ...old, balances });
  }
  await f.count(f.lamp, "2", "A");
  await f.deny("warehouse", "operations.validate", old);
  await f.compete(
    "warehouse",
    "operations.validate",
    f.postArgs(id, [[lot("1")]]),
  );
  f.one("moveDetails", { moveId: f.moves(id)[0]._id, phase: "完成", qty: "1" });
  await f.stock(f.a, f.lamp, "1", "0", "1");
});

for (const point of ["来源扣减", "欠单创建", "审计写入", "回执完成"])
  test(point + "后故障，保留原预占且所有分库回滚", async () => {
    const f = await fixture();
    await f.count(f.lamp, "4", "A");
    const { pickingId: id } = await f.order("sales", [line(f.lamp, "5")]);
    const args = f.postArgs(id, [[lot("3")]], "create");
    const result = await f.rollback(
      "warehouse",
      "operations.validate",
      args,
      ({ table, row, instance }) => {
        if (point === "来源扣减")
          return (
            table === "quants" &&
            row.locationId === f.source &&
            row.onHand === "1"
          );
        if (point === "欠单创建")
          return table === "pickings" && row.parentId === id;
        if (point === "审计写入")
          return instance === "auditlog" && table === "targets";
        return instance === "idempotency" && row.status === "succeeded";
      },
    );
    f.one("pickings", { _id: result.backorderId, parentId: id });
    await f.stock(f.a, f.lamp, "1", "1", "-1");
  });

test("提交响应丢失，核对、原版本同键重试、异参同键拒绝，审计、回执和流水不重复", async () => {
  const f = await fixture();
  const { pickingId } = await f.order("purchase", [line(f.lamp, "3")]);
  const op = "operations.validate";
  const key = f.request();
  const args = f.postArgs(
    pickingId,
    [[lot("2", "TRACE-PRIVATE-41")]],
    "create",
  );
  const lookup = { operation: op, targetId: pickingId };
  const missing = await f.ok("warehouse", "requests.lookup", lookup, key);
  const first = await f.ok("warehouse", op, args, key);
  const state = f.snapshot(false);
  const committed = await f.ok("warehouse", "requests.lookup", lookup, key);
  assert.deepEqual(missing, { status: "not_found" });
  assert.deepEqual(committed, { status: "succeeded", result: first });
  assert.deepEqual(await f.ok("warehouse", op, args, key), first);
  await f.deny("warehouse", op, { ...args, remainder: "cancel" }, key);
  await f.deny("buyer", "requests.lookup", lookup, key);
  assert.deepEqual(f.snapshot(false), state);
  const receipt = f.receipts(key);
  assert.equal(receipt.length, 1);
  assert.equal(receipt[0].status, "succeeded");
  assert.equal(receipt[0].attemptCount, 1);
  assert.equal(receipt[0].expiresAt, undefined);
  assert.doesNotMatch(String(receipt[0].resultSnapshot), /TRACE-PRIVATE-41/);
  assert.equal(f.rows("moveDetails").length, 1);
  assert.equal(f.rows("pickings").length, 2);
  const events = f.audits(key);
  assert.doesNotMatch(JSON.stringify(events), /TRACE-PRIVATE-41/);
  assert.equal(
    events.filter(
      (e) =>
        e.action === op &&
        (e.details as Record<string, unknown>)?.outcome === "succeeded",
    ).length,
    1,
  );
});

test("小数实绩按批合并，分录精确抵销，手填其他批次时释放旧预占", async () => {
  const f = await fixture();
  const receipt = await f.order("purchase", [line(f.lamp, "0.6")]);
  await f.post(receipt.pickingId, [[lot("0.1"), lot("0.2"), lot("0.3", "B")]]);
  await f.net("purchase", receipt.orderId, "0.6", "0.6");
  for (const code of ["A", "B"]) {
    assert.equal(f.balance(f.lamp, f.source, code)?.onHand, "0.3");
    assert.equal(f.balance(f.lamp, f.supplier, code)?.onHand, "-0.3");
  }
  const sale = await f.order("sales", [line(f.lamp, "0.3")]);
  const view = await f.ok("warehouse", "operations.get", {
    pickingId: sale.pickingId,
  });
  assert.equal(view.lines[0].details[0].trackingCode, "A");
  assert.deepEqual(
    view.balances.map((b: { trackingCode: string }) => b.trackingCode),
    ["A", "B"],
  );
  await f.post(sale.pickingId, [[lot("0.3", "B")]]);
  assert.equal(f.balance(f.lamp, f.source, "A")?.reserved, "0");
  assert.equal(f.balance(f.lamp, f.source, "A")?.onHand, "0.3");
  assert.equal(f.balance(f.lamp, f.source, "B")?.onHand, "0");
  assert.equal(f.balance(f.lamp, f.customer, "B")?.onHand, "0.3");
  await f.net("sales", sale.orderId, "0.3", "0.3");
});
