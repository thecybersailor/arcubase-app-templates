import { useState } from "react";
import { useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { PageHeader, Panel, Toolbar } from "../components/workspace-layout.js";
import { LoadingRows } from "../components/LoadingRows.js";
import { Badge } from "../components/ui/badge.js";
import { NativeSelect } from "../components/ui/native-select.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table.js";
import { useI18n } from "../i18n.js";
import { fmtDateTime } from "../lib/request.js";

const typeLabels: Record<string, string> = {
  supplier_in: "上游采购入库",
  channel_ship: "渠道发货",
  channel_receive: "门店收货",
  retail_sale: "门店零售出库",
  count_adjust: "盘点差异调整",
};

export function Ledger({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const [partyId, setPartyId] = useState("");
  const [changeType, setChangeType] = useState("");

  const opts = useQuery(api.inventory.options, {});
  const entries = useQuery(api.inventory.listLedger, {
    partyId: partyId ? (partyId as Id<"parties">) : undefined,
    changeType: changeType ? (changeType as any) : undefined,
  });

  const parties = (opts?.parties ?? []).filter((p: any) => p.kind !== "supplier");

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("库存流水")}
        description={t("每一笔库存余额变动均在同一事务中写入不可篡改流水，可追溯来源单据")}
      />

      <Panel className="overflow-hidden p-0">
        <Toolbar className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {session.partyKind !== "store" && (
              <NativeSelect
                className="w-44"
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
              >
                <option value="">{t("全部主体")}</option>
                {parties.map((p: any) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            )}
            <NativeSelect
              className="w-44"
              value={changeType}
              onChange={(e) => setChangeType(e.target.value)}
            >
              <option value="">{t("全部变动类型")}</option>
              {Object.entries(typeLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <span className="text-xs text-muted-foreground">
            {t("共 {count} 条记录", { count: String(entries?.length ?? 0) })}
          </span>
        </Toolbar>

        {!entries ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : entries.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {t("暂无记录")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("流水号 / 时间")}</TableHead>
                  <TableHead>{t("主体 / 库位")}</TableHead>
                  <TableHead>{t("商品 / SKU")}</TableHead>
                  <TableHead>{t("变动类型")}</TableHead>
                  <TableHead className="text-right">{t("数量变动")}</TableHead>
                  <TableHead className="text-right">{t("结余")}</TableHead>
                  <TableHead>{t("关联单号")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((row: any) => {
                  const positive = row.qtyDelta.startsWith("+");
                  return (
                    <TableRow key={row._id}>
                      <TableCell>
                        <div className="font-mono text-xs font-medium">
                          {row.entryNo}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {fmtDateTime(row.createdAt)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{row.partyName}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.warehouseName} · {row.locationName}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{row.productName}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.skuCode} · {row.skuSpec}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {t(typeLabels[row.changeType] ?? row.changeType)}
                        </Badge>
                      </TableCell>
                      <TableCell
                        className={
                          "text-right font-mono font-semibold tabular-nums " +
                          (positive ? "text-emerald-700" : "text-rose-600")
                        }
                      >
                        {row.qtyDelta}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {row.balanceAfter} {row.unit}
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs">{row.refNo}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.note}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </div>
  );
}
