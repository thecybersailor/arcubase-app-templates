import assert from "node:assert/strict";
import test from "node:test";
import { createTestEnv } from "./harness.js";

async function seededEnv() {
  const env = createTestEnv();
  const res = await env.call("runner", "demo.seed", {});
  assert.equal(res.seeded, true);
  return env;
}

test("channel order lifecycle writes balances and ledger atomically", async () => {
  const env = await seededEnv();
  const parties = env.rows("parties");
  const dist = parties.find((p) => p.code === "DIST-HQ")!;
  const storeEast = parties.find((p) => p.code === "STR-EAST")!;
  const distWh = env.rows("warehouses").find((w) => w.partyId === dist._id)!;
  const distLoc = env.rows("locations").find((l) => l.warehouseId === distWh._id && l.zone === "storage")!;
  const eastWh = env.rows("warehouses").find((w) => w.partyId === storeEast._id)!;
  const eastLoc = env.rows("locations").find((l) => l.warehouseId === eastWh._id && l.zone === "display")!;
  const sku = env.rows("skus").find((s) => s.code === "CUP-500-WH")!;

  const beforeDistBal = env.rows("balances").find((b) => b.locationId === distLoc._id && b.skuId === sku._id)!;
  const beforeLedgerCount = env.rows("ledgerEntries").length;

  // 1. Store submits channel order
  const sub = await env.call("store_east", "channelOrders.submit", {
    requestId: "req-co-submit-1",
    storeId: storeEast._id,
    distributorId: dist._id,
    lines: [{ skuId: sku._id, qty: "15" }],
    note: "测试门店补货",
  });
  assert.equal(sub.ok, true);
  assert.equal(sub.data.status, "submitted");
  assert.equal(sub.data.totalAmount, "540");

  // 2. Distributor confirms & reserves stock
  const conf = await env.call("admin", "channelOrders.confirm", {
    requestId: "req-co-confirm-1",
    orderId: sub.data.orderId,
    warehouseId: distWh._id,
    locationId: distLoc._id,
    expectedVersion: 1,
  });
  assert.equal(conf.ok, true);
  assert.equal(conf.data.status, "confirmed");
  const afterConfDist = env.rows("balances").find((b) => b.locationId === distLoc._id && b.skuId === sku._id)!;
  assert.equal(afterConfDist.onHand, beforeDistBal.onHand);
  assert.equal(afterConfDist.reserved, "15");

  // 3. Distributor ships: deducts onHand, releases reserved, writes channel_ship ledger
  const ship = await env.call("warehouse", "channelOrders.ship", {
    requestId: "req-co-ship-1",
    orderId: sub.data.orderId,
    expectedVersion: 2,
  });
  assert.equal(ship.ok, true);
  assert.equal(ship.data.status, "shipped");
  const afterShipDist = env.rows("balances").find((b) => b.locationId === distLoc._id && b.skuId === sku._id)!;
  assert.equal(afterShipDist.onHand, "165");
  assert.equal(afterShipDist.reserved, "0");
  assert.equal(env.rows("ledgerEntries").length, beforeLedgerCount + 1);
  const shipLedger = env.rows("ledgerEntries").at(-1)!;
  assert.equal(shipLedger.changeType, "channel_ship");
  assert.equal(shipLedger.qtyDelta, "-15");
  assert.equal(shipLedger.balanceAfter, "165");

  // 4. Store receives: increments store stock, writes channel_receive ledger
  const recv = await env.call("store_east", "channelOrders.receive", {
    requestId: "req-co-recv-1",
    orderId: sub.data.orderId,
    warehouseId: eastWh._id,
    locationId: eastLoc._id,
    expectedVersion: 3,
  });
  assert.equal(recv.ok, true);
  assert.equal(recv.data.status, "received");
  const afterRecvEast = env.rows("balances").find((b) => b.locationId === eastLoc._id && b.skuId === sku._id)!;
  assert.equal(afterRecvEast.onHand, "15");
  assert.equal(env.rows("ledgerEntries").length, beforeLedgerCount + 2);
  const recvLedger = env.rows("ledgerEntries").at(-1)!;
  assert.equal(recvLedger.changeType, "channel_receive");
  assert.equal(recvLedger.qtyDelta, "+15");
  assert.equal(recvLedger.balanceAfter, "15");
});

