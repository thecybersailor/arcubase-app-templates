import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./productionFixture.js";

test("A custom process freezes its forms and rate while reporter permissions remain live", async () => {
  const { call, write, db, get, first, itemId, rows, base } = await setup();
  const userId = (await call("operator1", "mes.snapshot")).me.id;
  const processId = first.processId;
  const fields = [
    { name: "Check", kind: "choice", required: true, options: ["OK", "NG"] },
  ];
  await db.patch("processes", processId, {
    fields,
    reporterIds: [userId],
    sopText: "Measure twice.",
  });
  const rate = await db.insert("rates", {
    itemId,
    processId,
    wageMode: "piece",
    pieceRate: "3.75",
    hourRate: "0",
  });
  const { id: workOrderId } = await write("createOrder", {
    itemId,
    planQty: "2",
    steps: [{ processId }],
    templateName: "Short",
  });
  const op = rows("workOrderOperations").find(
    (o) => o.workOrderId === workOrderId,
  )!;
  assert.equal(op.sopText, "Measure twice.");
  await db.patch("rates", rate, { pieceRate: "4" });
  await db.patch("processes", processId, { fields: [] });
  await write("release", { workOrderId });
  await assert.rejects(write("claim", { operationId: op._id }, "operator2"));
  await write("claim", { operationId: op._id }, "operator1");
  const input = { ...base, operationId: op._id, late: true };
  await assert.rejects(write("report", input, "operator1"));
  await assert.rejects(
    write(
      "report",
      { ...input, values: [{ name: "Check", value: "Other" }] },
      "operator1",
    ),
  );
  const result = await write(
    "report",
    { ...input, values: [{ name: "Check", value: "OK" }] },
    "operator1",
  );
  assert.equal(result.wageAmount, "7.5");
  assert.equal(get("reportLogs", result.id).values?.[0].value, "OK");
  await write("refreshRates", {}, "finance");
  assert.equal(get("reportLogs", result.id).wageAmount, "8");
});

test("Master process edits leave work instructions and capture fields intact but immediately revoke reporting rights", async () => {
  const { call, write, first, itemId, get, rows, base, defectId } =
    await setup();
  const a = (await call("operator1", "mes.snapshot")).me.id;
  const b = (await call("operator2", "mes.snapshot")).me.id;
  const process = get("processes", first.processId);
  const fields = [
    { name: "Batch", kind: "text", required: true, options: [] },
    { name: "Diameter", kind: "number", required: true, options: [] },
    { name: "Measured", kind: "time", required: true, options: [] },
  ];
  const edit = {
    table: "processes",
    ...process,
    id: process._id,
    fields,
    sopText: "Hold the gauge level",
    reporterIds: [a],
  };
  await write("master", edit);
  const { id: workOrderId } = await write("createOrder", {
    itemId,
    planQty: "2",
  });
  await write("release", { workOrderId });
  const op = rows("workOrderOperations").find(
    (o) => o.workOrderId === workOrderId && o.seq === 1,
  )!;
  const operationId = op._id;
  await assert.rejects(
    write("dispatch", { operationId, memberIds: [b] }, "supervisor"),
  );
  await write("dispatch", { operationId, memberIds: [a] }, "supervisor");
  await write("master", {
    ...edit,
    reporterIds: [b],
    fields: [],
    sopText: "New SOP",
  });
  assert.equal(get("workOrderOperations", operationId).sopText, edit.sopText);
  assert.deepEqual(get("workOrderOperations", operationId).fields, fields);
  const values = [
    { name: "Batch", value: "B-01" },
    { name: "Diameter", value: "1.05" },
    { name: "Measured", value: "2026-01-01T12:30" },
  ];
  const input = { ...base, operationId, values };
  await assert.rejects(write("start", { operationId }, "operator1"));
  await assert.rejects(write("report", input, "operator1"));
  await assert.rejects(
    write("report", { ...input, memberId: a }, "supervisor"),
  );
  await write("dispatch", { operationId, memberIds: [b] }, "supervisor");
  for (const [i, value] of [" ", "NaN", "not-a-date"].entries()) {
    await assert.rejects(
      write(
        "report",
        {
          ...input,
          values: values.map((v, j) => (i === j ? { ...v, value } : v)),
        },
        "operator2",
      ),
    );
  }
  const other = rows("defectReasons").find((r) => r._id !== defectId)!;
  await assert.rejects(
    write(
      "report",
      {
        ...input,
        defectQty: "1",
        defects: [{ reasonId: other._id, qty: "1" }],
      },
      "operator2",
    ),
  );
  const result = await write("report", input, "operator2");
  assert.deepEqual(get("reportLogs", result.id).values, values);
});

test("Plan ratios normalize downstream progress, and editing a saved route only changes future orders", async () => {
  const {
    write,
    first,
    second,
    itemId,
    get,
    rows,
    base,
    routingId,
    balance,
    material,
  } = await setup();
  const steps = [
    { processId: first.processId, reportRatio: "0.5", subRoutingId: routingId },
    { processId: second.processId, reportRatio: "1" },
  ];
  const { id: workOrderId } = await write("createOrder", {
    itemId,
    planQty: "2",
    steps,
    templateName: "Pair",
  });
  const saved = get("routings", get("workOrders", workOrderId).routingId!);
  assert.equal(
    rows("routingSteps").find((s) => s.routingId === saved._id && s.seq === 1)
      ?.subRoutingId,
    routingId,
  );
  await write("master", {
    table: "routings",
    ...saved,
    id: saved._id,
    steps: [{ processId: second.processId, reportRatio: "2" }],
  });
  const { id: next } = await write("createOrder", {
    itemId,
    planQty: "2",
    routingId: saved._id,
  });
  assert.deepEqual(
    rows("workOrderOperations")
      .filter((o) => o.workOrderId === next)
      .map((o) => o.planQty),
    ["4"],
  );
  const operations = rows("workOrderOperations").filter(
    (o) => o.workOrderId === workOrderId,
  );
  assert.deepEqual(
    operations.map((o) => o.planQty),
    ["1", "2"],
  );
  await write("release", { workOrderId });
  const one = { ...base, operationId: operations[0]._id, goodQty: "0.5" },
    two = { ...base, operationId: operations[1]._id };
  await write("report", one);
  await assert.rejects(write("report", two));
  await write("report", one);
  assert.equal(balance(material), "6.7");
  await write("report", two);
  assert.equal(get("workOrders", workOrderId).finishedQty, "2");
});

test("Tolerance applies to planned quantities; even unrestricted reporting may not overrun the previous operation", async () => {
  const { write, db, rows, base, second } = await setup();
  const settings = rows("settings")[0];
  await db.patch("settings", settings._id, { overReportRatio: "0.05" });
  await assert.rejects(write("report", { ...base, goodQty: "2.1001" }));
  await write("report", { ...base, goodQty: "2.1" });
  await db.patch("settings", settings._id, { allowOverReport: true });
  await assert.rejects(
    write("report", { ...base, operationId: second._id, goodQty: "2.5" }),
  );
  await write("report", { ...base, goodQty: "0.4" });
  await write("report", { ...base, operationId: second._id, goodQty: "2.5" });
});
