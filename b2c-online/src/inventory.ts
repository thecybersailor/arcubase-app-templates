import type { Snapshot } from "./ui";

// Matches the untracked inventory sentinel in arcubase/lib/offer.ts.
export const unlimited = 9223372036854775807n;

const bySnapshot = new WeakMap<Snapshot, Map<string, bigint>>();
export function availableAt(
  data: Snapshot,
  variantId: string,
  locationId: string,
) {
  let index = bySnapshot.get(data);
  if (!index) {
    index = new Map(
      data.availability?.map((row) => [
        JSON.stringify([row.variantId, row.locationId]),
        row.available,
      ]),
    );
    bySnapshot.set(data, index);
  }
  return index.get(JSON.stringify([variantId, locationId])) ?? 0n;
}

export function stockNote(rules?: {
  bundle?: readonly unknown[];
  tracked?: boolean;
}) {
  if (rules?.bundle?.length) return "Based on component stock";
  if (rules?.tracked === false) return "Not tracked";
}
