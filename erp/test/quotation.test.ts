import assert from "node:assert/strict";
import test from "node:test";
import { money, mul, sub } from "../src/lib/decimal.js";
import { precedingDemand, remainingSupply } from "../src/lib/quotation.js";

test("Money preserves approval precision and pads cents", () => {
  assert.equal(money(mul("3", "1666.666")), "¥4,999.998");
  assert.equal(money("4999.999"), "¥4,999.999");
  assert.equal(money("5000"), "¥5,000.00");
  assert.equal(money("5000.00000000001"), "¥5,000.00000000001");
});

test("Only preceding demand for the same SKU consumes reservable stock", () => {
  const prior = precedingDemand([
    { skuId: "a", qty: "6" },
    { skuId: "b", qty: "3" },
    { skuId: "a", qty: "6" },
    { skuId: "a", qty: "1" },
  ]);
  assert.deepEqual(prior, ["0", "0", "6", "12"]);
  const rows = [
    { available: "6.1" },
    { available: "3.9" },
    { available: "-4" },
  ];
  assert.equal(sub("6", remainingSupply(rows, prior[2])), "2");
  assert.equal(remainingSupply(rows, prior[3]), "0");
});
