import test from "node:test";
import assert from "node:assert/strict";
import {
  printLabels,
  printSheets,
  type PrintData,
} from "../src/lib/printing.js";
import { printZh } from "../src/locales/print.js";

const data = {
  role: "manager",
  orders: [
    {
      _id: "o",
      number: "SO0001",
      currency: "CNY",
      shippingAddress: {
        recipient: "林明",
        line1: "人民路",
        countryCode: "CN",
      },
      itemsMinor: 9000n,
      discountMinor: 500n,
      shippingMinor: 100n,
      totalMinor: 8600n,
    },
  ],
  orderLines: [
    {
      _id: "l",
      orderId: "o",
      quantity: 9n,
      title: "茶杯",
      sku: "001",
      selectedOptions: [{ name: "颜色", value: "蓝色" }],
      bundle: [{ sku: "CUP", quantity: 2n }],
    },
  ],
  orderAmountItems: [
    { orderId: "o", orderLineId: "l", unitPriceMinor: 1000n, netMinor: 8500n },
  ],
  fulfillmentOrders: [
    { _id: "j", orderId: "o", status: "open", locationId: "a" },
  ],
  locations: [{ _id: "a", name: "上海" }],
  inventoryLevels: [{ _id: "i", onHand: 3n, committed: 2n }],
  fulfillmentOrderLines: [
    {
      _id: "a",
      orderLineId: "l",
      inventoryLevelId: "i",
      fulfillmentOrderId: "j",
      quantity: 9n,
      fulfilledQuantity: 3n,
      backordered: 4n,
    },
  ],
  fulfillmentLines: [
    { fulfillmentId: "f1", fulfillmentOrderLineId: "a", quantity: 1n },
    { fulfillmentId: "f2", fulfillmentOrderLineId: "a", quantity: 2n },
  ],
  products: [{ _id: "p", title: "茶杯" }],
} as unknown as PrintData;
const t = (k: string) => printZh[k] ?? k;
test("manager order sheets use order snapshots, currency and exact amounts", () => {
  const input = { orders: data.orders };
  const text = JSON.stringify(printSheets(data, input, t));
  for (const value of [
    "茶杯",
    "蓝色",
    "CNY",
    "10.00",
    "85.00",
    "86.00",
    "林明",
  ])
    assert.ok(text.includes(value), value);
  assert.throws(() => printSheets({ ...data, role: "fulfillment" }, input, t));
});
test("one packing slip uses only the selected shipment and omits prices", () => {
  const fulfillment = {
    _id: "f2",
    fulfillmentOrderId: "j",
    trackingNumber: "000123",
  } as NonNullable<Parameters<typeof printSheets>[1]["fulfillment"]>;
  const [sheet] = printSheets(data, { fulfillment }, t);
  assert.equal(sheet.lines.length, 1);
  assert.match(JSON.stringify(sheet.lines), /CUP × 4/);
  assert.match(JSON.stringify(sheet), /000123/);
  assert.doesNotMatch(JSON.stringify(sheet), /CNY|10\.00|85\.00|86\.00/);
});
test("picking includes ready items and replenished units only", () => {
  const job = data.fulfillmentOrders[0];
  const [sheet] = printSheets({ ...data, role: "fulfillment" }, { job }, t);
  assert.match(JSON.stringify(sheet), /CUP × 6/);
  assert.match(JSON.stringify(sheet), /上海/);
  assert.doesNotMatch(JSON.stringify(sheet), /CNY|10\.00|85\.00|86\.00/);
  assert.throws(() =>
    printSheets(data, { job: { ...job, status: "closed" } }, t),
  );
});
test("barcode labels retain leading zeros and never substitute SKU", () => {
  const variants = [
    { productId: "p", sku: "A", barcode: "000234" },
    { productId: "p", sku: "B", barcode: " " },
    { productId: "p", sku: "C", barcode: "007" },
  ] as Parameters<typeof printLabels>[1];
  const { labels, missing } = printLabels(data, variants);
  assert.deepEqual(
    labels.map((l) => l.code),
    ["000234", "007"],
  );
  assert.deepEqual(missing, ["B"]);
  assert.match(JSON.stringify(labels), /茶杯/);
});

test("non-ASCII barcode text cannot be silently reinterpreted by CODE128", () => {
  const variants = [
    { productId: "p", sku: "D", barcode: "茶杯" },
  ] as Parameters<typeof printLabels>[1];
  assert.throws(() => printLabels(data, variants), /Code 128/);
});

test("no pick list when every remaining unit is backordered", () => {
  const stock = {
    ...data,
    inventoryLevels: [],
    fulfillmentOrderLines: data.fulfillmentOrderLines.map((l) => ({
      ...l,
      backordered: 6n,
    })),
  };
  assert.throws(
    () => printSheets(stock, { job: data.fulfillmentOrders[0] }, t),
    /No items ready/,
  );
});
