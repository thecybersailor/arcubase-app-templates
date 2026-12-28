import test from "node:test";
import assert from "node:assert/strict";
import {
  calculate,
  overdue,
  place,
  type Supply,
} from "../arcubase/lib/planning-engine.js";
import { machineUtilization } from "../arcubase/lib/utilization.js";
import type { Id } from "../arcubase/_generated/dataModel.js";

function item(qty: string, ...parts: string[]): Supply {
  return {
    kind: parts.length ? "make" : "buy",
    onHand: qty,
    safetyStock: "0",
    projected: qty,
    baseQty: "1",
    parts: parts.map((itemId) => ({ itemId, qtyPer: "1", scrapRate: "0" })),
  };
}
const demand = {
  source: "S1",
  itemId: "CP001",
  qty: "100",
  priority: 5,
  due: 100,
};
test("a 100-piece order expands net requirements down three BOM levels", () => {
  const stock = new Map([
    ["CP001", item("10", "BCP001", "BCP002", "FL001")],
    ["BCP001", item("15", "YCL001")],
    ["BCP002", item("20", "YCL002")],
    ["YCL001", item("20")],
    ["YCL002", item("100")],
    ["FL001", item("130")],
  ]);
  const rows = calculate(stock, [demand]);
  assert.deepEqual(
    rows.map((r) => r.shortageQty),
    ["90", "75", "55", "70", "0", "0"],
  );
  assert.deepEqual(
    rows.map((r) => r.parent),
    [undefined, 0, 1, 0, 3, 0],
  );
});
test("shared parts are allocated once in descending priority and then delivery order", () => {
  const stock = new Map([
    ["CP001", item("0", "X")],
    ["X", item("100")],
  ]);
  const rows = calculate(stock, [
    { ...demand, source: "S2", qty: "200" },
    { ...demand, source: "S3", priority: 9, due: 200 },
    demand,
  ]);
  assert.deepEqual(
    rows.filter((r) => r.itemId === "X").map((r) => [r.source, r.shortageQty]),
    [
      ["S3", "0"],
      ["S2", "200"],
      ["S1", "100"],
    ],
  );
});
test("BOM base quantity, losses and cycles", () => {
  const product = item("0", "X");
  product.baseQty = "2";
  product.parts[0].scrapRate = "0.03";
  const stock = new Map([
    ["CP001", product],
    ["X", item("0")],
  ]);
  assert.equal(calculate(stock, [demand])[1].grossQty, "51.5");
  stock.set("X", item("0", "CP001"));
  assert.throws(() => calculate(stock, [demand]), /循环/);
});
test("rush jobs ripple only to affected movable lower-priority blocks", () => {
  const first = { id: "a", start: 10, end: 30, priority: 3 };
  const blocks = [
    first,
    { ...first, id: "b", start: 32, end: 42 },
    { ...first, id: "c", start: 80, end: 90 },
  ];
  const rush = { ...first, id: "x", start: 15, end: 25, priority: 5 };
  assert.throws(() => place(blocks, rush, false), /已排产/);
  assert.throws(() => place(blocks, { ...rush, priority: 3 }, true), /优先级/);
  assert.throws(() => place([{ ...first, fixed: true }], rush, true), /已开工/);
  assert.deepEqual(
    place(blocks, rush, true).map((s) => [s.id, s.start, s.end]),
    [
      ["a", 25, 45],
      ["b", 45, 55],
    ],
  );
  assert.deepEqual(place(blocks, { ...rush, start: 42, end: 80 }, false), []);
  assert.equal(overdue("running", 42, 43), true);
  assert.equal(overdue("done", 42, 43), false);
});
test("machine runtime splits at midnight in Shanghai, excluding reversals", () => {
  const lineId = "A" as Id<"lines">;
  const report = {
    lineId,
    startedAt: Date.parse("2026-12-28T15:30Z"),
    endedAt: Date.parse("2026-12-28T16:45Z"),
    durationMinutes: "75",
    reversed: false,
  };
  const calc = (day: string) =>
    machineUtilization(
      [{ _id: lineId, kind: "machine" }],
      [report, { ...report, reversed: true }],
      day,
    )[0];
  assert.equal(calc("2026-12-28").minutes, 30);
  assert.deepEqual(calc("2026-12-29"), {
    lineId,
    minutes: 45,
    count: 1,
    rate: 3.125,
  });
});

