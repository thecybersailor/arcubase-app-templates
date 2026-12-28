import { defineSchema, defineTable } from "arcubase/server";
import { v } from "arcubase/values";

const qty = v.string();
const itemKind = v.union(
  v.literal("finished"),
  v.literal("semi"),
  v.literal("raw"),
  v.literal("auxiliary"),
);
const supplyType = v.union(
  v.literal("make"),
  v.literal("buy"),
  v.literal("outsource"),
);

const capture = {
  fields: v.optional(
    v.array(
      v.object({
        name: v.string(),
        kind: v.union(
          v.literal("text"),
          v.literal("number"),
          v.literal("choice"),
          v.literal("time"),
        ),
        required: v.boolean(),
        options: v.array(v.string()),
      }),
    ),
  ),
  defectReasonIds: v.optional(v.array(v.id("defectReasons"))),
  sopText: v.optional(v.string()),
};
export default defineSchema({
  rates: defineTable({
    itemId: v.id("items"),
    processId: v.id("processes"),
    wageMode: v.union(v.literal("piece"), v.literal("time")),
    pieceRate: qty,
    hourRate: qty,
  }).index("by_item_process", ["itemId", "processId"]),
  settings: defineTable({
    key: v.literal("default"),
    factoryName: v.string(),
    allowOverReport: v.boolean(),
    overReportRatio: qty,
    requireReportApproval: v.boolean(),
    allowLateReport: v.boolean(),
    backflushOnReport: v.boolean(),
    finishedGoodsWarehouseId: v.optional(v.id("warehouses")),
    version: v.float64(),
  }).index("by_key", ["key"]),

  partners: defineTable({
    name: v.string(),
    kind: v.union(
      v.literal("customer"),
      v.literal("supplier"),
      v.literal("outsourcer"),
    ),
    contact: v.optional(v.string()),
  }).index("by_kind_name", ["kind", "name"]),

  warehouses: defineTable({
    code: v.string(),
    name: v.string(),
    kind: v.union(
      v.literal("raw"),
      v.literal("semi"),
      v.literal("finished"),
      v.literal("line"),
      v.literal("outsource"),
    ),
  }).index("by_code", ["code"]),

  items: defineTable({
    code: v.string(),
    name: v.string(),
    spec: v.string(),
    unit: v.string(),
    kind: itemKind,
    supplyType,
    defaultRoutingId: v.optional(v.id("routings")),
    safetyStock: qty,
    defaultWarehouseId: v.optional(v.id("warehouses")),
    active: v.boolean(),
  })
    .index("by_code", ["code"])
    .index("by_kind_name", ["kind", "name"])
    .index("by_name", ["name"]),

  boms: defineTable({
    itemId: v.id("items"),
    version: v.string(),
    baseQty: qty,
    active: v.boolean(),
  }).index("by_item_active", ["itemId", "active"]),
  bomLines: defineTable({
    bomId: v.id("boms"),
    position: v.float64(),
    componentItemId: v.id("items"),
    qtyPer: qty,
    scrapRate: qty,
    issueMethod: v.union(v.literal("pick"), v.literal("backflush")),
    operationSeq: v.optional(v.float64()),
  })
    .index("by_bom_pos", ["bomId", "position"])
    .index("by_component", ["componentItemId"]),

  processes: defineTable({
    code: v.string(),
    name: v.string(),
    wageMode: v.union(v.literal("piece"), v.literal("time")),
    pieceRate: qty,
    hourRate: qty,
    reportRatio: qty,
    ...capture,
    reporterIds: v.optional(v.array(v.string())),
    isOutsource: v.boolean(),
    needInspection: v.boolean(),
  }).index("by_code", ["code"]),

  routings: defineTable({ code: v.string(), name: v.string() }).index(
    "by_code",
    ["code"],
  ),
  routingSteps: defineTable({
    subRoutingId: v.optional(v.id("routings")),
    routingId: v.id("routings"),
    seq: v.float64(),
    processId: v.id("processes"),
    reportRatio: qty,
    stdMinutesPerUnit: qty,
    defaultLineId: v.optional(v.id("lines")),
  }).index("by_routing_seq", ["routingId", "seq"]),

  workshops: defineTable({ name: v.string() }),
  lines: defineTable({
    workshopId: v.optional(v.id("workshops")),
    name: v.string(),
    kind: v.union(v.literal("line"), v.literal("machine")),
  }).index("by_workshop", ["workshopId"]),

  defectReasons: defineTable({
    code: v.string(),
    name: v.string(),
    active: v.boolean(),
  }).index("by_code", ["code"]),

  salesOrders: defineTable({
    no: v.string(),
    customerId: v.id("partners"),
    orderDate: v.float64(),
    dueDate: v.optional(v.float64()),
    priority: v.float64(),
    status: v.union(
      v.literal("draft"),
      v.literal("confirmed"),
      v.literal("inProduction"),
      v.literal("done"),
      v.literal("cancelled"),
    ),
    remark: v.optional(v.string()),
    createdBy: v.string(),
    version: v.float64(),
  })
    .index("by_no", ["no"])
    .index("by_status_due", ["status", "dueDate"]),
  salesOrderLines: defineTable({
    salesOrderId: v.id("salesOrders"),
    position: v.float64(),
    itemId: v.id("items"),
    qty,
    dueDate: v.optional(v.float64()),
    deliveredQty: qty,
  })
    .index("by_order_pos", ["salesOrderId", "position"])
    .index("by_item", ["itemId"]),

  mrpRuns: defineTable({
    no: v.string(),
    salesOrderLineIds: v.array(v.id("salesOrderLines")),
    ruleSnapshot: v.string(),
    status: v.union(v.literal("calculated"), v.literal("released")),
    createdBy: v.string(),
    createdAt: v.float64(),
  })
    .index("by_no", ["no"])
    .index("by_time", ["createdAt"]),
  mrpLines: defineTable({
    runId: v.id("mrpRuns"),
    position: v.float64(),
    level: v.float64(),
    levelCode: v.string(),
    itemId: v.id("items"),
    sourceLineId: v.optional(v.id("salesOrderLines")),
    parentLineId: v.optional(v.id("mrpLines")),
    grossQty: qty,
    allocatedAvailable: qty,
    shortageQty: qty,
    projectedAvailable: qty,
    onHand: qty,
    safetyStock: qty,
    plannedAdd: qty,
  })
    .index("by_run_pos", ["runId", "position"])
    .index("by_item", ["itemId"]),
  planOrders: defineTable({
    runId: v.optional(v.id("mrpRuns")),
    mrpLineId: v.optional(v.id("mrpLines")),
    kind: v.union(
      v.literal("production"),
      v.literal("purchase"),
      v.literal("outsource"),
    ),
    itemId: v.id("items"),
    qty,
    needDate: v.optional(v.float64()),
    status: v.union(
      v.literal("pending"),
      v.literal("approving"),
      v.literal("approved"),
      v.literal("released"),
      v.literal("cancelled"),
    ),
    releasedDocId: v.optional(v.string()),
  })
    .index("by_kind_status", ["kind", "status"])
    .index("by_run", ["runId"]),

  workOrders: defineTable({
    no: v.string(),
    itemId: v.id("items"),
    planQty: qty,
    goodQty: qty,
    defectQty: qty,
    finishedQty: qty,
    salesOrderLineId: v.optional(v.id("salesOrderLines")),
    planOrderId: v.optional(v.id("planOrders")),
    parentWorkOrderId: v.optional(v.id("workOrders")),
    customerId: v.optional(v.id("partners")),
    routingId: v.optional(v.id("routings")),
    bomSnapshot: v.optional(v.string()),
    status: v.union(
      v.literal("notStarted"),
      v.literal("running"),
      v.literal("finished"),
      v.literal("cancelled"),
    ),
    urgent: v.boolean(),
    priority: v.float64(),
    planStart: v.optional(v.float64()),
    planEnd: v.optional(v.float64()),
    actualStart: v.optional(v.float64()),
    actualEnd: v.optional(v.float64()),
    remark: v.optional(v.string()),
    createdBy: v.string(),
    version: v.float64(),
    createdAt: v.float64(),
  })
    .index("by_no", ["no"])
    .index("by_status_time", ["status", "createdAt"])
    .index("by_urgent_time", ["urgent", "createdAt"])
    .index("by_sales_line", ["salesOrderLineId"])
    .index("by_item", ["itemId"])
    .index("by_plan_end", ["planEnd"]),

  workOrderOperations: defineTable({
    workOrderId: v.id("workOrders"),
    seq: v.float64(),
    processId: v.id("processes"),
    processName: v.string(),
    ...capture,
    planQty: qty,
    reportRatio: qty,
    goodQty: qty,
    defectQty: qty,
    status: v.union(
      v.literal("locked"),
      v.literal("ready"),
      v.literal("running"),
      v.literal("paused"),
      v.literal("done"),
    ),
    prevOperationId: v.optional(v.id("workOrderOperations")),
    lineId: v.optional(v.id("lines")),
    assigneeMemberIds: v.array(v.string()),
    teamId: v.optional(v.string()),
    claimable: v.boolean(),
    planStart: v.optional(v.float64()),
    planEnd: v.optional(v.float64()),
    wageMode: v.union(v.literal("piece"), v.literal("time")),
    pieceRate: qty,
    hourRate: qty,
    isOutsource: v.boolean(),
    qrCode: v.string(),
    version: v.float64(),
  })
    .index("by_workorder_seq", ["workOrderId", "seq"])
    .index("by_qr", ["qrCode"])
    .index("by_line_plan", ["lineId", "planStart"])
    .index("by_status", ["status"]),

  operationAssignments: defineTable({
    operationId: v.id("workOrderOperations"),
    memberId: v.string(),
    assignedBy: v.string(),
    assignedAt: v.float64(),
    claimed: v.boolean(),
  })
    .index("by_operation", ["operationId"])
    .index("by_member", ["memberId"]),

  workSessions: defineTable({
    operationId: v.id("workOrderOperations"),
    memberId: v.string(),
    lineId: v.optional(v.id("lines")),
    startedAt: v.float64(),
    endedAt: v.optional(v.float64()),
    pauseReason: v.optional(v.string()),
  })
    .index("by_operation", ["operationId"])
    .index("by_member_open", ["memberId", "endedAt"]),

  reportLogs: defineTable({
    no: v.string(),
    workOrderId: v.id("workOrders"),
    operationId: v.id("workOrderOperations"),
    memberId: v.string(),
    lineId: v.optional(v.id("lines")),
    goodQty: qty,
    defectQty: qty,
    defects: v.array(
      v.object({
        reasonId: v.id("defectReasons"),
        qty,
        photoStorageId: v.optional(v.string()),
      }),
    ),
    startedAt: v.optional(v.float64()),
    endedAt: v.float64(),
    durationMinutes: qty,
    wageMode: v.union(v.literal("piece"), v.literal("time")),
    unitRate: qty,
    wageAmount: qty,
    approval: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
    ),
    approvedBy: v.optional(v.string()),
    approvedAt: v.optional(v.float64()),
    late: v.boolean(),
    reversed: v.boolean(),
    reversalOf: v.optional(v.id("reportLogs")),
    requestId: v.string(),
    values: v.optional(
      v.array(v.object({ name: v.string(), value: v.string() })),
    ),
    createdAt: v.float64(),
  })
    .index("by_operation", ["operationId"])
    .index("by_workorder", ["workOrderId"])
    .index("by_member_time", ["memberId", "createdAt"])
    .index("by_approval_time", ["approval", "createdAt"])
    .index("by_line_end", ["lineId", "endedAt"])
    .index("by_request", ["requestId"]),

  stockDocs: defineTable({
    no: v.string(),
    kind: v.union(v.literal("in"), v.literal("out")),
    bizType: v.union(
      v.literal("purchaseIn"),
      v.literal("finishedIn"),
      v.literal("returnIn"),
      v.literal("otherIn"),
      v.literal("pickOut"),
      v.literal("backflushOut"),
      v.literal("salesOut"),
      v.literal("supplementOut"),
      v.literal("otherOut"),
      v.literal("outsourceSend"),
      v.literal("outsourceReceive"),
    ),
    warehouseId: v.id("warehouses"),
    workOrderId: v.optional(v.id("workOrders")),
    reportLogId: v.optional(v.id("reportLogs")),
    partnerId: v.optional(v.id("partners")),
    status: v.union(
      v.literal("draft"),
      v.literal("posted"),
      v.literal("reversed"),
    ),
    postedAt: v.optional(v.float64()),
    createdBy: v.string(),
    createdAt: v.float64(),
  })
    .index("by_no", ["no"])
    .index("by_kind_time", ["kind", "createdAt"])
    .index("by_workorder", ["workOrderId"])
    .index("by_report", ["reportLogId"]),
  stockDocLines: defineTable({
    docId: v.id("stockDocs"),
    salesOrderLineId: v.optional(v.id("salesOrderLines")),
    position: v.float64(),
    itemId: v.id("items"),
    qty,
    lotNo: v.optional(v.string()),
  }).index("by_doc_pos", ["docId", "position"]),
  stockLedger: defineTable({
    itemId: v.id("items"),
    warehouseId: v.id("warehouses"),
    docId: v.id("stockDocs"),
    docLineId: v.id("stockDocLines"),
    direction: v.union(v.literal("in"), v.literal("out")),
    qty,
    balanceAfter: qty,
    occurredAt: v.float64(),
  })
    .index("by_item_time", ["itemId", "occurredAt"])
    .index("by_wh_item_time", ["warehouseId", "itemId", "occurredAt"])
    .index("by_time", ["occurredAt"]),
  stockBalances: defineTable({
    itemId: v.id("items"),
    warehouseId: v.id("warehouses"),
    onHand: qty,
    reserved: qty,
    version: v.float64(),
  })
    .index("by_item_wh", ["itemId", "warehouseId"])
    .index("by_wh", ["warehouseId"]),

  purchaseOrders: defineTable({
    no: v.string(),
    supplierId: v.id("partners"),
    planOrderId: v.optional(v.id("planOrders")),
    status: v.union(
      v.literal("open"),
      v.literal("partial"),
      v.literal("received"),
      v.literal("cancelled"),
    ),
    expectedDate: v.optional(v.float64()),
  })
    .index("by_no", ["no"])
    .index("by_status", ["status"]),
  purchaseOrderLines: defineTable({
    purchaseOrderId: v.id("purchaseOrders"),
    itemId: v.id("items"),
    qty,
    receivedQty: qty,
  })
    .index("by_order", ["purchaseOrderId"])
    .index("by_item", ["itemId"]),

  inspections: defineTable({
    workOrderId: v.id("workOrders"),
    operationId: v.optional(v.id("workOrderOperations")),
    kind: v.union(v.literal("first"), v.literal("patrol"), v.literal("final")),
    inspectedQty: qty,
    goodQty: qty,
    defectQty: qty,
    result: v.union(v.literal("pass"), v.literal("fail")),
    disposition: v.optional(
      v.union(v.literal("rework"), v.literal("scrap"), v.literal("concession")),
    ),
    inspectorMemberId: v.string(),
    inspectedAt: v.float64(),
    remark: v.optional(v.string()),
  })
    .index("by_workorder", ["workOrderId"])
    .index("by_time", ["inspectedAt"]),

  outsourceOrders: defineTable({
    no: v.string(),
    workOrderId: v.id("workOrders"),
    operationId: v.id("workOrderOperations"),
    outsourcerId: v.id("partners"),
    planQty: qty,
    sentQty: qty,
    receivedQty: qty,
    lossQty: qty,
    status: v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("partial"),
      v.literal("done"),
      v.literal("cancelled"),
    ),
    planReturnDate: v.optional(v.float64()),
  })
    .index("by_no", ["no"])
    .index("by_operation", ["operationId"])
    .index("by_status", ["status"]),

  wageAdjustments: defineTable({
    memberId: v.string(),
    reportLogId: v.optional(v.id("reportLogs")),
    amount: qty,
    reason: v.string(),
    createdBy: v.string(),
    createdAt: v.float64(),
  }).index("by_member", ["memberId"]),

  printTemplates: defineTable({
    code: v.string(),
    name: v.string(),
    kind: v.union(
      v.literal("travelerA4"),
      v.literal("travelerA5"),
      v.literal("label30x40"),
      v.literal("label80x60"),
      v.literal("materialList"),
    ),
    line1Field: v.optional(v.string()),
    line2Field: v.optional(v.string()),
    isDefault: v.boolean(),
  }).index("by_code", ["code"]),

  savedFilters: defineTable({
    page: v.string(),
    name: v.string(),
    scope: v.union(v.literal("all"), v.literal("operators")),
    conditions: v.string(),
    ownerMemberId: v.string(),
  }).index("by_page", ["page"]),

  sequences: defineTable({ series: v.string(), last: v.float64() }).index(
    "by_series",
    ["series"],
  ),
});
