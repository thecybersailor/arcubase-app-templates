import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./productionFixture.js";
import type { Doc } from "../arcubase/_generated/dataModel.js";

test("Work orders enforce sequence, assignments, exact-once reports and supervisor review", async () => {
  const { write, ops, first, second, base, rows, call, get } = await setup();
  await assert.rejects(write("report", { ...base, operationId: second._id }));
  await assert.rejects(write("report", { ...base, goodQty: "2.01" }));
  await write("claim", { operationId: first._id }, "operator1");
  await assert.rejects(write("claim", { operationId: first._id }, "operator2"));
  await assert.rejects(write("report", base, "operator2"));
  await write("start", { operationId: first._id }, "operator1");
  base.endedAt = Date.now();
  const report = await write("report", base, "operator1", "same-report");
  assert.deepEqual(
    await write("report", base, "operator1", "same-report"),
    report,
  );
  await assert.rejects(
    write("report", { ...base, goodQty: "1" }, "operator1", "same-report"),
  );
  assert.equal(
    rows("reportLogs").filter((log) => log.operationId === first._id).length,
    1,
  );
  assert.equal(ops()[0].status, "done");
  assert.equal(ops()[1].status, "ready");
  assert.equal(report.wageAmount, "2.5");
  assert.equal(get("reportLogs", report.id).approval, "pending");
  assert.equal(
    (await call("operator2", "mes.snapshot")).reportLogs.some(
      (r: Doc<"reportLogs">) => r._id === report.id,
    ),
    false,
  );
  for (const login of ["inactive", "unbound"])
    assert.equal(await call(login, "mes.snapshot"), null);
  await assert.rejects(
    write("approve", { reportLogId: report.id }, "operator1"),
  );
  await write("approve", { reportLogId: report.id }, "supervisor");
  assert.equal(get("reportLogs", report.id).approval, "approved");
  await write("reverse", { reportLogId: report.id }, "supervisor");
  assert.equal(ops()[0].goodQty, "0");
  assert.equal(ops()[1].status, "locked");
});

test("Defects consume materials once, finished goods enter stock once, reversals restore the ledger and reopen the order", async () => {
  const {
    write,
    ops,
    first,
    second,
    base,
    rows,
    workOrderId,
    itemId,
    material,
    defectId,
    balance,
    get,
  } = await setup();
  const input = {
    ...base,
    defectQty: "1",
    defects: [{ reasonId: defectId, qty: "1" }],
  };
  await assert.rejects(write("report", { ...input, defects: [] }));
  const r1 = await write("report", input);
  assert.equal(balance(material), "5.05");
  assert.equal(balance(itemId), "0");
  const r2 = await write("report", { ...base, operationId: second._id });
  assert.equal(r2.wageAmount, "20");
  assert.equal(balance(itemId), "2");
  assert.equal(balance(material), "5.05");
  assert.equal(get("workOrders", workOrderId).finishedQty, "2");
  await assert.rejects(write("reverse", { reportLogId: r1.id }));
  await assert.rejects(write("finish", { workOrderId }));
  await write("approve", { reportLogId: r1.id }, "supervisor");
  await write("approve", { reportLogId: r2.id }, "finance");
  await write("finish", { workOrderId });
  await write("reverse", { reportLogId: r2.id });
  assert.equal(balance(itemId), "0");
  assert.equal(get("workOrders", workOrderId).status, "running");
  await write("reverse", { reportLogId: r1.id });
  await assert.rejects(write("reverse", { reportLogId: r1.id }));
  assert.equal(balance(material), "10");
  assert.equal(get("workOrders", workOrderId).defectQty, "0");
  assert.deepEqual(
    ops().map((o) => o.status),
    ["ready", "locked"],
  );
  assert.deepEqual(
    rows("stockLedger")
      .filter((row) => row.itemId === material)
      .map((row) => row.balanceAfter),
    ["10", "5.05", "10"],
  );
  assert.equal(
    rows("reportLogs").filter(
      (r) => r.operationId === first._id && r.reversalOf === r1.id,
    ).length,
    1,
  );
});

test("Shortages roll back reporting and replay the original refusal until a new request", async () => {
  const { write, ops, base, rows, material, warehouseId, balance } =
    await setup();
  await write("stock", {
    itemId: material,
    warehouseId,
    qty: "10",
    bizType: "otherOut",
  });
  const count = rows("reportLogs").length;
  await assert.rejects(write("report", base, "admin", "shortage"));
  assert.equal(ops()[0].goodQty, "0");
  assert.equal(rows("reportLogs").length, count);
  await write("stock", {
    itemId: material,
    warehouseId,
    qty: "3.3",
    bizType: "otherIn",
  });
  await assert.rejects(write("report", base, "admin", "shortage"));
  await write("report", base, "admin", "replenished");
  assert.equal(balance(material), "0");
});

