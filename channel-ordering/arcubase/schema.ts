import { defineSchema, defineTable } from "arcubase/server";
import { v } from "arcubase/values";

export default defineSchema({
  companySettings: defineTable({
    key: v.literal("default"),
    name: v.string(),
    version: v.float64(),
    updatedAt: v.float64(),
  }).index("by_key", ["key"]),

  // Business parties: supplier, distributor, store
  parties: defineTable({
    code: v.string(),
    name: v.string(),
    kind: v.union(
      v.literal("supplier"),
      v.literal("distributor"),
      v.literal("store"),
    ),
    parentId: v.optional(v.id("parties")),
    region: v.string(),
    contact: v.string(),
    active: v.boolean(),
    createdAt: v.float64(),
  })
    .index("by_code", ["code"])
    .index("by_kind", ["kind"])
    .index("by_parent", ["parentId"]),

  // Member-to-party binding (stores bind to their store party; distributor staff bind to distributor party)
  memberParties: defineTable({
    memberId: v.string(),
    partyId: v.id("parties"),
  })
    .index("by_member", ["memberId"])
    .index("by_party", ["partyId"]),

  warehouses: defineTable({
    partyId: v.id("parties"),
    code: v.string(),
    name: v.string(),
  })
    .index("by_code", ["code"])
    .index("by_party", ["partyId"]),

  locations: defineTable({
    partyId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    code: v.string(),
    name: v.string(),
    zone: v.union(
      v.literal("storage"),
      v.literal("picking"),
      v.literal("display"),
    ),
  })
    .index("by_warehouse", ["warehouseId"])
    .index("by_party", ["partyId"])
    .index("by_warehouse_code", ["warehouseId", "code"]),

  products: defineTable({
    name: v.string(),
    category: v.string(),
    unit: v.string(),
    active: v.boolean(),
    createdBy: v.string(),
    createdAt: v.float64(),
  })
    .index("by_name", ["name"])
    .index("by_category", ["category"]),

  skus: defineTable({
    productId: v.id("products"),
    code: v.string(),
    spec: v.string(),
    wholesalePrice: v.string(),
    retailPrice: v.string(),
    minOrderQty: v.string(),
    active: v.boolean(),
  })
    .index("by_code", ["code"])
    .index("by_product", ["productId"]),

  // Inventory balances by party + warehouse + location + sku
  balances: defineTable({
    partyId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    skuId: v.id("skus"),
    onHand: v.string(),
    reserved: v.string(),
    updatedAt: v.float64(),
  })
    .index("by_loc_sku", ["locationId", "skuId"])
    .index("by_party_sku", ["partyId", "skuId"])
    .index("by_party", ["partyId"])
    .index("by_sku", ["skuId"]),

  // Immutable inventory ledger written in the same transaction as balance changes
  ledgerEntries: defineTable({
    entryNo: v.string(),
    partyId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    skuId: v.id("skus"),
    changeType: v.union(
      v.literal("supplier_in"),
      v.literal("channel_ship"),
      v.literal("channel_receive"),
      v.literal("retail_sale"),
      v.literal("count_adjust"),
    ),
    qtyDelta: v.string(),
    balanceAfter: v.string(),
    refType: v.union(
      v.literal("supplier_purchase"),
      v.literal("channel_order"),
      v.literal("retail_sale"),
      v.literal("stock_count"),
    ),
    refNo: v.string(),
    note: v.string(),
    createdBy: v.string(),
    createdAt: v.float64(),
  })
    .index("by_time", ["createdAt"])
    .index("by_party_time", ["partyId", "createdAt"])
    .index("by_sku_time", ["skuId", "createdAt"])
    .index("by_ref", ["refType", "refNo"]),

  // Upstream purchases: distributor buys from supplier
  supplierPurchases: defineTable({
    no: v.string(),
    supplierId: v.id("parties"),
    buyerPartyId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    status: v.union(v.literal("draft"), v.literal("received")),
    totalAmount: v.string(),
    note: v.string(),
    version: v.float64(),
    createdBy: v.string(),
    createdAt: v.float64(),
    receivedAt: v.optional(v.float64()),
  })
    .index("by_no", ["no"])
    .index("by_time", ["createdAt"])
    .index("by_status_time", ["status", "createdAt"]),

  supplierPurchaseLines: defineTable({
    purchaseId: v.id("supplierPurchases"),
    position: v.float64(),
    skuId: v.id("skus"),
    qty: v.string(),
    unitCost: v.string(),
    lineTotal: v.string(),
  }).index("by_purchase_pos", ["purchaseId", "position"]),

  // Ordering events (time window, event products, optional limited quantity / reservation)
  orderingEvents: defineTable({
    code: v.string(),
    title: v.string(),
    description: v.string(),
    distributorId: v.id("parties"),
    startsAt: v.float64(),
    endsAt: v.float64(),
    status: v.union(
      v.literal("draft"),
      v.literal("active"),
      v.literal("ended"),
    ),
    version: v.float64(),
    createdBy: v.string(),
    createdAt: v.float64(),
  })
    .index("by_code", ["code"])
    .index("by_time", ["startsAt"])
    .index("by_status", ["status"]),

  orderingEventItems: defineTable({
    eventId: v.id("orderingEvents"),
    skuId: v.id("skus"),
    eventPrice: v.string(),
    limitQty: v.union(v.string(), v.null()),
    reservedQty: v.string(),
  })
    .index("by_event", ["eventId"])
    .index("by_event_sku", ["eventId", "skuId"]),

  // Channel orders: store orders from distributor
  channelOrders: defineTable({
    no: v.string(),
    storeId: v.id("parties"),
    distributorId: v.id("parties"),
    eventId: v.optional(v.id("orderingEvents")),
    shipWarehouseId: v.optional(v.id("warehouses")),
    shipLocationId: v.optional(v.id("locations")),
    receiveWarehouseId: v.optional(v.id("warehouses")),
    receiveLocationId: v.optional(v.id("locations")),
    status: v.union(
      v.literal("submitted"),
      v.literal("confirmed"),
      v.literal("shipped"),
      v.literal("received"),
      v.literal("cancelled"),
    ),
    totalAmount: v.string(),
    note: v.string(),
    version: v.float64(),
    createdBy: v.string(),
    createdAt: v.float64(),
    confirmedAt: v.optional(v.float64()),
    shippedAt: v.optional(v.float64()),
    receivedAt: v.optional(v.float64()),
  })
    .index("by_no", ["no"])
    .index("by_time", ["createdAt"])
    .index("by_store_time", ["storeId", "createdAt"])
    .index("by_status_time", ["status", "createdAt"])
    .index("by_event", ["eventId"]),

  channelOrderLines: defineTable({
    orderId: v.id("channelOrders"),
    position: v.float64(),
    skuId: v.id("skus"),
    qty: v.string(),
    unitPrice: v.string(),
    lineTotal: v.string(),
  }).index("by_order_pos", ["orderId", "position"]),

  // Store retail sales to consumers (staff-confirmed external payment)
  retailSales: defineTable({
    no: v.string(),
    storeId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    customerName: v.string(),
    paymentMethod: v.union(
      v.literal("cash"),
      v.literal("external_qr"),
      v.literal("card"),
      v.literal("transfer"),
    ),
    paymentStatus: v.literal("staff_confirmed"),
    paymentRef: v.string(),
    totalAmount: v.string(),
    note: v.string(),
    createdBy: v.string(),
    createdAt: v.float64(),
  })
    .index("by_no", ["no"])
    .index("by_time", ["createdAt"])
    .index("by_store_time", ["storeId", "createdAt"]),

  retailSaleLines: defineTable({
    saleId: v.id("retailSales"),
    position: v.float64(),
    skuId: v.id("skus"),
    qty: v.string(),
    unitPrice: v.string(),
    lineTotal: v.string(),
  }).index("by_sale_pos", ["saleId", "position"]),

  // Stock counts and discrepancies
  stockCounts: defineTable({
    no: v.string(),
    partyId: v.id("parties"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    status: v.union(v.literal("draft"), v.literal("posted")),
    note: v.string(),
    version: v.float64(),
    createdBy: v.string(),
    createdAt: v.float64(),
    postedAt: v.optional(v.float64()),
  })
    .index("by_no", ["no"])
    .index("by_time", ["createdAt"])
    .index("by_party_time", ["partyId", "createdAt"]),

  stockCountLines: defineTable({
    countId: v.id("stockCounts"),
    position: v.float64(),
    skuId: v.id("skus"),
    bookQty: v.string(),
    countedQty: v.string(),
    diffQty: v.string(),
  }).index("by_count_pos", ["countId", "position"]),

  sequences: defineTable({
    prefix: v.string(),
    next: v.float64(),
  }).index("by_prefix", ["prefix"]),
});
