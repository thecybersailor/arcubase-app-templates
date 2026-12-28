import { add, sub, max, mul, div, cmp, min } from "./decimal.js";
import { check } from "./errors.js";

export type Supply = {
  kind: "make" | "buy" | "outsource";
  onHand: string;
  projected: string;
  safetyStock: string;
  baseQty: string;
  parts: { itemId: string; qtyPer: string; scrapRate: string }[];
};
type Demand = {
  source: string;
  itemId: string;
  qty: string;
  priority: number;
  due: number;
};
type Allocation = {
  source: string;
  itemId: string;
  levelCode: string;
  level: number;
  parent?: number;
  grossQty: string;
  projectedAvailable: string;
  allocatedAvailable: string;
  shortageQty: string;
  plannedAdd: string;
  onHand: string;
  safetyStock: string;
};

export function calculate(supply: Map<string, Supply>, orders: Demand[]) {
  const pool = new Map<string, string>();
  const result: Allocation[] = [];
  const path = new Set<string>();
  function expand(
    source: string,
    itemId: string,
    grossQty: string,
    levelCode: string,
    parent?: number,
  ) {
    check(!path.has(itemId), "物料清单存在循环引用");
    check(
      path.size < 64 && result.length < 2000,
      "物料清单层级或行数过多，请拆分计算",
    );
    const item = supply.get(itemId);
    check(item, "物料已停用或不存在");
    const projectedAvailable = pool.get(itemId) ?? item.projected;
    const allocatedAvailable = min(max("0", projectedAvailable), grossQty);
    const shortageQty = sub(grossQty, allocatedAvailable);
    pool.set(itemId, sub(projectedAvailable, allocatedAvailable));
    const pos = result.length;
    result.push({
      source,
      itemId,
      levelCode,
      level: path.size,
      parent,
      grossQty,
      projectedAvailable,
      allocatedAvailable,
      shortageQty,
      plannedAdd: shortageQty,
      onHand: item.onHand,
      safetyStock: item.safetyStock,
    });
    if (item.kind !== "make" || cmp(shortageQty, "0") <= 0) return;
    path.add(itemId);
    check(cmp(item.baseQty, "0") > 0, "物料清单基准数量应大于零");
    for (const [i, part] of item.parts.entries()) {
      const qty = div(
        mul(mul(shortageQty, part.qtyPer), add("1", part.scrapRate)),
        item.baseQty,
      );
      check(cmp(qty, "0") > 0, "物料用量必须大于零");
      expand(source, part.itemId, qty, levelCode + "." + (i + 1), pos);
    }
    path.delete(itemId);
  }
  const sorted = [...orders].sort(
    (a, b) => b.priority - a.priority || a.due - b.due,
  );
  for (const [i, o] of sorted.entries())
    expand(o.source, o.itemId, o.qty, String(i + 1));
  return result;
}

export type Slot = {
  id: string;
  start: number;
  end: number;
  priority: number;
  fixed?: boolean;
};
export function place(existing: Slot[], incoming: Slot, insert: boolean) {
  check(
    Number.isSafeInteger(incoming.start) &&
      Number.isSafeInteger(incoming.end) &&
      incoming.start > 0 &&
      incoming.end > incoming.start &&
      incoming.end < 8640000000000000,
    "计划结束时间应晚于开始时间",
  );
  const shifted: Slot[] = [];
  let cursor = incoming.end;
  for (const slot of [...existing].sort((a, b) => a.start - b.start)) {
    if (slot.id === incoming.id || slot.end <= incoming.start) continue;
    if (slot.start >= cursor) break;
    check(insert, "该设备时段已排产，请更换时间或选择优先插单");
    check(
      !slot.fixed && slot.priority < incoming.priority,
      "插单不能顺延已开工或同等及更高优先级的工序",
    );
    const end = cursor + (slot.end - slot.start);
    shifted.push({ ...slot, start: cursor, end });
    cursor = end;
  }
  return shifted;
}

export function overdue(
  status: string,
  planEnd: number | undefined,
  now: number,
) {
  return status !== "done" && planEnd !== undefined && planEnd < now;
}
