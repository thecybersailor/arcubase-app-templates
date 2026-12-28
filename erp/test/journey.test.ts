import assert from "node:assert/strict";
import test from "node:test";
import { fixture, line, lot } from "./fixtures.js";

test("七笔全链逐笔核对完成明细、五库位余额、订单净履约和后续负库存", async () => {
  const f = await fixture();
  const { a, b, lamp, source, dest, customer, supplier, adjustment } = f;
  const sale = await f.order("sales", [line(lamp, "15")]);
  const out = sale.pickingId;
  await f.stock(a, lamp, "0", "0", "-15");
  await f.deny("warehouse", "operations.validate", f.postArgs(out, [[]]));
  const po = await f.order("purchase", [line(lamp, "20", "300")]);
  assert.equal(po.status, "待审批");
  await f.stock(a, lamp, "0", "0", "-15");
  const receipt = await f.approve(po.orderId);
  await f.stock(a, lamp, "0", "0", "5");

  const locations = [source, dest, customer, supplier, adjustment];
  const expected = new Map<string, number>(locations.map((id) => [id, 0]));
  const steps: string[][] = [];
  async function check(
    from: string,
    to: string,
    qty: number,
    received: number,
    shipped: number,
  ) {
    steps.push([from, to, String(qty)]);
    expected.set(from, expected.get(from)! - qty);
    expected.set(to, expected.get(to)! + qty);
    const trace = f.one("trackingNumbers", { skuId: lamp, code: "A" })._id;
    const completed = f.rows("moveDetails").filter((d) => d.phase === "完成");
    assert.deepEqual(
      completed.map((d) => [d.fromId, d.toId, d.qty]),
      steps,
    );
    for (const d of completed) {
      assert.equal(d.skuId, lamp);
      assert.equal(d.trackingId, trace);
      assert.ok(d.doneAt);
      f.one("moves", {
        _id: d.moveId,
        skuId: lamp,
        fromId: d.fromId,
        toId: d.toId,
      });
    }
    const quants = f.rows("quants");
    const used = new Set(steps.flatMap(([x, y]) => [x, y]));
    assert.equal(quants.length, used.size);
    assert.deepEqual(new Set(quants.map((q) => q.locationId)), used);
    for (const q of quants) {
      assert.equal(q.skuId, lamp);
      assert.equal(q.trackingId, trace);
      assert.equal(q.onHand, String(expected.get(q.locationId)));
      const allocations = f
        .rows("moveDetails")
        .filter(
          (d) =>
            d.phase === "预占" &&
            d.fromId === q.locationId &&
            d.skuId === q.skuId &&
            d.trackingId === q.trackingId,
        );
      assert.equal(
        q.reserved,
        String(allocations.reduce((n, d) => n + Number(d.qty), 0)),
      );
      assert.ok(q.balanceVersion >= 1);
    }
    assert.equal(
      quants.reduce((n, q) => n + Number(q.onHand), 0),
      0,
    );
    const ledger = await f.list("warehouse", "ledger.list", {
      skuId: lamp,
      trackingId: trace,
    });
    assert.equal(ledger.length, steps.length);
    for (const d of completed) {
      const row = ledger.find((r) => r.detailId === d._id);
      assert.ok(row);
      assert.deepEqual(
        [row.fromId, row.toId, row.qty],
        [d.fromId, d.toId, d.qty],
      );
    }
    await f.net("purchase", po.orderId, "20", String(received));
    await f.net("sales", sale.orderId, "15", String(shipped));
  }

  const incoming = await f.post(receipt.pickingId, [[lot("12")]], "create");
  await check(supplier, source, 12, 12, 0);
  f.one("moves", { pickingId: incoming.backorderId, demand: "8" });
  await f.reserve(out);
  await f.stock(a, lamp, "12", "12", "5");
  const outgoing = await f.post(out, [[lot("10")]], "create");
  await check(source, customer, 10, 12, 10);
  f.one("moves", { pickingId: outgoing.backorderId, demand: "5" });
  await f.stock(a, lamp, "2", "2", "5");
  await f.post(incoming.backorderId, [[lot("8")]]);
  await check(supplier, source, 8, 20, 10);
  await f.reserve(outgoing.backorderId);
  await f.stock(a, lamp, "10", "5", "5");
  await f.post(outgoing.backorderId, [[lot("5")]]);
  await check(source, customer, 5, 20, 15);
  await f.stock(a, lamp, "5", "0", "5");

  await f.deny("warehouse", "returns.create", f.returnArgs(out, "11"));
  const reverse = await f.reverse(out, "2");
  await f.stock(a, lamp, "5", "0", "7");
  await f.net("sales", sale.orderId, "15", "15");
  await f.finishReturn(reverse);
  await check(customer, source, 2, 20, 13);
  const transfer = await f.transfer(lamp, "3");
  await f.stock(a, lamp, "7", "3", "4");
  await f.stock(b, lamp, "0", "0", "3");
  await f.post(transfer, [[lot("3")]]);
  await check(source, dest, 3, 20, 13);
  await f.count(lamp, "3", "A");
  await check(source, adjustment, 1, 20, 13);
  assert.deepEqual([...expected.values()], [3, 3, 13, -20, 1]);
  const stock = await f.list("buyer", "stock.list", { skuId: lamp });
  assert.deepEqual(stock.map((r) => r.warehouseId).sort(), [a, b].sort());
  for (const wh of [a, b]) await f.stock(wh, lamp, "3", "0", "3");

  const extra = await f.order("sales", [line(lamp, "4")]);
  await f.post(extra.pickingId, [[lot("4")]]);
  await check(source, customer, 4, 20, 13);
  assert.deepEqual([...expected.values()], [-1, 3, 17, -20, 1]);
  await f.stock(a, lamp, "-1", "0", "-1");
});
