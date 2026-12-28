import assert from "node:assert/strict";
import { createTestEnv } from "./harness.js";
import type { Doc, TableNames } from "../arcubase/_generated/dataModel.js";

export async function setup() {
  const { call, rows, db, component } = createTestEnv();
  await call("console", "demo.seed");
  const write = async (
    action: string,
    params: Record<string, unknown>,
    name = "admin",
    requestId = crypto.randomUUID() as string,
  ) => {
    const response = await call(name, "mes.execute", {
      action,
      payload: JSON.stringify(params),
      requestId,
    });
    const result = JSON.parse(response);
    if (result.error) throw Error(result.error);
    return result as { id: string; wageAmount?: string };
  };
  const settings = rows("settings")[0];
  const warehouseId = rows("warehouses")[0]._id;
  await db.patch("settings", settings._id, {
    backflushOnReport: true,
    requireReportApproval: true,
    allowLateReport: true,
    allowOverReport: false,
    overReportRatio: "0",
    finishedGoodsWarehouseId: warehouseId,
  });
  const routingId = await db.insert("routings", {
    name: "Assembly",
    code: "R1",
  });
  const common = {
    unit: "pcs",
    spec: "T",
    safetyStock: "0",
    defaultWarehouseId: warehouseId,
    active: true,
  };
  const itemId = await db.insert("items", {
    ...common,
    name: "Gearbox",
    code: "GB",
    kind: "finished",
    supplyType: "make",
    defaultRoutingId: routingId,
  });
  const material = await db.insert("items", {
    ...common,
    name: "Gear",
    code: "G",
    kind: "raw",
    supplyType: "buy",
  });
  const bomId = await db.insert("boms", {
    itemId,
    baseQty: "2",
    version: "1",
    active: true,
  });
  await db.insert("bomLines", {
    bomId,
    position: 1,
    componentItemId: material,
    qtyPer: "3",
    scrapRate: "0.1",
    issueMethod: "backflush",
  });
  await write("stock", {
    warehouseId,
    itemId: material,
    bizType: "otherIn",
    qty: "10",
  });
  const defectId = await db.insert("defectReasons", {
    code: "R",
    name: "Rough",
    active: true,
  });
  for (const seq of [1, 2]) {
    const processId = await db.insert("processes", {
      code: "P" + seq,
      name: "Process " + seq,
      wageMode: seq === 1 ? "piece" : "time",
      pieceRate: "1.25",
      hourRate: "20",
      reportRatio: "1",
      isOutsource: false,
      needInspection: false,
      defectReasonIds: [defectId],
    });
    await db.insert("routingSteps", {
      routingId,
      seq,
      processId,
      reportRatio: "1",
      stdMinutesPerUnit: "5",
    });
  }
  const { id: workOrderId } = await write("createOrder", {
    itemId,
    planQty: "2",
  });
  const ops = () =>
    rows("workOrderOperations")
      .filter((op) => op.workOrderId === workOrderId)
      .sort((a, b) => a.seq - b.seq);
  assert.equal(ops().length, 2);
  assert.ok(ops().every((op) => op.status === "locked"));
  await write("release", { workOrderId });
  const [first, second] = ops();
  assert.equal(first.status, "ready");
  assert.equal(second.status, "locked");
  const now = Date.now();
  const base = {
    operationId: first._id,
    goodQty: "2",
    defectQty: "0",
    startedAt: now - 3600000,
    endedAt: now,
  };
  const balance = (id: string) =>
    rows("stockBalances").find(
      (b) => b.itemId === id && b.warehouseId === warehouseId,
    )?.onHand ?? "0";
  const get = <T extends TableNames>(table: T, id: string): Doc<T> =>
    rows(table).find((row) => row._id === id)!;
  return {
    call,
    component,
    rows,
    db,
    write,
    ops,
    first,
    second,
    base,
    workOrderId,
    itemId,
    material,
    warehouseId,
    defectId,
    balance,
    get,
    routingId,
  };
}
