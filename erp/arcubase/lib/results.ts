import { v, type PropertyValidators } from "arcubase/values";
import { productKind, trackingMode } from "./products.js";

const text = v.string(),
  number = v.float64(),
  flag = v.boolean();
const templateId = v.id("productTemplates"),
  skuId = v.id("skus"),
  warehouseId = v.id("warehouses"),
  partnerId = v.id("partners");
const orderId = v.id("orders"),
  orderLineId = v.id("orderLines"),
  pickingId = v.id("pickings"),
  moveId = v.id("moves"),
  detailId = v.id("moveDetails");
const variant = { spec: text, code: text };
const template = {
  templateId,
  name: text,
  kind: productKind,
  unit: text,
  tracking: trackingMode,
};
const sku = { ...template, ...variant, skuId };
const warehouses = v.array(v.object({ warehouseId, name: text, code: text }));
const trace = {
  trackingId: v.optional(v.id("trackingNumbers")),
  trackingCode: v.optional(text),
};
const balance = {
  ...sku,
  ...trace,
  warehouseId,
  warehouse: text,
  locationId: v.id("locations"),
};
const movementProduct = {
  ...variant,
  skuId,
  templateId,
  name: text,
  unit: text,
  tracking: trackingMode,
  productKind,
};
const direction = {
  fromId: v.id("locations"),
  toId: v.id("locations"),
  from: text,
  to: text,
};
const kind = v.union(
  v.literal("收货"),
  v.literal("发货"),
  v.literal("内部调拨"),
  v.literal("采购退货"),
  v.literal("客户退货"),
);
const status = v.union(
  v.literal("等待"),
  v.literal("就绪"),
  v.literal("已完成"),
);
const state = v.union(
  v.literal("等待"),
  v.literal("部分预占"),
  v.literal("全部预占"),
  v.literal("无需预占"),
  v.literal("完成"),
  v.literal("取消"),
);
const relation = v.union(
  v.literal("首次"),
  v.literal("欠单"),
  v.literal("退货"),
);
const reference = { pickingId, no: text, kind, relation, status };
const picking = v.object({ ...reference, version: number });
const header = {
  ...reference,
  version: number,
  ...direction,
  sourceNo: text,
  lineCount: number,
  createdAt: number,
};
const progress = { state, demand: text, reserved: text, actual: text };
const move = { ...movementProduct, moveId, position: number, ...progress };
const detail = v.object({
  ...trace,
  detailId: v.optional(detailId),
  qty: text,
  returnable: text,
});
const order = {
  orderId,
  no: text,
  kind: v.union(v.literal("purchase"), v.literal("sales")),
  status: v.union(
    v.literal("询价"),
    v.literal("报价"),
    v.literal("待审批"),
    v.literal("已确认"),
  ),
  partnerId,
  partner: text,
  warehouseId,
  warehouse: text,
  createdAt: number,
  total: text,
};
const orderLine = { orderLineId, position: number, qty: text, net: text };
function list(fields: PropertyValidators, extra: PropertyValidators = {}) {
  return v.object({ rows: v.array(v.object(fields)), total: number, ...extra });
}
const orders = list({
  ...order,
  lines: v.array(
    v.object({
      ...orderLine,
      name: text,
      kind: productKind,
      unit: text,
      ...variant,
      tracking: trackingMode,
    }),
  ),
});
const orderDetail = {
  ...order,
  version: number,
  lines: v.array(
    v.object({ ...orderLine, ...sku, unitPrice: text, amount: text }),
  ),
  pickings: v.array(
    v.object({
      ...reference,
      from: text,
      to: text,
      lines: v.array(
        v.object({
          pickingId,
          orderLineId,
          skuId,
          name: text,
          ...variant,
          unit: text,
          ...progress,
        }),
      ),
    }),
  ),
};
const saved = v.object({
  orderId,
  no: text,
  status: v.union(v.literal("询价"), v.literal("报价")),
  version: number,
  total: text,
});
const confirmed = v.object({
  orderId,
  no: text,
  status: v.literal("已确认"),
  version: number,
  pickingId: v.optional(pickingId),
  pickingNo: v.optional(text),
  pickingStatus: v.optional(status),
  allocations: v.optional(
    v.array(
      v.object({ orderLineId, skuId, reserved: text, state, shortage: text }),
    ),
  ),
});
const pending = v.object({
  orderId,
  no: text,
  status: v.literal("待审批"),
  version: number,
});
const reserved = v.object({
  pickingId,
  no: text,
  status,
  version: number,
  lines: v.array(v.object({ moveId, state, reserved: text, shortage: text })),
});
const validated = v.object({
  pickingId,
  no: text,
  status: v.literal("已完成"),
  version: number,
  backorderId: v.optional(pickingId),
  backorderNo: v.optional(text),
  lines: v.array(v.object({ moveId, actual: text })),
});
const counted = v.object({
  warehouseId,
  skuId,
  balanceVersion: number,
  difference: text,
  onHand: text,
  no: v.optional(text),
  adjustmentId: v.optional(v.id("adjustments")),
});
const created = v.object({ templateId, skuIds: v.array(skuId) });
const receipt = v.union(
  created,
  saved,
  confirmed,
  pending,
  reserved,
  validated,
  picking,
  counted,
);

