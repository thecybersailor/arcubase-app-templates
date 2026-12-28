import { defineSchema, defineTable } from "arcubase/server";
import { v } from "arcubase/values";

export default defineSchema({
  companySettings: defineTable({
    key: v.literal("default"),
    name: v.string(),
    purchaseThreshold: v.string(),
    version: v.float64(),
    updatedAt: v.float64(),
  }).index("by_key", ["key"]),
  partners: defineTable({
    name: v.string(),
  }).index("by_name", ["name"]),
  warehouses: defineTable({
    name: v.string(),
    code: v.string(),
  }).index("by_code", ["code"]),
  locations: defineTable({
    kind: v.union(
      v.literal("internal"),
      v.literal("supplier"),
      v.literal("customer"),
      v.literal("adjustment"),
    ),
    warehouseId: v.optional(v.id("warehouses")),
    name: v.string(),
  }).index("by_kind_warehouse", ["kind", "warehouseId"]),
  productTemplates: defineTable({
    name: v.string(),
    kind: v.union(
      v.literal("service"),
      v.literal("physical"),
      v.literal("stock"),
    ),
    unit: v.string(),
    tracking: v.union(v.literal("none"), v.literal("lot"), v.literal("serial")),
    createdBy: v.string(),
  })
    .index("by_name", ["name"])
    .index("by_kind_name", ["kind", "name"]),
  skus: defineTable({
    templateId: v.id("productTemplates"),
    spec: v.string(),
    code: v.string(),
  })
    .index("by_template_spec", ["templateId", "spec"])
    .index("by_code", ["code"]),
  trackingNumbers: defineTable({
    skuId: v.id("skus"),
    code: v.string(),
  }).index("by_sku_code", ["skuId", "code"]),
  orders: defineTable({
    no: v.string(),
    kind: v.union(v.literal("purchase"), v.literal("sales")),
    partnerId: v.id("partners"),
    warehouseId: v.id("warehouses"),
    owner: v.union(v.string(), v.null()),
    createdBy: v.string(),
    status: v.union(
      v.literal("询价"),
      v.literal("报价"),
      v.literal("待审批"),
      v.literal("已确认"),
    ),
    version: v.float64(),
    createdAt: v.float64(),
    threshold: v.optional(v.string()),
    processId: v.optional(v.string()),
    approvedBy: v.optional(v.string()),
    approvedAt: v.optional(v.float64()),
  })
    .index("by_no", ["no"])
    .index("by_kind_time", ["kind", "createdAt"])
    .index("by_kind_status_time", ["kind", "status", "createdAt"])
    .index("by_owner_time", ["kind", "owner", "createdAt"])
    .index("by_owner_status_time", ["kind", "owner", "status", "createdAt"])
    .index("by_process", ["processId"]),
  orderLines: defineTable({
    orderId: v.id("orders"),
    position: v.float64(),
    skuId: v.id("skus"),
    qty: v.string(),
    unitPrice: v.string(),
    net: v.string(),
  }).index("by_order_pos", ["orderId", "position"]),
  pickings: defineTable({
    no: v.string(),
    kind: v.union(
      v.literal("收货"),
      v.literal("发货"),
      v.literal("内部调拨"),
      v.literal("采购退货"),
      v.literal("客户退货"),
    ),
    fromId: v.id("locations"),
    toId: v.id("locations"),
    orderId: v.optional(v.id("orders")),
    parentId: v.optional(v.id("pickings")),
    relation: v.union(v.literal("首次"), v.literal("欠单"), v.literal("退货")),
    offset: v.optional(v.boolean()),
    status: v.union(v.literal("等待"), v.literal("就绪"), v.literal("已完成")),
    version: v.float64(),
    createdAt: v.float64(),
    doneAt: v.optional(v.float64()),
  })
    .index("by_no", ["no"])
    .index("by_time", ["createdAt"])
    .index("by_status_time", ["status", "createdAt"])
    .index("by_kind_time", ["kind", "createdAt"])
    .index("by_parent", ["parentId", "relation"])
    .index("by_order", ["orderId", "relation"]),
  moves: defineTable({
    pickingId: v.optional(v.id("pickings")),
    adjustmentId: v.optional(v.id("adjustments")),
    position: v.float64(),
    orderLineId: v.optional(v.id("orderLines")),
    skuId: v.id("skus"),
    fromId: v.id("locations"),
    toId: v.id("locations"),
    demand: v.string(),
    state: v.union(
      v.literal("等待"),
      v.literal("部分预占"),
      v.literal("全部预占"),
      v.literal("无需预占"),
      v.literal("完成"),
      v.literal("取消"),
    ),
    originMoveId: v.optional(v.id("moves")),
    originDetailId: v.optional(v.id("moveDetails")),
    splitFromId: v.optional(v.id("moves")),
  })
    .index("by_picking_pos", ["pickingId", "position"])
    .index("by_adjustment", ["adjustmentId"])
    .index("by_line", ["orderLineId"])
    .index("by_origin", ["originDetailId"])
    .index("by_from", ["skuId", "fromId", "state"])
    .index("by_to", ["skuId", "toId", "state"]),
  moveDetails: defineTable({
    moveId: v.id("moves"),
    skuId: v.id("skus"),
    fromId: v.id("locations"),
    toId: v.id("locations"),
    trackingId: v.optional(v.id("trackingNumbers")),
    qty: v.string(),
    phase: v.union(v.literal("预占"), v.literal("完成")),
    doneAt: v.optional(v.float64()),
  })
    .index("by_move", ["moveId", "phase"])
    .index("by_allocation", ["skuId", "fromId", "trackingId", "phase"])
    .index("by_done", ["phase", "doneAt"])
    .index("by_trace", ["phase", "skuId", "trackingId", "doneAt"])
    .index("by_source", ["phase", "fromId", "doneAt"])
    .index("by_dest", ["phase", "toId", "doneAt"]),
  quants: defineTable({
    skuId: v.id("skus"),
    locationId: v.id("locations"),
    trackingId: v.optional(v.id("trackingNumbers")),
    onHand: v.string(),
    reserved: v.string(),
    balanceVersion: v.float64(),
  })
    .index("by_key", ["skuId", "locationId", "trackingId"])
    .index("by_location", ["locationId", "skuId", "trackingId"])
    .index("by_serial", ["skuId", "trackingId", "locationId"]),
  adjustments: defineTable({
    no: v.string(),
    skuId: v.id("skus"),
    locationId: v.id("locations"),
    trackingId: v.optional(v.id("trackingNumbers")),
    base: v.string(),
    actual: v.string(),
    appliedBy: v.string(),
    appliedAt: v.float64(),
  }).index("by_no", ["no"]),
  sequences: defineTable({
    series: v.string(),
    last: v.float64(),
  }).index("by_series", ["series"]),
});
