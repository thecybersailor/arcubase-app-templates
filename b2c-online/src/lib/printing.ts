import type { Doc } from "../../arcubase/_generated/dataModel.js";
import { readyFor } from "../../arcubase/lib/offer.js";

export type PrintData = { role: "manager" | "fulfillment" } & {
  [K in
    | "orders"
    | "orderLines"
    | "orderAmountItems"
    | "fulfillmentOrders"
    | "fulfillmentOrderLines"
    | "fulfillmentLines"
    | "inventoryLevels"
    | "locations"
    | "products"]: Doc<K>[];
};
type Variant = Doc<"productVariants">;
export type DocumentRequest =
  | { orders: Doc<"orders">[]; job?: never; fulfillment?: never }
  | { job: Doc<"fulfillmentOrders">; orders?: never; fulfillment?: never }
  | { fulfillment: Doc<"fulfillments">; orders?: never; job?: never };

export function readyQuantity(
  data: Pick<PrintData, "inventoryLevels">,
  line: Doc<"fulfillmentOrderLines">,
) {
  return readyFor(
    line,
    line.backordered
      ? data.inventoryLevels.find(
          (level) => level._id === line.inventoryLevelId,
        )
      : undefined,
  );
}

export function printLabels(data: PrintData, variants: Variant[]) {
  const missing: string[] = [];
  const labels = variants.flatMap((v) => {
    if (!v.barcode?.trim()) {
      missing.push(v.sku);
      return [];
    }
    if (/[^\x00-\x7f]/.test(v.barcode))
      throw Error("Code 128 requires ASCII barcodes");
    return [
      {
        code: v.barcode,
        sku: v.sku,
        title: data.products.find((p) => p._id === v.productId)?.title ?? "",
      },
    ];
  });
  return { labels, missing };
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error("Print data unavailable");
  return value;
}
export function printSheets(
  data: PrintData,
  { orders, job, fulfillment }: DocumentRequest,
  t: (key: string) => string,
) {
  if (orders && data.role !== "manager") throw Error("Manager access required");
  const task =
    job ??
    (fulfillment &&
      required(
        data.fulfillmentOrders.find(
          (x) => x._id === fulfillment.fulfillmentOrderId,
        ),
      ));
  if (job && job.status !== "open") throw Error("No items ready to pick");
  const selected = orders ?? [
    required(data.orders.find((o) => o._id === task?.orderId)),
  ];
  return selected.map((o) => {
    const a = o.shippingAddress;
    const info = [
      job ? "" : [a.recipient, a.phone].filter(Boolean).join("   "),
      job
        ? ""
        : [a.line1, a.line2, a.city, a.region, a.postalCode, a.countryCode]
            .filter(Boolean)
            .join(", "),
      task && data.locations.find((l) => l._id === task.locationId)?.name,
      fulfillment &&
        [fulfillment.carrier, fulfillment.trackingNumber]
          .filter(Boolean)
          .join("   "),
    ].filter((v): v is string => !!v);
    const money = (v: bigint) =>
      o.currency + " " + v / 100n + "." + String(v % 100n).padStart(2, "0");
    const orderLines = data.orderLines.filter((l) => l.orderId === o._id);
    const assigned = data.fulfillmentOrderLines.filter(
      (l) => l.fulfillmentOrderId === task?._id,
    );
    function item(line: Doc<"orderLines">, quantity: bigint) {
      const amount =
        orders &&
        required(
          data.orderAmountItems.find(
            (a) => a.orderId === o._id && a.orderLineId === line._id,
          ),
        );
      return {
        title: [
          line.title,
          ...line.selectedOptions.map((x) => x.name + ": " + x.value),
          line.sku,
        ].join("   ·   "),
        detail: [
          t("Qty") + " × " + quantity,
          ...(line.bundle ?? []).map(
            (p) => p.sku + " × " + p.quantity * quantity,
          ),
          amount && t("Unit price") + " " + money(amount.unitPriceMinor),
          amount && t("Line total") + " " + money(amount.netMinor),
        ]
          .filter(Boolean)
          .join("     "),
      };
    }
    function assignedItem(id: string, quantity: bigint) {
      return item(required(orderLines.find((l) => l._id === id)), quantity);
    }
    const lines = fulfillment
      ? data.fulfillmentLines
          .filter((l) => l.fulfillmentId === fulfillment._id)
          .map((l) =>
            assignedItem(
              required(assigned.find((x) => x._id === l.fulfillmentOrderLineId))
                .orderLineId,
              l.quantity,
            ),
          )
      : job
        ? assigned.flatMap((l) => {
            const qty = readyQuantity(data, l);
            return qty > 0n ? [assignedItem(l.orderLineId, qty)] : [];
          })
        : orderLines.map((line) => item(line, line.quantity));
    if (!lines.length)
      throw Error(job ? "No items ready to pick" : "Print data unavailable");
    return {
      heading:
        t(orders ? "Order summary" : job ? "Pick list" : "Packing slip") +
        "    /    " +
        o.number,
      info,
      lines,
      totals: orders
        ? [
            [
              t("Subtotal") + " " + money(o.itemsMinor),
              t("Discount") + " -" + money(o.discountMinor),
              t("Shipping") + " " + money(o.shippingMinor),
              t("Tax") + " " + money(o.taxMinor ?? 0n),
            ].join("     "),
            t("Total") + "    " + money(o.totalMinor),
          ]
        : [],
    };
  });
}
