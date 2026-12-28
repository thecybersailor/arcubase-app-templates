import { add, positive, sub } from "./decimal.js";

export function precedingDemand(
  lines: readonly { skuId: string; qty: string }[],
) {
  const totals = new Map<string, string>();
  return lines.map(({ skuId, qty }) => {
    const prior = totals.get(skuId) ?? "0";
    if (positive(qty)) totals.set(skuId, add(prior, qty));
    return prior;
  });
}

export function remainingSupply(
  rows: readonly { available: string }[],
  prior: string,
) {
  // Reservation skips depleted tracking numbers, including negative balances.
  const supply = rows.reduce(
    (n, r) => (positive(r.available) ? add(n, r.available) : n),
    "0",
  );
  const remaining = sub(supply, prior);
  return positive(remaining) ? remaining : "0";
}
