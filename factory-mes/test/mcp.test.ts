import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./productionFixture.js";

test("Work order filters use the snapshot scope and omit sensitive fields", async () => {
  const { call, first, second, workOrderId, db, get } = await setup();
  const number = get("workOrders", workOrderId).no;
  await db.patch("workOrders", workOrderId, { planEnd: Date.now() - 10000 });
  const me = (await call("operator1", "mes.snapshot")).me.id;
  for (const op of [first, second])
    await db.patch("processes", op.processId, { reporterIds: [me] });
  const query = "mes.searchWorkOrders";
  assert.equal(await call(null, query), null);
  assert.equal(await call("inactive", query), null);
  assert.deepEqual(await call("operator2", query, { number }), []);
  const orders = await call("operator1", query, {
    number: number.toLowerCase(),
    status: "running",
    overdue: true,
  });
  assert.equal(orders.length, 1);
  assert.equal(orders[0].workOrderId, workOrderId);
  assert.ok(!("bomSnapshot" in orders[0]));
  assert.deepEqual(
    await call("operator1", query, { number, overdue: false }),
    [],
  );
  assert.deepEqual(
    await call("operator1", query, { number, status: "finished" }),
    [],
  );
  assert.equal((await call("finance", query, { number })).length, 1);
  assert.deepEqual(
    await call("finance", "mes.myTasks", { claimable: true }),
    [],
  );
  assert.ok(
    !(await call("operator2", "mes.myTasks", { claimable: true })).some(
      (op: { operationId: string }) => op.operationId === first._id,
    ),
  );
});

test("Task claims share permission checks and receipts with mes.execute", async () => {
  const { call, first, second, write, rows, component } = await setup();
  const operationId = first._id;
  const args = { operationId, requestId: "typed-claim" };
  assert.equal(await call(null, "mes.myTasks"), null);
  const available = await call("operator1", "mes.myTasks", { claimable: true });
  const task = available.find(
    (t: { operationId: string }) => t.operationId === operationId,
  );
  assert.ok(task);
  assert.ok(
    !("pieceRate" in task || "hourRate" in task || "assigneeMemberIds" in task),
  );
  assert.ok((await call("finance", "mes.claimTask", args)).error);
  assert.deepEqual(await call("operator1", "mes.claimTask", args), {
    id: operationId,
  });
  assert.deepEqual(
    await write("claim", { operationId }, "operator1", args.requestId),
    { id: operationId },
  );
  assert.ok((await call("operator2", "mes.claimTask", args)).error);
  assert.ok(
    (
      await call("operator1", "mes.claimTask", {
        ...args,
        operationId: second._id,
      })
    ).error,
  );
  assert.equal(
    rows("operationAssignments").filter((r) => r.operationId === operationId)
      .length,
    1,
  );
  const events = component("auditlog", "entries").filter(
    (entry) =>
      entry.requestId === args.requestId || entry.action === "mes.denied",
  );
  assert.deepEqual(
    events.map(({ source, result }) => [source, result]),
    [
      ["factory-mes", "failed"],
      ["factory-mes", "success"],
      ["factory-mes", "failed"],
    ],
  );
  const mine = await call("operator1", "mes.myTasks");
  assert.ok(
    mine.some((t: { operationId: string }) => t.operationId === operationId),
  );
});
