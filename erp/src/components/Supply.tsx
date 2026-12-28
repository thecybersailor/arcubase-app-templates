import { useI18n } from "../i18n.js";
import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import { useView, type Data } from "../lib/useView.js";
import { add, sub, positive } from "../lib/decimal.js";
import { remainingSupply } from "../lib/quotation.js";
import { useWorkspace } from "../lib/workspace.js";
import { Loading, productName } from "./Records.js";

export type FormOptions = Data<typeof api.options.forForm>;
export const skuChoices = (options: FormOptions) =>
  options.skus.map((s) => ({
    value: s.skuId,
    label: productName(s) + " · " + s.code,
  }));

export function Supply({
  sku,
  warehouseId,
  qty,
  prior = "0",
}: {
  sku: Pick<FormOptions["skus"][number], "skuId" | "kind" | "unit">;
  warehouseId: Id<"warehouses">;
  qty: string;
  prior?: string;
}) {
  const { t } = useI18n();
  const { page } = useWorkspace();
  const state = useView(
    "stock",
    useMutation(api.stock.list),
    sku.kind === "stock" ? { skuId: sku.skuId, warehouseId } : null,
  );
  if (sku.kind !== "stock")
    return (
      <span className="text-xs">
        {sku.kind === "service" ? t("无需收发") : t("不计库存")}
      </span>
    );
  if (!state.data) return <Loading state={state} />;
  const rows = state.data.rows;
  const available = rows.reduce((n, r) => add(n, r.available), "0");
  const remaining = page === "sales" ? remainingSupply(rows, prior) : available;
  const gap = sub(qty, remaining);
  return (
    <span className="text-xs">
      {t("可用")} {available} {t("· 预测")} {rows[0]?.forecast ?? "0"}{" "}
      {page === "sales" && positive(qty) && remaining !== available && (
        <span className="block">
          {t("本行可预占")} {positive(gap) ? remaining : qty} {sku.unit}
        </span>
      )}
      {page !== "purchase" && positive(qty) && positive(gap) && (
        <strong className="warn block">
          {t("库存不足 · 缺")} {gap} {sku.unit}
          {page === "sales" ? t("，仍可确认") : ""}
        </strong>
      )}
    </span>
  );
}
