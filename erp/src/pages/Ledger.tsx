import { useWorkspace } from "../lib/workspace.js";
import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { useView } from "../lib/useView.js";
import { Link, Product, Records, flow } from "../components/Records.js";
import { useWarehouseFilters, warehouseChoices } from "./Stock.js";

export function Ledger() {
  const state = useView(
    "ledger",
    useMutation(api.ledger.list),
    useWarehouseFilters(),
  );
  const { can } = useWorkspace();
  return (
    <Records
      state={state}
      heads={["作业单号", "商品", "批次 / 序列号", "来源 → 目标", "移动量"]}
      options={warehouseChoices(state.data?.warehouses)}
      rowKey={(r) => r.detailId}
      cells={(r) => [
        "pickingId" in r && can("operations.read") ? (
          <Link path={"/operations/" + r.pickingId}>{r.no}</Link>
        ) : (
          r.no
        ),
        <Product sku={r} />,
        r.trackingCode || "—",
        flow(r.from, r.to),
        r.qty + " " + r.unit,
      ]}
    />
  );
}
