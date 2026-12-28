import type { MutationCtx } from "../_generated/server.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import { check } from "./errors.js";
import type { Payload } from "./core.js";
export async function rates(
  ctx: MutationCtx,
  itemId: Id<"items">,
  process: Doc<"processes">,
) {
  const entry = await ctx.db
    .query("rates")
    .withIndex("by_item_process", (q) =>
      q.eq("itemId", itemId).eq("processId", process._id),
    )
    .unique();
  const { wageMode, pieceRate, hourRate } = entry ?? process;
  return { wageMode, pieceRate, hourRate };
}
export function collectValues(
  fields: Doc<"processes">["fields"],
  input: unknown,
) {
  check(input == null || Array.isArray(input), "采集内容无效");
  const answers = new Map<string, string>();
  for (const entry of input ?? []) {
    check(
      entry &&
        typeof entry.name === "string" &&
        typeof entry.value === "string" &&
        entry.value.length <= 1000 &&
        !answers.has(entry.name) &&
        fields?.some((f) => f.name === entry.name),
      "请核对采集字段",
    );
    answers.set(entry.name, entry.value.trim());
  }
  return (fields ?? []).map((f) => {
    const value = answers.get(f.name) ?? "";
    check(value || !f.required, "请填写" + f.name);
    if (value) {
      if (f.kind === "choice")
        check(f.options.includes(value), "请重新选择" + f.name);
      if (f.kind === "number")
        check(/^-?\d+(\.\d+)?$/.test(value), f.name + " 应为数字");
      if (f.kind === "time")
        check(
          /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value) &&
            Number.isFinite(Date.parse(value)),
          f.name + " 应为日期时间",
        );
    }
    return { name: f.name, value };
  });
}
export async function validateReport(
  ctx: MutationCtx,
  op: Doc<"workOrderOperations">,
  memberId: string,
  p: Payload,
) {
  const process = await ctx.db.get("processes", op.processId);
  check(
    process && (!process.reporterIds || process.reporterIds.includes(memberId)),
    "该员工没有此工序的报工权限",
  );
  if (op.defectReasonIds && Array.isArray(p.defects))
    for (const d of p.defects)
      check(op.defectReasonIds.includes(d?.reasonId), "不良品项不适用于此工序");
  return collectValues(op.fields, p.values);
}
