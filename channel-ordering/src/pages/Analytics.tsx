import { useState } from "react";
import { useQuery } from "arcubase/react";
import { ArrowRight } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import {
  MetricTray,
  PageHeader,
  Panel,
} from "../components/workspace-layout.js";
import { LoadingRows } from "../components/LoadingRows.js";
import { Button } from "../components/ui/button.js";
import { Badge } from "../components/ui/badge.js";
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

export function Analytics({
  onNavigate,
}: {
  session: ActiveSession;
  onNavigate: (href: string) => void;
}) {
  const { t } = useI18n();
  const [days, setDays] = useState<7 | 30 | 0>(30);
  const data = useQuery(api.analytics.summary, { days });

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("经营看板")}
        description={t("汇总上游采购、渠道订货、门店零售动销与多级实时库存")}
        actions={
          <div className="flex items-center gap-1.5 rounded-lg border bg-background p-1">
            {(
              [
                [7, "近 7 天"],
                [30, "近 30 天"],
                [0, "全部时间"],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                type="button"
                size="sm"
                variant={days === val ? "default" : "ghost"}
                onClick={() => setDays(val)}
              >
                {t(label)}
              </Button>
            ))}
          </div>
        }
      />

      {!data ? (
        <Panel>
          <LoadingRows detail />
        </Panel>
      ) : (
        <>
          <MetricTray>
            <div className="rounded-xl border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t("总仓库存")}</div>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                {fmtMoney(data.kpis.distributorValue)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.kpis.distributorUnits} {t("件现货")}
              </div>
            </div>
            <div className="rounded-xl border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t("门店库存")}</div>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                {fmtMoney(data.kpis.storeValue)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.kpis.storeUnits} {t("件在店")}
              </div>
            </div>
            <div className="rounded-xl border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t("上游采购额")}</div>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                {fmtMoney(data.kpis.purchaseAmount)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.kpis.purchaseCount} {t("笔已入库")}
              </div>
            </div>
            <div className="rounded-xl border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t("渠道订货额")}</div>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                {fmtMoney(data.kpis.channelOrderAmount)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.kpis.channelOrderCount} {t("笔订货")} · {data.kpis.pendingOrders} {t("笔待履约")}
              </div>
            </div>
            <div className="rounded-xl border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t("门店零售动销")}</div>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums text-emerald-700">
                {fmtMoney(data.kpis.retailAmount)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.kpis.retailSaleCount} {t("笔消费者成交")}
              </div>
            </div>
            <div className="rounded-xl border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t("进行中活动")}</div>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                {data.kpis.activeEvents}
              </div>
              <div className="mt-1">
                <button
                  type="button"
                  onClick={() => onNavigate("/events")}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  {t("查看订货活动")} <ArrowRight className="size-3" />
                </button>
              </div>
            </div>
          </MetricTray>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel className="overflow-hidden p-0">
              <div className="flex items-center justify-between border-b px-4 py-3.5">
                <h2 className="text-sm font-semibold">{t("单品批零动销排行")}</h2>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onNavigate("/inventory")}
                >
                  {t("库存余额")}
                </Button>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("商品 / SKU")}</TableHead>
                      <TableHead className="text-right">{t("渠道订货")}</TableHead>
                      <TableHead className="text-right">{t("门店零售")}</TableHead>
                      <TableHead className="text-right">{t("总仓 / 门店余量")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.skuRanking.map((row: any) => (
                      <TableRow key={row.skuId}>
                        <TableCell>
                          <div className="font-medium">{row.productName}</div>
                          <div className="text-xs text-muted-foreground">
                            {row.skuCode} · {row.spec}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div>{fmtMoney(row.wholesaleAmount)}</div>
                          <div className="text-xs text-muted-foreground">
                            {row.wholesaleQty} {row.unit}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div className="text-emerald-700">{fmtMoney(row.retailAmount)}</div>
                          <div className="text-xs text-muted-foreground">
                            {row.retailQty} {row.unit}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Badge variant="outline">
                            {row.distributorStock} / {row.storeStock}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Panel>

            <Panel className="overflow-hidden p-0">
              <div className="flex items-center justify-between border-b px-4 py-3.5">
                <h2 className="text-sm font-semibold">{t("门店订货与动销对比")}</h2>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onNavigate("/channel-orders")}
                >
                  {t("渠道订货")}
                </Button>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("门店")}</TableHead>
                      <TableHead className="text-right">{t("向总仓订货")}</TableHead>
                      <TableHead className="text-right">{t("零售动销")}</TableHead>
                      <TableHead className="text-right">{t("在店库存")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.storeRanking.map((st: any) => (
                      <TableRow key={st.storeId}>
                        <TableCell>
                          <div className="font-medium">{st.storeName}</div>
                          <div className="text-xs text-muted-foreground">{st.region}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div>{fmtMoney(st.orderAmount)}</div>
                          <div className="text-xs text-muted-foreground">
                            {st.orderCount} {t("单")}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div className="text-emerald-700">{fmtMoney(st.retailAmount)}</div>
                          <div className="text-xs text-muted-foreground">
                            {st.retailCount} {t("单")}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {st.onHandUnits}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
