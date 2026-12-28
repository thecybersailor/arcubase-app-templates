import { useI18n } from "../i18n.js";
import { useState } from "react";
import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { useView, type Data } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { numeric, sub } from "../lib/decimal.js";
import {
  Product,
  Records,
  showNum,
  Num,
  tracks,
  productName,
} from "../components/Records.js";
import { Button } from "../components/ui/button.js";
import { Input } from "../components/ui/input.js";
import { CountDialog } from "../components/CountDialog.js";
import { stockKey, useWarehouseFilters, warehouseChoices } from "./Stock.js";

type Row = Data<typeof api.counts.list>["rows"][number];
type Draft = {
  base: string;
  balanceVersion: number;
  actual: string;
  code: string;
};

export function Counts() {
  const { t } = useI18n();
  const { request, can } = useWorkspace();
  const state = useView(
    "counts",
    useMutation(api.counts.list),
    useWarehouseFilters(),
  );
  const apply = useMutation(api.counts.apply);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [selected, select] = useState<string>();
  const editable = can("counts.apply");
  const first = new Map<string, Row>();
  const existing = new Set(state.data?.rows.map(stockKey));
  const rows = state.data?.rows.flatMap((r) => {
    if (!editable || !r.trackingCode) return [r];
    const blank = {
      ...r,
      trackingCode: undefined,
      trackingId: undefined,
      base: "0",
      balanceVersion: 0,
    };
    const key = stockKey(blank);
    if (first.has(key)) return [r];
    first.set(key, r);
    return drafts[key] ? [r, blank] : [r];
  });
  const row = rows?.find((r) => stockKey(r) === selected);
  const draft = selected ? drafts[selected] : undefined;
  function clear(key: string) {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    request.clear();
  }
  function save(r: Row, d: Draft) {
    const { warehouseId, skuId } = r;
    const { actual, base, balanceVersion } = d;
    const trackingCode = d.code.trim() || undefined;
    request.submit(
      "counts.apply",
      (requestId) =>
        apply({
          requestId,
          warehouseId,
          skuId,
          trackingCode,
          actual,
          base,
          balanceVersion,
        }),
      () => {
        select(undefined);
        clear(stockKey(r));
        request.setMessage([
          sub(actual, base) === "0"
            ? "{name} · 已应用盘点，当前在手 {actual} {unit}，无差异，不生成移动。"
            : "{name} · 已应用盘点，当前在手 {actual} {unit}",
          { name: productName(r), actual, unit: r.unit },
        ]);
      },
    );
  }
  function cells(r: Row) {
    const key = stockKey(r);
    const current = drafts[key];
    const d = current ?? {
      code: r.trackingCode ?? "",
      actual: "",
      base: r.base,
      balanceVersion: r.balanceVersion,
    };
    const stale = d.balanceVersion !== r.balanceVersion || d.base !== r.base;
    const patch = (change: Partial<Draft>) => {
      request.clear();
      setDrafts({ ...drafts, [key]: { ...d, ...change } });
    };
    const blankKey = stockKey({ ...r, trackingCode: undefined });
    const needsCode = !r.trackingCode && r.tracking !== "none";
    const duplicate =
      needsCode &&
      existing.has(stockKey({ ...r, trackingCode: d.code.trim() }));
    const diff = d.actual === "" ? null : sub(d.actual, d.base);
    const error =
      d.actual === ""
        ? ""
        : !numeric(d.actual)
          ? t("实盘数量不能为负数")
          : r.tracking === "serial" &&
              sub(d.actual, "0") !== "0" &&
              sub(d.actual, "1") !== "0"
            ? t("序列号实盘只能为 0 或 1")
            : "";
    return [
      <Product sku={r} />,
      r.warehouse,
      editable && needsCode ? (
        <div>
          <Input
            aria-label={t("盘点{tracking}", {
              tracking: t(tracks[r.tracking]),
            })}
            className="w-32"
            placeholder={t("填写{tracking}", {
              tracking: t(tracks[r.tracking]),
            })}
            value={d.code}
            onChange={(e) => patch({ code: e.target.value })}
          />
          {duplicate && (
            <small role="alert" className="text-red-700 block">
              {t("该追踪号已存在，请在原行盘点")}
            </small>
          )}
        </div>
      ) : (
        <div>
          {r.trackingCode || "—"}
          {first.get(blankKey) === r && !drafts[blankKey] && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                request.clear();
                setDrafts({
                  ...drafts,
                  [blankKey]: {
                    code: "",
                    actual: "",
                    base: "0",
                    balanceVersion: 0,
                  },
                });
              }}
            >
              {t("补录{tracking}", { tracking: t(tracks[r.tracking]) })}
            </Button>
          )}
        </div>
      ),
      <div>
        {showNum(r.base)} {r.unit}
        {stale && (
          <small className="warn">
            {t("原底数 {base}，请复核最新在手", { base: d.base })}
          </small>
        )}
      </div>,
      editable ? (
        <div className="w-24">
          <Num
            placeholder={t("未填")}
            label={[t("实盘"), r.warehouse, r.code, r.trackingCode]
              .filter(Boolean)
              .join(" ")}
            v={d.actual}
            set={(actual) => patch({ actual })}
          />
          {error && (
            <small role="alert" className="text-red-700">
              {error}
            </small>
          )}
        </div>
      ) : (
        "—"
      ),
      diff === null || error ? "—" : showNum(diff),
      editable && (
        <div className="flex flex-wrap gap-1">
          {stale ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                patch({ base: r.base, balanceVersion: r.balanceVersion })
              }
            >
              {t("采用最新底数")}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={
                diff === null ||
                !!error ||
                request.busy ||
                (needsCode && (!d.code.trim() || duplicate))
              }
              onClick={() => {
                request.clear();
                select(key);
              }}
            >
              {t("应用")}
            </Button>
          )}
          {current && (
            <Button size="sm" variant="ghost" onClick={() => clear(key)}>
              {t("清除")}
            </Button>
          )}
        </div>
      ),
    ];
  }
  return (
    <>
      <Records
        state={
          state.data && rows
            ? { ...state, data: { ...state.data, rows } }
            : state
        }
        heads={[
          "商品",
          "仓库",
          "批次 / 序列号",
          "在手",
          "实盘",
          "差异",
          "操作",
        ]}
        dialog={!!row}
        options={warehouseChoices(state.data?.warehouses)}
        rowKey={stockKey}
        cells={cells}
      />
      {row && draft && (
        <CountDialog
          description={
            productName(row) + " · " + row.warehouse + " " + draft.code
          }
          warehouse={row.warehouse}
          actual={draft.actual}
          base={draft.base}
          diff={sub(draft.actual, draft.base)}
          latest={
            row.balanceVersion !== draft.balanceVersion ? row.base : undefined
          }
          close={() => {
            select(undefined);
            request.clear();
          }}
          apply={() => save(row, draft)}
        />
      )}
    </>
  );
}
