import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import type { Id, Doc } from "./_generated/dataModel.js";
import { grants, permission, notify } from "./lib/core.js";
import { createOrder, operations } from "./lib/workOrders.js";
import { mul } from "./lib/decimal.js";

const roles = {
  admin: "系统管理员",
  planner: "计划员",
  supervisor: "车间主管",
  operator: "操作工",
  warehouse: "仓管员",
  qc: "质检员",
  finance: "财务",
  sales: "销售跟单",
};
const accounts = [
  ["admin", "陈卓", "admin"],
  ["planner", "徐晓", "planner"],
  ["supervisor", "林海", "supervisor"],
  ["operator1", "王磊", "operator"],
  ["operator2", "周敏", "operator"],
  ["warehouse", "沈知远", "warehouse"],
  ["qc", "李静", "qc"],
  ["finance", "程薇", "finance"],
  ["sales", "吴洋", "sales"],
  ["inactive", "离职员工", "operator"],
] as const;
export const seed = mutation({
  args: {
    identities: v.optional(
      v.object({
        admin: v.string(),
        planner: v.string(),
        supervisor: v.string(),
        operator1: v.string(),
        operator2: v.string(),
        warehouse: v.string(),
        qc: v.string(),
        finance: v.string(),
        sales: v.string(),
        inactive: v.string(),
      }),
    ),
  },
  returns: v.object({ seeded: v.boolean() }),
  handler: async (ctx, { identities }) => {
    if (
      ctx.auth.identity.mode !== "anonymous" ||
      ctx.auth.identity.actor !== "admin"
    )
      throw businessError("Use the local development runner.");
    const org = components.organization.api,
      perms = components.permissions.api;
    if (
      (await ctx.db.query("settings").first()) ||
      (await ctx.runQuery(org.listMembers, {})).length
    )
      return { seeded: false };
    const staff: Record<string, string> = {};
    for (const [key, name] of Object.entries(roles)) {
      const roleId = await ctx.runMutation(perms.createRole, {
        key,
        name,
        initialPermissions: grants[key].map((a) => ({
          permission: permission(a),
          scope: key === "operator" ? ("self" as const) : ("all" as const),
        })),
      });
      for (const [login, display, r] of accounts) {
        if (r !== key) continue;
        const memberId = await ctx.runMutation(org.createMember, {
          name: display,
          identityKey: identities?.[login] ?? "demo|" + login,
        });
        staff[login] = memberId;
        await ctx.runMutation(perms.assignRole, { memberId, roleId });
        if (login === "inactive")
          await ctx.runMutation(org.departMember, { memberId });
      }
    }
    const wh: Record<string, Id<"warehouses">> = {};
    for (const [kind, name] of [
      ["raw", "原料库"],
      ["semi", "半成品库"],
      ["finished", "成品库"],
      ["outsource", "外协仓"],
    ] as const)
      wh[kind] = await ctx.db.insert("warehouses", { code: kind, name, kind });
    await ctx.db.insert("settings", {
      key: "default",
      factoryName: "示例精密制造有限公司",
      allowOverReport: false,
      overReportRatio: "0",
      requireReportApproval: false,
      allowLateReport: true,
      backflushOnReport: true,
      version: 1,
    });
    const customerId = await ctx.db.insert("partners", {
      kind: "customer",
      name: "启明机电",
    });
    await ctx.db.insert("partners", { kind: "supplier", name: "恒远金属材料" });
    await ctx.db.insert("partners", {
      kind: "outsourcer",
      name: "嘉和表面处理",
    });
    const workshopId = await ctx.db.insert("workshops", {
      name: "精密加工车间",
    });
    const machines: Id<"lines">[] = [];
    for (let i = 1; i <= 15; i++)
      machines.push(
        await ctx.db.insert("lines", {
          workshopId,
          name:
            i <= 10
              ? String(i).padStart(2, "0") + " 号机"
              : i <= 13
                ? "注塑机 " + (i - 10)
                : "吹塑机 " + (i - 13),
          kind: i <= 10 ? "machine" : "line",
        }),
      );
    const reasons: Id<"defectReasons">[] = [];
    for (const name of ["尺寸偏大", "表面划痕", "气孔砂眼"])
      reasons.push(
        await ctx.db.insert("defectReasons", {
          name,
          code: "D0" + (reasons.length + 1),
          active: true,
        }),
      );
    const processes: Id<"processes">[] = [];
    for (const [i, name] of [
      "下料",
      "机加工",
      "检验",
      "装配",
      "包装",
      "表面处理",
    ].entries()) {
      processes.push(
        await ctx.db.insert("processes", {
          code: "P0" + (i + 1),
          name,
          reportRatio: "1",
          wageMode: i === 2 ? "time" : "piece",
          pieceRate: ["0.6", "1.8", "0", "2.5", "0.5", "0"][i],
          hourRate: "32",
          isOutsource: i === 5,
          needInspection: i === 2,
          defectReasonIds: i === 0 ? reasons.slice(0, 2) : reasons,
          sopText: [
            "核对材料牌号，按图纸尺寸下料。",
            "确认夹具锁紧后试切首件。",
            "使用校准后的游标卡尺复测。",
            "按装配图核对零件方向。",
            "核对数量与标签后封箱。",
            "核对外协批次。",
          ][i],
          fields:
            i === 2
              ? [
                  {
                    name: "自检结论",
                    kind: "choice",
                    required: true,
                    options: ["合格", "待复核"],
                  },
                  {
                    name: "实测直径（mm）",
                    kind: "number",
                    required: false,
                    options: [],
                  },
                ]
              : [],
        }),
      );
    }
    const routes: Id<"routings">[] = [];
    for (const [name, steps] of [
      ["精密总成 · 标准五工序", [0, 1, 2, 3, 4]],
      ["轴套 · 两道加工", [0, 1]],
      ["外协 · 表面处理", [5]],
    ] as const) {
      const routingId = await ctx.db.insert("routings", {
        name,
        code: "R0" + (routes.length + 1),
      });
      routes.push(routingId);
      for (const [i, index] of steps.entries())
        await ctx.db.insert("routingSteps", {
          routingId,
          seq: i + 1,
          processId: processes[index],
          reportRatio: "1",
          stdMinutesPerUnit: "2",
          defaultLineId: machines[index],
        });
    }
    const items: Id<"items">[] = [];
    for (const [i, [code, name, kind, supplyType, stock]] of (
      [
        ["CP001", "成品A", "finished", "make", "10"],
        ["BCP001", "半成品A", "semi", "make", "15"],
        ["BCP002", "半成品B", "semi", "outsource", "20"],
        ["YCL001", "原材料A", "raw", "buy", "800"],
        ["YCL002", "原材料B", "raw", "buy", "600"],
        ["FL001", "辅料A", "auxiliary", "buy", "300"],
      ] as const
    ).entries()) {
      const warehouseId = wh[kind === "auxiliary" ? "raw" : kind];
      const itemId = await ctx.db.insert("items", {
        code,
        name,
        kind,
        supplyType,
        spec: [
          "精密总成",
          "轴套 Φ32",
          "端盖 Φ65",
          "铝棒 6061",
          "冷轧钢板",
          "密封圈",
        ][i],
        unit: "件",
        defaultRoutingId: routes[i],
        safetyStock: i >= 3 ? "10" : "0",
        defaultWarehouseId: warehouseId,
        active: true,
      });
      items.push(itemId);
      await ctx.db.insert("stockBalances", {
        warehouseId,
        itemId,
        onHand: stock,
        reserved: "0",
        version: 1,
      });
    }
    for (const [parent, children] of [
      [0, [1, 2, 5]],
      [1, [3, 5]],
      [2, [4]],
    ] as const) {
      const bomId = await ctx.db.insert("boms", {
        itemId: items[parent],
        version: "1",
        baseQty: "1",
        active: true,
      });
      for (const [i, child] of children.entries())
        await ctx.db.insert("bomLines", {
          bomId,
          position: i + 1,
          componentItemId: items[child],
          qtyPer: "1",
          scrapRate: "0",
          operationSeq: 1,
          issueMethod: child === 5 ? "pick" : "backflush",
        });
    }
    for (const [kind, name] of [
      ["travelerA4", "工单流转卡 A4"],
      ["travelerA5", "工单流转卡 A5"],
      ["label30x40", "二维码 30×40 mm"],
      ["label80x60", "二维码 80×60 mm"],
      ["materialList", "用料清单"],
    ] as const)
      await ctx.db.insert("printTemplates", {
        code: kind,
        kind,
        name,
        isDefault: kind === "travelerA4",
        line1Field: "no",
        line2Field: "product",
      });
    const now = Date.now(),
      hour = 3600000;
    for (let i = 0; i < 3; i++) {
      const dueDate = now + (i + 2) * 24 * hour;
      const salesOrderId = await ctx.db.insert("salesOrders", {
        no: "XS-00" + (i + 1),
        customerId,
        orderDate: now,
        dueDate,
        priority: 5,
        status: "confirmed",
        createdBy: staff.sales,
        version: 1,
      });
      await ctx.db.insert("salesOrderLines", {
        salesOrderId,
        position: 1,
        itemId: items[i % 2],
        qty: ["100", "80", "240"][i],
        deliveredQty: "0",
        dueDate,
      });
    }
    return { seeded: true };
  },
});
export const examples = mutation({
  args: { index: v.float64() },
  returns: v.object({ seeded: v.boolean() }),
  handler: async (ctx, { index: i }) => {
    if (
      ctx.auth.identity.mode !== "anonymous" ||
      ctx.auth.identity.actor !== "admin" ||
      !Number.isInteger(i) ||
      i < 0 ||
      i > 8
    )
      throw businessError("Invalid local example.");
    const no = "GD-DEMO-0" + (i + 1);
    if (
      await ctx.db
        .query("workOrders")
        .withIndex("by_no", (q) => q.eq("no", no))
        .first()
    )
      return { seeded: false };
    const members = await ctx.runQuery(
      components.organization.api.listMembers,
      {},
    );
    const staff: Record<string, string> = {};
    for (const [login, name] of accounts) {
      const m = members.find((m) => m.name === name);
      if (m) staff[login] = m._id;
    }
    if (!staff.admin || !staff.operator1 || !staff.operator2)
      throw businessError("Initialize demo members first.");
    const actor = { id: staff.admin, name: "陈卓", roles: ["admin"] };
    const now = Date.now(),
      hour = 3600000;
    const items: Id<"items">[] = [];
    for (const code of ["CP001", "BCP001"])
      items.push(
        (await ctx.db
          .query("items")
          .withIndex("by_code", (q) => q.eq("code", code))
          .unique())!._id,
      );
    const machines = (await ctx.db.query("lines").collect())
      .filter((l) => l.kind === "machine")
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((l) => l._id);
    const reasons = (
      await ctx.db.query("defectReasons").withIndex("by_code").collect()
    ).map((r) => r._id);
    const planQty = String(100 + i * 20),
      planEnd = now + (i === 2 ? -2 : 8 + i * 4) * hour;
    const workOrderId = await createOrder(ctx, actor, {
      itemId: items[i % 2],
      planQty,
      planEnd,
      urgent: i === 1 || i === 2,
      no: "GD-DEMO-0" + (i + 1),
    });
    if (i === 4 || i === 7) return { seeded: true };
    const ops = await operations(ctx, workOrderId),
      finished = i === 5,
      active = finished ? ops.length : Math.min(i % 4, ops.length - 1);
    let defect = 0;
    for (const [j, op] of ops.entries()) {
      const done = j < active,
        qty = done ? planQty : j === active ? String(20 + i * 7) : "0";
      const memberId = i % 2 ? staff.operator1 : staff.operator2,
        lineId = machines[(i + j) % 10];
      const planStart = now + (i - 4 + j * 2) * hour;
      const bad = qty !== "0" && j === 0 && i % 2 === 0;
      if (bad) defect++;
      const status: Doc<"workOrderOperations">["status"] = done
        ? "done"
        : j === active
          ? "running"
          : "locked";
      await ctx.db.patch("workOrderOperations", op._id, {
        status,
        goodQty: qty,
        defectQty: bad ? "1" : "0",
        assigneeMemberIds: qty === "0" ? [] : [memberId],
        claimable: qty === "0",
        lineId,
        planStart: qty === "0" ? undefined : planStart,
        planEnd: qty === "0" ? undefined : planStart + 2 * hour,
      });
      if (qty === "0") continue;
      const endedAt = now - (active - j) * hour,
        unitRate = op.wageMode === "time" ? op.hourRate : op.pieceRate;
      await ctx.db.insert("reportLogs", {
        no: "BG-" + i + "-" + j,
        workOrderId,
        operationId: op._id,
        memberId,
        lineId,
        goodQty: qty,
        defectQty: bad ? "1" : "0",
        defects: bad
          ? [{ reasonId: reasons[i % 3 === 2 ? 1 : 0], qty: "1" }]
          : [],
        startedAt: endedAt - hour,
        endedAt,
        durationMinutes: "60",
        wageMode: op.wageMode,
        unitRate,
        wageAmount: mul(op.wageMode === "time" ? "1" : qty, unitRate),
        approval: i === 2 ? "pending" : "approved",
        approvedAt: i === 2 ? undefined : endedAt,
        late: false,
        reversed: false,
        requestId: "seed-" + i + "-" + j,
        createdAt: endedAt,
      });
    }
    const goodQty = finished
      ? planQty
      : active === ops.length - 1
        ? String(20 + i * 7)
        : "0";
    await ctx.db.patch("workOrders", workOrderId, {
      status: finished ? "finished" : "running",
      actualStart: now - 12 * hour,
      actualEnd: finished ? now : undefined,
      goodQty,
      finishedQty: goodQty,
      defectQty: String(defect),
    });
    if (i === 2) {
      await notify(ctx, staff.admin, "工单 GD-DEMO-03 已逾期，请核对生产进度");
      await notify(ctx, staff.supervisor, "工单 GD-DEMO-03 有报工等待审批");
    }
    return { seeded: true };
  },
});
