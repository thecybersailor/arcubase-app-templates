import assert from "node:assert/strict";
import test from "node:test";
import {
  missingCombinations,
  parseValues,
  reorder,
} from "../src/productMatrix.js";

const color = { name: "Color", values: ["Red", "Blue"] };
const size = { name: "Size", values: ["S", "M"] };
test("matrix fills only missing combinations in merchant order", () => {
  const occupied = [
    { name: "Size", value: "M" },
    { name: "Color", value: "Blue" },
  ];
  const rows = missingCombinations([color, size], [occupied]);
  assert.deepEqual(
    rows.map((row) => row.map((x) => x.value)),
    [
      ["Red", "S"],
      ["Red", "M"],
      ["Blue", "S"],
    ],
  );
  assert.deepEqual(missingCombinations([size, color], [occupied, ...rows]), []);
  assert.deepEqual(reorder([size, color], 1, 0), [color, size]);
});
test("option values accept Chinese separators and preserve first occurrence", () => {
  assert.deepEqual(parseValues("Red，Blue, Red , ,Gold"), [
    "Red",
    "Blue",
    "Gold",
  ]);
});
test("large matrices can be generated in batches and invalid options are rejected", () => {
  assert.throws(() => missingCombinations([{ ...size, values: [] }], []));
  assert.equal(
    missingCombinations(
      Array.from({ length: 32 }, (_, i) => ({ ...size, name: String(i) })),
      [],
      50,
    ).length,
    50,
  );
});