test("idempotency replays identical requestId without double-posting and rejects conflicting payload", async () => {
  const env = await seededEnv();
  const storeEast = env.rows("parties").find((p) => p.code === "STR-EAST")!;
  const eastWh = env.rows("warehouses").find((w) => w.partyId === storeEast._id)!;
  const eastLoc = env.rows("locations").find((l) => l.warehouseId === eastWh._id && l.zone === "display")!;
  const sku = env.rows("skus").find((s) => s.code === "CUP-500-BL")!;

  const beforeBal = env.rows("balances").find((b) => b.locationId === eastLoc._id && b.skuId === sku._id)!.onHand;
  const beforeLedger = env.rows("ledgerEntries").length;

  const payload = {
    requestId: "req-retail-idem-1",
    storeId: storeEast._id,
    warehouseId: eastWh._id,
    locationId: eastLoc._id,
    customerName: "王女士",
    paymentMethod: "external_qr",
    paymentRef: "POS-9001",
    lines: [{ skuId: sku._id, qty: "2" }],
  };

  const first = await env.call("store_east", "retailSales.record", payload);
  assert.equal(first.ok, true);
  assert.equal(first.data.paymentStatus, "staff_confirmed");

  // Replay exact same requestId + payload
  const replay = await env.call("store_east", "retailSales.record", payload);
  assert.equal(replay.ok, true);
  assert.equal(replay.data.saleId, first.data.saleId);

  // Stock only deducted once!
  const afterBal = env.rows("balances").find((b) => b.locationId === eastLoc._id && b.skuId === sku._id)!.onHand;
  assert.equal(Number(afterBal), Number(beforeBal) - 2);
  assert.equal(env.rows("ledgerEntries").length, beforeLedger + 1);

  // Replay same requestId with different qty -> CONFLICT
  const conflict = await env.call("store_east", "retailSales.record", {
    ...payload,
    lines: [{ skuId: sku._id, qty: "5" }],
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, "CONFLICT");
});

test("ordering event enforces promo price, quota limit, and restores quota on cancel", async () => {
  const env = await seededEnv();
  const dist = env.rows("parties").find((p) => p.code === "DIST-HQ")!;
  const storeSouth = env.rows("parties").find((p) => p.code === "STR-SOUTH")!;
  const event = env.rows("orderingEvents")[0]!;
  const sku = env.rows("skus").find((s) => s.code === "LMP-PRO-BK")!; // limit 60, reserved 20 -> remaining 40

  // Exceeding remaining quota (45 > 40) must fail
  const tooMany = await env.call("store_south", "channelOrders.submit", {
    requestId: "req-ev-over",
    storeId: storeSouth._id,
    distributorId: dist._id,
    eventId: event._id,
    lines: [{ skuId: sku._id, qty: "45" }],
  });
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.code, "EVENT_QUOTA_EXCEEDED");

  // Within remaining quota (30 <= 40) succeeds with eventPrice 70
  const okOrder = await env.call("store_south", "channelOrders.submit", {
    requestId: "req-ev-ok",
    storeId: storeSouth._id,
    distributorId: dist._id,
    eventId: event._id,
    lines: [{ skuId: sku._id, qty: "30" }],
  });
  assert.equal(okOrder.ok, true);
  assert.equal(okOrder.data.totalAmount, "2100"); // 30 * 70

  const evItemAfter = env.rows("orderingEventItems").find((i) => i.eventId === event._id && i.skuId === sku._id)!;
  assert.equal(evItemAfter.reservedQty, "50");

  // Cancel order restores quota back to 20
  const cancelled = await env.call("store_south", "channelOrders.cancel", {
    requestId: "req-ev-cancel",
    orderId: okOrder.data.orderId,
    expectedVersion: 1,
  });
  assert.equal(cancelled.ok, true);
  const evItemRestored = env.rows("orderingEventItems").find((i) => i.eventId === event._id && i.skuId === sku._id)!;
  assert.equal(evItemRestored.reservedQty, "20");
});

test("stock count posts discrepancy adjustment to balance and ledger", async () => {
  const env = await seededEnv();
  const storeSouth = env.rows("parties").find((p) => p.code === "STR-SOUTH")!;
  const southWh = env.rows("warehouses").find((w) => w.partyId === storeSouth._id)!;
  const southLoc = env.rows("locations").find((l) => l.warehouseId === southWh._id && l.zone === "display")!;
  const sku = env.rows("skus").find((s) => s.code === "BOX-45L-CR")!; // 50 - 18 = 32 onHand

  const created = await env.call("store_south", "counts.create", {
    requestId: "req-sc-1",
    partyId: storeSouth._id,
    warehouseId: southWh._id,
    locationId: southLoc._id,
    postNow: true,
    note: "季度盘点",
    lines: [{ skuId: sku._id, countedQty: "30" }],
  });
  assert.equal(created.ok, true);
  assert.equal(created.data.status, "posted");

  const bal = env.rows("balances").find((b) => b.locationId === southLoc._id && b.skuId === sku._id)!;
  assert.equal(bal.onHand, "30");
  const ledger = env.rows("ledgerEntries").at(-1)!;
  assert.equal(ledger.changeType, "count_adjust");
  assert.equal(ledger.qtyDelta, "-2");
  assert.equal(ledger.balanceAfter, "30");
});

test("permissions enforce store scope and analytics aggregates real records", async () => {
  const env = await seededEnv();
  const dist = env.rows("parties").find((p) => p.code === "DIST-HQ")!;
  const storeSouth = env.rows("parties").find((p) => p.code === "STR-SOUTH")!;
  const sku = env.rows("skus").find((s) => s.code === "CUP-500-BL")!;

  // store_east cannot submit order for store_south
  const crossStore = await env.call("store_east", "channelOrders.submit", {
    requestId: "req-cross-1",
    storeId: storeSouth._id,
    distributorId: dist._id,
    lines: [{ skuId: sku._id, qty: "10" }],
  });
  assert.equal(crossStore.ok, false);
  assert.equal(crossStore.code, "FORBIDDEN");

  // store_east cannot access distributor analytics
  const deniedAnalytics = await env.call("store_east", "analytics.summary", { days: 30 });
  assert.equal(deniedAnalytics, null);

  // admin gets real aggregated analytics
  const stats = await env.call("admin", "analytics.summary", { days: 30 });
  assert.ok(stats);
  assert.equal(stats.kpis.purchaseCount, 2);
  assert.equal(stats.kpis.channelOrderCount, 4);
  assert.equal(stats.kpis.retailSaleCount, 2);
  assert.equal(stats.kpis.activeEvents, 1);
  assert.ok(stats.skuRanking.length >= 5);
  assert.equal(stats.storeRanking.length, 3);
});
