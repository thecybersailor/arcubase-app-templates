import { defineTable } from "arcubase/server"
import { v } from "arcubase/values"
export const fulfillmentTables = {
  locations: defineTable({
    code: v.string(),
    name: v.string(),
    priority: v.int64(),
    active: v.boolean(),
  })
    .index("by_code", ["code"])
    .index("by_active_priority_code", ["active", "priority", "code"]),

  inventoryLevels: defineTable({
    variantId: v.id("productVariants"),
    locationId: v.id("locations"),
    onHand: v.int64(),
    committed: v.int64(),
    backordered: v.optional(v.int64()),
  })
    .index("by_variantId_locationId", ["variantId", "locationId"])
    .index("by_locationId_variantId", ["locationId", "variantId"]),

  fulfillmentOrders: defineTable({
    orderId: v.id("orders"),
    locationId: v.id("locations"),
    mode: v.optional(v.union(v.literal("pickup"), v.literal("shipping"), v.literal("none"))),
    service: v.optional(v.string()),
    status: v.union(
      v.literal("held"),
      v.literal("open"),
      v.literal("closed"),
      v.literal("cancelled"),
    ),
  })
    .index("by_orderId_locationId", ["orderId", "locationId"])
    .index("by_locationId_status", ["locationId", "status"]),

  fulfillmentOrderLines: defineTable({
    fulfillmentOrderId: v.id("fulfillmentOrders"),
    orderLineId: v.id("orderLines"),
    inventoryLevelId: v.id("inventoryLevels"),
    untracked: v.optional(v.boolean()),
    backordered: v.optional(v.int64()),
    parts: v.optional(
      v.array(v.object({ inventoryLevelId: v.id("inventoryLevels"), quantity: v.int64() })),
    ),
    quantity: v.int64(),
    fulfilledQuantity: v.int64(),
  })
    .index("by_fulfillmentOrderId_orderLineId", ["fulfillmentOrderId", "orderLineId"])
    .index("by_orderLineId", ["orderLineId"])
    .index("by_inventoryLevelId", ["inventoryLevelId"]),

  fulfillments: defineTable({
    fulfillmentOrderId: v.id("fulfillmentOrders"),
    requestKey: v.string(),
    carrier: v.string(),
    trackingNumber: v.string(),
    trackingProvider: v.string(),
    trackingState: v.union(
      v.literal("pending"),
      v.literal("active"),
      v.literal("stopped"),
      v.literal("error"),
    ),
    nextCheckAt: v.optional(v.float64()),
    latestEventAt: v.optional(v.float64()),
    shippedAt: v.float64(),
    deliveredAt: v.optional(v.float64()),
  })
    .index("by_fulfillmentOrderId_requestKey", ["fulfillmentOrderId", "requestKey"])
    .index("by_trackingProvider_carrier_trackingNumber", [
      "trackingProvider",
      "carrier",
      "trackingNumber",
    ])
    .index("by_trackingState_nextCheckAt", ["trackingState", "nextCheckAt"]),

  fulfillmentLines: defineTable({
    fulfillmentId: v.id("fulfillments"),
    fulfillmentOrderLineId: v.id("fulfillmentOrderLines"),
    quantity: v.int64(),
  })
    .index("by_fulfillmentId_fulfillmentOrderLineId", ["fulfillmentId", "fulfillmentOrderLineId"])
    .index("by_fulfillmentOrderLineId", ["fulfillmentOrderLineId"]),

  trackingEvents: defineTable({
    fulfillmentId: v.id("fulfillments"),
    eventKey: v.string(),
    status: v.union(
      v.literal("inTransit"),
      v.literal("outForDelivery"),
      v.literal("delivered"),
      v.literal("exception"),
      v.literal("returned"),
    ),
    occurredAt: v.float64(),
    description: v.string(),
    place: v.optional(v.string()),
  })
    .index("by_fulfillmentId_eventKey", ["fulfillmentId", "eventKey"])
    .index("by_fulfillmentId_occurredAt", ["fulfillmentId", "occurredAt"]),
}
