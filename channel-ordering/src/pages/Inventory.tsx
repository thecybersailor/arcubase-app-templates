import { useMemo, useState } from "react";
import { useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { PageHeader, Panel, Toolbar } from "../components/workspace-layout.js";
import { LoadingRows } from "../components/LoadingRows.js";
import { Badge } from "../components/ui/badge.js";
import { Input } from "../components/ui/input.js";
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
import { fmtMoney } from "../lib/request.js";

const zoneLabels: Record<string, string> = {
  storage: "储存",
  picking: "分拣",
  display: "展示",
};

export function Inventory({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const [partyId, setPartyId] = useState<string>("");
  const [zone, setZone] = useState<string>("");
  const [search, setSearch] = useState("");

  const opts = useQuery(api.inventory.options, {});
  const rows = useQuery(api.inventory.listBalances, {
    partyId: partyId ? (partyId as Id<"parties">) : undefined,
    zone: zone ? (zone as "storage" | "picking" | "display") : undefined,
  });

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r: any) =>
      (r.productName + r.skuCode + r.partyName + r.locationName)
        .toLowerCase()
        .includes(q),
    );
  }, [rows, search]);

  const parties = (opts?.parties ?? []).filter((p: any) => p.kind !== "supplier");

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("库存余额")}
        description={t("按经营主体、仓库与作业区（储存 / 分拣 / 展示）实时查看现货、预留与可用库存")}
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
              className="w-36"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
            >
              <option value="">{t("全部作业区")}</option>
              <option value="storage">{t("储存")}</option>
              <option value="picking">{t("分拣")}</option>
              <option value="display">{t("展示")}</option>
            </NativeSelect>
          </div>
          <div className="flex items-center gap-3">
            <Input
              className="w-56"
              placeholder={t("搜索商品或 SKU…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {t("共 {count} 条记录", { count: String(filtered.length) })}
            </span>
          </div>
        </Toolbar>

        {!rows ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {t("暂无记录")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("经营主体")}</TableHead>
                  <TableHead>{t("仓库 / 库位")}</TableHead>
                  <TableHead>{t("商品 / SKU")}</TableHead>
                  <TableHead className="text-right">{t("现货")}</TableHead>
                  <TableHead className="text-right">{t("预留")}</TableHead>
                  <TableHead className="text-right">{t("可用")}</TableHead>
                  <TableHead className="text-right">{t("批发估值")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r: any) => (
                  <TableRow key={r._id}>
                    <TableCell>
                      <div className="font-medium">{r.partyName}</div>
                      <div className="text-xs text-muted-foreground">
                        {t(r.partyKind === "distributor" ? "经销商" : "门店")}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs font-medium">{r.warehouseName}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span>{r.locationName}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {t(zoneLabels[r.zone] ?? r.zone)}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{r.productName}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.skuCode} · {r.skuSpec}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {r.onHand} {r.unit}
                    </TableCell>
                    <TableCell className="text-right text-amber-700 tabular-nums">
                      {r.reserved}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-emerald-700 tabular-nums">
                      {r.available}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">
                      {fmtMoney(Number(r.onHand) * Number(r.wholesalePrice))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </div>
  );
}
