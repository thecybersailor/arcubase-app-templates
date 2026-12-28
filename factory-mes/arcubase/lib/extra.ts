import type { GenericId } from "arcubase/values";
import { components } from "../_generated/api.js";
import type { MutationCtx } from "../_generated/server.js";
import type { Id, TableName } from "../_generated/dataModel.js";
import { id, nextNo, num, text, type Actor, type Payload } from "./core.js";
import { check } from "./errors.js";
import { cmp, decimal } from "./decimal.js";
import { payload } from "./workOrders.js";
function option<const T extends string>(
  p: Payload,
  key: string,
  values: readonly T[],
): T {
  const v = text(p, key);
  check(
    values.some((k) => k === v),
    "请选择有效选项",
  );
  return v as T;
}
function qty(p: Payload, key: string, positive = false) {
  const n = decimal(text(p, key));
  check(cmp(n, "0") >= (positive ? 1 : 0), "数量或单价超出范围");
  return n;
}
async function ref<T extends TableName>(
  ctx: MutationCtx,
  t: T,
  value: unknown,
) {
  const result = await id(ctx, t, value);
  check(await ctx.db.get(t, result));
  return result;
}
function list(v: unknown) {
  check(Array.isArray(v) && v.length <= 100, "明细最多 100 条");
  return v;
}
function pricing(p: Payload) {
  return {
    wageMode: option(p, "wageMode", ["piece", "time"]),
    pieceRate: qty(p, "pieceRate"),
    hourRate: qty(p, "hourRate"),
  };
}
export async function extra(
  ctx: MutationCtx,
  actor: Actor,
  action: string,
  p: Payload,
): Promise<{ id: string }> {
  if (action === "read") {
    const inbox = components.inbox.api;
    const m = await ctx.runQuery(inbox.getForRecipient, {
      recipientId: actor.id,
      messageId: text(p, "id") as GenericId<"inbox.messages">,
    });
    check(m);
    await ctx.runMutation(inbox.markRead, {
      recipientId: actor.id,
      messageId: m.messageId,
      seenVersion: m.messageVersion,
    });
    return { id: m.messageId };
  }
  if (action === "settings") {
    const row = await ctx.db.query("settings").first();
    check(row && p.version === row.version, "设置已更新，请刷新");
    const overReportRatio = qty(p, "overReportRatio");
    await ctx.db.patch("settings", row._id, {
      factoryName: text(p, "factoryName"),
      allowOverReport: p.allowOverReport === true,
      allowLateReport: p.allowLateReport === true,
      backflushOnReport: p.backflushOnReport === true,
      requireReportApproval: p.requireReportApproval === true,
      overReportRatio,
      version: row.version + 1,
    });
    return { id: row._id };
  }
  if (action === "template") {
    const key = await ref(ctx, "printTemplates", p.id);
    const fields = ["no", "product", "qty", "spec", "code"];
    await ctx.db.patch("printTemplates", key, {
      line1Field: option(p, "line1Field", fields),
      line2Field: option(p, "line2Field", fields),
    });
    return { id: key };
  }
  check(action === "master");
  const table = text(p, "table");
  if (table === "rates") {
    const itemId = await ref(ctx, "items", p.itemId),
      processId = await ref(ctx, "processes", p.processId);
    const row = await ctx.db
      .query("rates")
      .withIndex("by_item_process", (q) =>
        q.eq("itemId", itemId).eq("processId", processId),
      )
      .unique();
    if (!row)
      return {
        id: await ctx.db.insert("rates", { itemId, processId, ...pricing(p) }),
      };
    await ctx.db.patch("rates", row._id, pricing(p));
    return { id: row._id };
  }
  if (table === "boms") {
    const itemId = await ref(ctx, "items", p.itemId);
    const previous = await ctx.db
      .query("boms")
      .withIndex("by_item_active", (q) =>
        q.eq("itemId", itemId).eq("active", true),
      )
      .unique();
    if (previous) await ctx.db.patch("boms", previous._id, { active: false });
    const bomId = await ctx.db.insert("boms", {
      itemId,
      baseQty: qty(p, "baseQty", true),
      active: true,
      version: await nextNo(ctx, "BOM"),
    });
    const entries = list(p.lines);
    check(entries.length, "请添加用料");
    for (const [i, raw] of entries.entries()) {
      const row = payload(raw),
        componentItemId = await ref(ctx, "items", row.componentItemId);
      const operationSeq = num(row, "operationSeq");
      check(
        Number.isInteger(operationSeq) && operationSeq >= 1,
        "请输入投料工序序号",
      );
      await ctx.db.insert("bomLines", {
        bomId,
        position: i + 1,
        componentItemId,
        operationSeq,
        issueMethod: option(row, "issueMethod", ["pick", "backflush"]),
        qtyPer: qty(row, "qtyPer", true),
        scrapRate: qty(row, "scrapRate"),
      });
    }
    const edges = new Map<string, string[]>();
    for (const b of (await ctx.db.query("boms").collect()).filter(
      (b) => b.active,
    ))
      edges.set(
        b.itemId,
        (
          await ctx.db
            .query("bomLines")
            .withIndex("by_bom_pos", (q) => q.eq("bomId", b._id))
            .collect()
        ).map((l) => l.componentItemId),
      );
    const visited = new Set<string>();
    function visit(n: string) {
      check(n !== itemId, "物料清单存在循环引用");
      if (visited.has(n)) return;
      visited.add(n);
      edges.get(n)?.forEach(visit);
    }
    edges.get(itemId)?.forEach(visit);
    return { id: bomId };
  }
  const name = text(p, "name");
  if (table === "partners")
    return {
      id: await ctx.db.insert("partners", {
        name,
        kind: option(p, "kind", ["customer", "supplier", "outsourcer"]),
      }),
    };
  if (table === "lines")
    return {
      id: await ctx.db.insert("lines", {
        name,
        kind: option(p, "kind", ["machine", "line"]),
        workshopId: p.workshopId
          ? await ref(ctx, "workshops", p.workshopId)
          : undefined,
      }),
    };
  const code = p.code ? text(p, "code") : await nextNo(ctx, "MD");
  check(
    table === "items" ||
      table === "processes" ||
      table === "defectReasons" ||
      table === "routings" ||
      table === "warehouses",
  );
  const existing = (await ctx.db.query(table).collect()).find(
    (x) => x.code === code,
  );
  check(!existing || existing._id === p.id, "编号已存在");
  if (table === "warehouses")
    return {
      id: await ctx.db.insert("warehouses", {
        code,
        name,
        kind: option(p, "kind", [
          "raw",
          "semi",
          "finished",
          "line",
          "outsource",
        ]),
      }),
    };
  if (table === "defectReasons")
    return {
      id: await ctx.db.insert("defectReasons", { code, name, active: true }),
    };
  if (table === "items") {
    const data = {
      code,
      name,
      spec: typeof p.spec === "string" ? p.spec : "",
      unit: text(p, "unit"),
      safetyStock: qty(p, "safetyStock"),
      kind: option(p, "kind", ["raw", "semi", "finished", "auxiliary"]),
      supplyType: option(p, "supplyType", ["make", "buy", "outsource"]),
      defaultRoutingId: p.defaultRoutingId
        ? await ref(ctx, "routings", p.defaultRoutingId)
        : undefined,
      defaultWarehouseId: await ref(ctx, "warehouses", p.defaultWarehouseId),
      active: true,
    };
    if (!p.id) return { id: await ctx.db.insert("items", data) };
    const key = await ref(ctx, "items", p.id);
    await ctx.db.patch("items", key, data);
    return { id: key };
  }
  if (table === "processes") {
    const members = await ctx.runQuery(
      components.organization.api.listMembers,
      {},
    );
    const reporterIds =
      p.reporterIds === undefined
        ? undefined
        : list(p.reporterIds).map((v) => {
            check(
              typeof v === "string" &&
                members.some((m) => m._id === v && m.status === "active"),
            );
            return v;
          });
    check(!reporterIds || reporterIds.length, "请指定报工人员");
    const defectReasonIds: Id<"defectReasons">[] = [];
    for (const v of list(p.defectReasonIds))
      defectReasonIds.push(await ref(ctx, "defectReasons", v));
    const fields = list(p.fields).map((v) => {
      const f = payload(v),
        kind = option(f, "kind", ["text", "number", "time", "choice"]);
      const options =
        kind === "choice" ? list(f.options).map((x) => text({ x }, "x")) : [];
      check(kind !== "choice" || options.length, "单选字段需要设置选项");
      return {
        kind,
        options,
        name: text(f, "name"),
        required: f.required === true,
      };
    });
    check(
      new Set(fields.map((f) => f.name)).size === fields.length,
      "采集字段名称不能重复",
    );
    const data = {
      code,
      name,
      ...pricing(p),
      fields,
      defectReasonIds,
      reporterIds,
      reportRatio: qty(p, "reportRatio", true),
      sopText: p.sopText ? text(p, "sopText") : "",
      isOutsource: p.isOutsource === true,
      needInspection: p.needInspection === true,
    };
    if (!p.id) return { id: await ctx.db.insert("processes", data) };
    const key = await ref(ctx, "processes", p.id);
    await ctx.db.patch("processes", key, data);
    return { id: key };
  }
  const steps = list(p.steps);
  check(steps.length > 0, "请至少选择一道工序");
  const routingId = p.id
    ? await ref(ctx, "routings", p.id)
    : await ctx.db.insert("routings", { name, code });
  if (p.id) {
    await ctx.db.patch("routings", routingId, { name, code });
    for (const row of await ctx.db
      .query("routingSteps")
      .withIndex("by_routing_seq", (q) => q.eq("routingId", routingId))
      .collect())
      await ctx.db.delete("routingSteps", row._id);
  }
  for (const [i, v] of steps.entries()) {
    const row = payload(v),
      subRoutingId = row.subRoutingId
        ? await ref(ctx, "routings", row.subRoutingId)
        : undefined;
    if (subRoutingId)
      check(
        subRoutingId !== routingId &&
          !(
            await ctx.db
              .query("routingSteps")
              .withIndex("by_routing_seq", (q) =>
                q.eq("routingId", subRoutingId),
              )
              .collect()
          ).some((s) => s.subRoutingId),
        "仅支持两级工艺路线",
      );
    await ctx.db.insert("routingSteps", {
      routingId,
      seq: i + 1,
      subRoutingId,
      processId: await ref(ctx, "processes", row.processId),
      reportRatio: qty(row, "reportRatio", true),
      stdMinutesPerUnit: qty(
        { stdMinutesPerUnit: "1", ...row },
        "stdMinutesPerUnit",
        true,
      ),
      defaultLineId: row.defaultLineId
        ? await ref(ctx, "lines", row.defaultLineId)
        : undefined,
    });
  }
  return { id: routingId };
}
