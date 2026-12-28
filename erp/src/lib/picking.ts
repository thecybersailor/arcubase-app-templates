import type { api } from "../../arcubase/_generated/api.js";
import type { Data } from "./useView.js";
import { add, sub, numeric, positive } from "./decimal.js";

import type { Message } from "./useRequest.js";
export type Picking = Data<typeof api.operations.get>;
type Line = Picking["lines"][number];
export type Entry = { qty: string; trackingCode?: string };
export type Edits = Record<string, Entry[]>;
export function entries(line: Line, edits: Edits): Entry[] {
  return (
    edits[line.moveId] ??
    line.details.map(({ qty, trackingCode }) => ({ qty, trackingCode }))
  );
}

export function preview(op: Picking, edits: Edits) {
  const remaining: { name: string; left: string; unit: string }[] = [];
  const totals = new Map<
    string,
    {
      skuId: Line["skuId"];
      trackingCode?: string;
      qty: string;
      name: string;
      unit: string;
    }
  >();
  const serials = new Set<string>();
  let error: Message = "",
    any = false;
  const lines = op.lines.map((line, i) => {
    const { skuId, tracking, moveId, demand, unit } = line;
    const name = [line.name, line.spec].filter(Boolean).join(" · ");
    const issue = (key: string): Message => [key, { line: i + 1, name }];
    let actual = "0";
    const details: Entry[] = [];
    for (const row of entries(line, edits)) {
      const qty = row.qty || "0";
      if (!numeric(qty)) {
        error ||= issue("第 {line} 行 {name}，请填写非负实际数量");
        continue;
      }
      if (!positive(qty)) continue;
      const trackingCode = row.trackingCode?.trim() || undefined;
      const key = JSON.stringify([skuId, trackingCode]);
      if (tracking !== "none" && !trackingCode)
        error ||= issue(
          tracking === "lot"
            ? "第 {line} 行 {name}，请填写批号"
            : "第 {line} 行 {name}，请填写序列号",
        );
      if (tracking === "serial") {
        if (sub(qty, "1") !== "0")
          error ||= issue("第 {line} 行 {name}，每个序列号只能登记一件");
        if (serials.has(key))
          error ||= issue("第 {line} 行 {name}，序列号重复");
        serials.add(key);
      }
      if (
        line.productKind === "stock" &&
        (op.kind === "发货" || op.kind === "内部调拨")
      ) {
        totals.set(key, {
          skuId,
          trackingCode,
          name,
          unit,
          qty: add(totals.get(key)?.qty ?? "0", qty),
        });
      }
      details.push({ qty, trackingCode });
      actual = add(actual, qty);
      any = true;
    }
    const left = sub(demand, actual);
    if (positive(left)) remaining.push({ name, left, unit });
    if (op.kind === "内部调拨" && left.startsWith("-"))
      error ||= issue("第 {line} 行 {name}，调拨实绩不能超过计划量");
    return { moveId, details };
  });
  if (!any) error ||= "请至少填写一条正数实绩，缺货时请补货后重新检查";
  const warnings: { name: string; after: string; unit: string }[] = [];
  const balances = Array.from(
    totals.values(),
    ({ skuId, trackingCode, qty, name, unit }) => {
      const row = op.balances.find(
        (b) => b.skuId === skuId && b.trackingCode === trackingCode,
      );
      const after = sub(row?.onHand ?? "0", qty);
      if (op.kind === "发货" && after.startsWith("-"))
        warnings.push({
          name: trackingCode ? name + " · " + trackingCode : name,
          after,
          unit,
        });
      return { skuId, trackingCode, balanceVersion: row?.balanceVersion ?? 0 };
    },
  );
  return { lines, balances, remaining, warnings, error };
}