import { setup } from "./productionFixture.js";
test("approved plans create linked production and purchase documents, preserving partial receipts", async () => {
  const { rows, write, itemId, material, get, balance } = await setup();
  const customerId = rows("partners").find((p) => p.kind === "customer")!._id;
  const supplierId = rows("partners").find((p) => p.kind === "supplier")!._id;
  const sale = await write(
    "sale",
    {
      customerId,
      itemId,
      qty: "10",
      dueDate: Date.now() + 86400000,
      priority: 9,
    },
    "sales",
  );
  const line = rows("salesOrderLines").find((l) => l.salesOrderId === sale.id)!;
  const run = await write("mrp", { salesOrderLineIds: [line._id] }, "planner");
  const plans = rows("planOrders").filter((p) => p.runId === run.id);
  const make = plans.find((p) => p.itemId === itemId)!,
    buy = plans.find((p) => p.itemId === material)!;
  assert.equal(make.qty, "8");
  assert.equal(buy.qty, "6.5");
  await assert.rejects(
    write("releasePlan", { planOrderId: make._id }, "sales"),
  );
  const order = await write(
    "releasePlan",
    { planOrderId: make._id },
    "planner",
    "plan-key",
  );
  assert.equal(
    (
      await write(
        "releasePlan",
        { planOrderId: make._id },
        "planner",
        "plan-key",
      )
    ).id,
    order.id,
  );
  assert.equal(get("workOrders", order.id).salesOrderLineId, line._id);
  assert.equal(get("workOrders", order.id).priority, 9);
  const po = await write(
    "releasePlan",
    { planOrderId: buy._id, supplierId },
    "planner",
  );
  const purchaseOrderLineId = rows("purchaseOrderLines").find(
    (l) => l.purchaseOrderId === po.id,
  )!._id;
  await write(
    "receivePurchase",
    { purchaseOrderLineId, qty: "2.5" },
    "warehouse",
  );
  assert.equal(get("purchaseOrders", po.id).status, "partial");
  await assert.rejects(
    write("receivePurchase", { purchaseOrderLineId, qty: "5" }, "warehouse"),
  );
  await write(
    "receivePurchase",
    { purchaseOrderLineId, qty: "4" },
    "warehouse",
  );
  assert.equal(get("purchaseOrders", po.id).status, "received");
  assert.equal(balance(material), "16.5");
  assert.equal(get("mrpRuns", run.id).status, "released");
});

test("scheduling computes standard hours and synchronizes both work orders on a priority insert", async () => {
  const { rows, write, first, workOrderId, itemId, get, db } = await setup();
  const start = Date.now() + 600000,
    lineId = await db.insert("lines", { name: "Dedicated", kind: "machine" });
  await write(
    "schedule",
    { operationId: first._id, lineId, planStart: start },
    "planner",
  );
  assert.equal(get("workOrders", workOrderId).planEnd, start + 600000);
  const rush = await write(
    "createOrder",
    { itemId, planQty: "1", urgent: true },
    "planner",
  );
  const op = rows("workOrderOperations").find(
    (o) => o.workOrderId === rush.id && o.seq === 1,
  )!;
  const payload = { operationId: op._id, lineId, planStart: start };
  await assert.rejects(write("schedule", payload, "planner"));
  await write("schedule", { ...payload, insert: true }, "planner");
  assert.equal(get("workOrders", rush.id).planEnd, start + 300000);
  assert.equal(get("workOrders", workOrderId).planStart, start + 300000);
});

test("batch approvals reject duplicate plan IDs and roll back all changes if one line fails", async () => {
  const { rows, write, itemId, get } = await setup();
  const customerId = rows("partners").find((p) => p.kind === "customer")!._id;
  const sale = await write(
    "sale",
    {
      customerId,
      lines: [
        { itemId, qty: "3" },
        { itemId, qty: "8" },
      ],
      dueDate: Date.now() + 86400000,
      priority: 5,
    },
    "sales",
  );
  const lines = rows("salesOrderLines").filter(
    (l) => l.salesOrderId === sale.id,
  );
  const run = await write(
    "mrp",
    { salesOrderLineIds: lines.map((l) => l._id) },
    "planner",
  );
  const ids = rows("planOrders")
    .filter((p) => p.runId === run.id && p.kind === "production")
    .map((p) => p._id);
  assert.equal(ids.length, 2);
  await assert.rejects(
    write("releasePlan", { planOrderIds: [ids[0], ids[0]] }, "planner"),
  );
  await assert.rejects(
    write("releasePlan", { planOrderIds: [ids[0], "no-plan"] }, "planner"),
  );
  assert.equal(get("planOrders", ids[0]).status, "pending");
  assert.equal(
    rows("workOrders").filter(
      (w) => w.planOrderId && ids.includes(w.planOrderId),
    ).length,
    0,
  );
  await write("releasePlan", { planOrderIds: ids }, "planner");
  assert.equal(
    rows("workOrders").filter(
      (w) => w.planOrderId && ids.includes(w.planOrderId),
    ).length,
    2,
  );
});
