import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./productionFixture.js";

test("quality failures require a disposition; rework does not consume the BOM or create duplicate stock", async () => {
  const { rows, write, first, workOrderId, itemId, material, balance, base } =
    await setup();
  const input = {
    workOrderId,
    operationId: first._id,
    kind: "first",
    goodQty: "1",
    defectQty: "1",
  };
  await assert.rejects(write("inspect", input, "qc"));
  await assert.rejects(
    write("inspect", { ...input, disposition: "scrap" }, "operator1"),
  );
  const inspection = await write(
    "inspect",
    { ...input, disposition: "rework" },
    "qc",
    "inspect-once",
  );
  await write(
    "inspect",
    { ...input, disposition: "rework" },
    "qc",
    "inspect-once",
  );
  const orders = rows("workOrders").filter(
    (o) => o.parentWorkOrderId === workOrderId,
  );
  assert.equal(orders.length, 1);
  assert.equal(JSON.parse(orders[0].bomSnapshot!).reworkOf, inspection.id);
  const op = rows("workOrderOperations").find(
    (o) => o.workOrderId === orders[0]._id,
  )!;
  assert.equal(op.status, "ready");
  await write("report", { ...base, operationId: op._id, goodQty: "1" });
  assert.equal(balance(material), "10");
  assert.equal(balance(itemId), "0");
});

test("outsource shipments move materials through the vendor warehouse; loss replacements produce only accepted pieces", async () => {
  const { rows, write, get } = await setup();
  const item = rows("items").find((i) => i.code === "BCP002")!;
  const source = rows("items").find((i) => i.code === "YCL002")!;
  const external = rows("warehouses").find((w) => w.kind === "outsource")!;
  const balance = (itemId: string, warehouseId?: string) =>
    rows("stockBalances").find(
      (b) => b.itemId === itemId && b.warehouseId === warehouseId,
    )?.onHand ?? "0";
  const initial = Number(balance(source._id, source.defaultWarehouseId)),
    goods = Number(balance(item._id, item.defaultWarehouseId));
  const { id: workOrderId } = await write("createOrder", {
    itemId: item._id,
    planQty: "5",
  });
  await write("release", { workOrderId });
  const operationId = rows("workOrderOperations").find(
    (o) => o.workOrderId === workOrderId,
  )!._id;
  const outsourcerId = rows("partners").find(
    (p) => p.kind === "outsourcer",
  )!._id;
  const { id: outsourceOrderId } = await write(
    "send",
    { operationId, outsourcerId, qty: "5" },
    "warehouse",
  );
  assert.equal(balance(source._id, external._id), "5");
  await assert.rejects(
    write("receive", { outsourceOrderId, qty: "5", lossQty: "1" }, "warehouse"),
  );
  await write(
    "receive",
    { outsourceOrderId, qty: "4", lossQty: "1" },
    "warehouse",
  );
  assert.equal(balance(source._id, external._id), "0");
  assert.equal(balance(item._id, item.defaultWarehouseId), String(goods + 4));
  await write("send", { outsourceOrderId, qty: "1" }, "warehouse");
  await write(
    "receive",
    { outsourceOrderId, qty: "1" },
    "warehouse",
    "receipt",
  );
  await write(
    "receive",
    { outsourceOrderId, qty: "1" },
    "warehouse",
    "receipt",
  );
  assert.equal(get("outsourceOrders", outsourceOrderId).status, "done");
  assert.equal(get("workOrderOperations", operationId).goodQty, "5");
  assert.equal(
    balance(source._id, source.defaultWarehouseId),
    String(initial - 6),
  );
  assert.equal(balance(source._id, external._id), "0");
  assert.equal(balance(item._id, item.defaultWarehouseId), String(goods + 5));
});
