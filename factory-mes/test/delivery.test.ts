import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./productionFixture.js";

test("sales shipments update outstanding demand and close only fully delivered orders", async () => {
  const { rows, write, get, db, material, itemId, warehouseId, balance } =
    await setup();
  const sale = await write(
    "sale",
    {
      customerId: rows("partners").find((p) => p.kind === "customer")!._id,
      dueDate: Date.now() + 86400000,
      priority: 5,
      lines: [
        { itemId: material, qty: "5" },
        { itemId: material, qty: "2" },
      ],
    },
    "sales",
  );
  const [first, second] = rows("salesOrderLines").filter(
    (l) => l.salesOrderId === sale.id,
  );
  const shipment = {
    bizType: "salesOut",
    warehouseId,
    itemId: material,
    qty: "1.5",
    salesOrderLineId: first._id,
  };
  const ship = (params: Record<string, unknown>, key?: string) =>
    write("stock", { ...shipment, ...params }, "warehouse", key);
  const doc = await ship({}, "first-shipment");
  assert.equal((await ship({}, "first-shipment")).id, doc.id);
  assert.equal(
    rows("stockDocLines").find((l) => l.docId === doc.id)?.salesOrderLineId,
    first._id,
  );
  assert.equal(balance(material), "8.5");
  assert.equal(get("salesOrderLines", first._id).deliveredQty, "1.5");
  assert.equal(get("salesOrders", sale.id).status, "confirmed");
  const run = await write("mrp", { salesOrderLineIds: [first._id] }, "planner");
  assert.equal(
    rows("mrpLines").find((l) => l.runId === run.id)?.grossQty,
    "3.5",
  );
  await assert.rejects(ship({ salesOrderLineId: undefined }));
  await assert.rejects(ship({ itemId }), /物料与销售明细不一致/);
  await assert.rejects(ship({ qty: "3.51" }), /超过待交付/);
  const stock = rows("stockBalances").find((b) => b.itemId === material)!;
  await db.patch("stockBalances", stock._id, { reserved: "8" });
  await assert.rejects(ship({}), /库存不足/);
  assert.equal(balance(material), "8.5");
  assert.equal(get("salesOrderLines", first._id).deliveredQty, "1.5");
  assert.equal(
    rows("stockDocs").filter((d) => d.bizType === "salesOut").length,
    1,
  );
  await db.patch("stockBalances", stock._id, { reserved: "0" });
  await db.patch("salesOrders", first.salesOrderId, { status: "inProduction" });
  await ship({ qty: "3.5" });
  assert.equal(get("salesOrders", sale.id).status, "inProduction");
  await assert.rejects(ship({}), /超过待交付/);
  await ship({ salesOrderLineId: second._id, qty: "2" });
  assert.equal(get("salesOrders", sale.id).status, "done");
  await assert.rejects(ship({}), /不可出库/);
  assert.equal(balance(material), "3");
});