test("Manual issues cannot exceed the BOM quota, returns cannot exceed net issues, and an external warehouse requires an outsource order", async () => {
  const { write, rows, itemId, warehouseId, material, balance } = await setup();
  await write("master", {
    table: "boms",
    itemId,
    baseQty: "1",
    lines: [
      {
        componentItemId: material,
        qtyPer: "1.5",
        scrapRate: "0",
        operationSeq: 1,
        issueMethod: "pick",
      },
    ],
  });
  const { id: workOrderId } = await write("createOrder", {
    itemId,
    planQty: "2",
  });
  await write("release", { workOrderId });
  const issue = {
    workOrderId,
    itemId: material,
    warehouseId,
    bizType: "pickOut",
    qty: "2",
  };
  await write("stock", issue, "warehouse");
  await assert.rejects(write("stock", issue, "warehouse"));
  await write("stock", { ...issue, bizType: "supplementOut" }, "warehouse");
  await assert.rejects(
    write("stock", { ...issue, bizType: "returnIn", qty: "4.1" }, "warehouse"),
  );
  await write(
    "stock",
    { ...issue, bizType: "returnIn", qty: "4" },
    "warehouse",
  );
  assert.equal(balance(material), "10");
  const external = rows("warehouses").find((w) => w.kind === "outsource")!;
  await assert.rejects(
    write(
      "stock",
      { ...issue, bizType: "otherIn", warehouseId: external._id },
      "warehouse",
    ),
  );
});

test("Three partial reports consume the same quantity as the complete order for a one-in-three BOM", async () => {
  const { write, rows, itemId, material, balance } = await setup();
  await write("master", {
    table: "boms",
    itemId,
    baseQty: "3",
    lines: [
      {
        componentItemId: material,
        qtyPer: "1",
        scrapRate: "0",
        operationSeq: 1,
        issueMethod: "backflush",
      },
    ],
  });
  const { id: workOrderId } = await write("createOrder", {
    itemId,
    planQty: "3",
  });
  await write("release", { workOrderId });
  const operationId = rows("workOrderOperations").find(
    (o) => o.workOrderId === workOrderId && o.seq === 1,
  )!._id;
  for (let i = 0; i < 3; i++)
    await write("report", { operationId, goodQty: "1", defectQty: "0" });
  assert.equal(balance(material), "9");
});

test("Batch transitions are atomic, and reassignment after a pause transfers the right to resume work", async () => {
  const { write, call, rows, itemId, workOrderId, get } = await setup();
  const create = { itemId, planQty: "1", no: "ORDER-A" };
  await assert.rejects(write("createOrder", { orders: [create, create] }));
  assert.equal(
    rows("workOrders").some((o) => o.no === create.no),
    false,
  );
  const { id: second } = await write("createOrder", create);
  await assert.rejects(
    write("release", { workOrderIds: [second, workOrderId] }),
  );
  assert.equal(get("workOrders", second).status, "notStarted");
  await write("withdraw", { workOrderId });
  await write("release", { workOrderIds: [workOrderId, second] });
  const operationId = rows("workOrderOperations").find(
    (o) => o.workOrderId === second && o.seq === 1,
  )!._id;
  await write("claim", { operationId }, "operator1");
  await write("start", { operationId }, "operator1");
  await write("pause", { operationId, reason: "Missing tooling" }, "operator1");
  const worker = (await call("operator2", "mes.snapshot")).me.id;
  await write("dispatch", { operationId, memberIds: [worker] }, "supervisor");
  await assert.rejects(write("start", { operationId }, "operator1"));
  await write("start", { operationId }, "operator2");
  assert.equal(get("workOrderOperations", operationId).status, "running");
  assert.equal(
    rows("workSessions").find((s) => s.operationId === operationId && s.endedAt)
      ?.pauseReason,
    "Missing tooling",
  );
});

test("A station claims only matching jobs and reports only its active session", async () => {
  const { write, first, rows, db, base, get } = await setup();
  const [a, b] = rows("lines").filter((l) => l.kind === "machine");
  await db.patch("workOrderOperations", first._id, { lineId: a._id });
  const job = { operationId: first._id, lineId: a._id };
  await assert.rejects(write("claim", { ...job, lineId: b._id }, "operator1"));
  await write("claim", job, "operator1");
  await write("start", job, "operator1");
  const session = rows("workSessions").find(
    (s) => s.operationId === first._id,
  )!;
  const report = {
    ...base,
    ...job,
    endedAt: Date.now(),
    sessionId: session._id,
  };
  await assert.rejects(
    write("report", { ...report, sessionId: "stale" }, "operator1"),
  );
  await assert.rejects(
    write("report", { ...report, lineId: b._id }, "operator1"),
  );
  const result = await write("report", report, "operator1");
  assert.equal(get("reportLogs", result.id).lineId, a._id);
});
