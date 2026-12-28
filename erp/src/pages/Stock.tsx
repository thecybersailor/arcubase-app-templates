import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import { useView } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { Product, Records, showNum } from "../components/Records.js";

export function useWarehouseFilters() {
  const {
    filters: { q, filter },
  } = useWorkspace();
  return { q, warehouseId: (filter as Id<"warehouses">) || undefined };
}
export function warehouseChoices(
  rows: { name: string; warehouseId: string }[] = [],
) {
  return rows.map((w) => ({ value: w.warehouseId, label: w.name }));
}
export const stockKey = (r: {
  warehouseId: string;
  skuId: string;
  trackingCode?: string;
}) => JSON.stringify([r.warehouseId, r.skuId, r.trackingCode]);
export function Stock() {
  const state = useView(
    "stock",
    useMutation(api.stock.list),
    useWarehouseFilters(),
  );
  return (
    <Records
      state={state}
      heads={[
        "商品",
        "仓库",
        "批次 / 序列号",
        "在手",
        "预占",
        "可用",
        "整仓预测",
      ]}
      options={warehouseChoices(state.data?.warehouses)}
      rowKey={stockKey}
      cells={(r) => [
        <Product sku={r} />,
        r.warehouse,
        r.trackingCode || "—",
        <>
          {showNum(r.onHand)} {r.unit}
        </>,
        r.reserved,
        showNum(r.available),
        showNum(r.forecast),
      ]}
    />
  );
}