export const results = {
  "products.list": list({ ...template, skus: v.array(v.object(variant)) }),
  "products.get": v.object({
    ...template,
    skus: v.array(v.object({ ...variant, skuId })),
  }),
  "products.create": created,
  "options.forForm": v.object({
    warehouses,
    skus: v.array(v.object(sku)),
    partners: v.array(v.object({ partnerId, name: text })),
    missing: v.array(text),
  }),
  "purchase.list": orders,
  "sales.list": orders,
  "purchase.get": v.object({
    ...orderDetail,
    threshold: text,
    purchaseThreshold: text,
    settingsVersion: number,
    canApprove: flag,
  }),
  "sales.get": v.object(orderDetail),
  "purchase.save": saved,
  "sales.save": saved,
  "purchase.confirm": v.union(pending, confirmed),
  "purchase.approve": confirmed,
  "sales.confirm": confirmed,
  "operations.list": list(
    { ...header, lines: v.array(v.object(move)) },
    {
      stats: v.object({
        all: number,
        waiting: number,
        ready: number,
        done: number,
      }),
    },
  ),
  "operations.get": v.object({
    ...header,
    lines: v.array(v.object({ ...move, details: v.array(detail) })),
    balances: v.array(
      v.object({ ...trace, skuId, onHand: text, balanceVersion: number }),
    ),
    offset: v.optional(flag),
    doneAt: v.optional(number),
    parent: v.union(picking, v.null()),
    children: v.array(picking),
  }),
  "operations.reserve": reserved,
  "operations.transfer": picking,
  "operations.validate": validated,
  "returns.create": picking,
  "returns.validate": validated,
  "stock.list": list(
    {
      ...balance,
      onHand: text,
      reserved: text,
      available: text,
      forecast: text,
    },
    { warehouses },
  ),
  "counts.list": list(
    { ...balance, base: text, balanceVersion: number },
    { warehouses },
  ),
  "counts.apply": counted,
  "ledger.list": list(
    {
      ...movementProduct,
      ...trace,
      ...direction,
      detailId,
      moveId,
      qty: text,
      doneAt: number,
      no: text,
      kind: v.union(kind, v.literal("盘点调整")),
      pickingId: v.optional(pickingId),
      adjustmentId: v.optional(v.id("adjustments")),
    },
    { warehouses },
  ),
  "requests.lookup": v.union(
    v.object({ status: v.literal("succeeded"), result: receipt }),
    v.object({
      status: v.union(v.literal("processing"), v.literal("not_found")),
    }),
  ),
  "settings.setPurchaseThreshold": v.object({
    purchaseThreshold: text,
    version: number,
  }),
};

export function response(operation: keyof typeof results) {
  return v.union(
    v.object({
      ok: v.literal(true),
      data: results[operation],
      requestId: text,
    }),
    v.object({
      ok: v.literal(false),
      code: text,
      message: text,
      requestId: text,
    }),
  );
}
