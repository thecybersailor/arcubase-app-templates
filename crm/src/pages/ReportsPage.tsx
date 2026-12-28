import { useI18n } from "../i18n.js";
import { PageHeader, Panel, MetricTray } from "../components/workspace-layout.js";
import React from "react";
import { useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { DeniedState } from "../components/ui.js";
import { formatMoney } from "../lib/format.js";

export function ReportsPage({ session }: { session: ActiveSession }) {
  const { t, locale } = useI18n();
  const canRead = Boolean(session.permissions["crm.report.read"]?.allowed);
  const report = useQuery(api.reports.summary, canRead ? {} : "skip");

  if (!canRead) return <DeniedState />;
  if (!report) return <p className="text-sm text-stone-500">{t("正在加载报表…")}</p>;

  const { kpi } = report;
  return (
    <>
      <PageHeader
        title={t("简易报表")}
        description={t("所有统计均严格按当前角色数据范围在服务端实时聚合")}
      />

      <MetricTray>
        {[
          {
            label: t("进行中商机总额"),
            value: formatMoney(locale, kpi.openAmount),
            sub: t("{count} 条商机", { count: kpi.openOppCount }),
          },
          {
            label: t("加权预测金额"),
            value: formatMoney(locale, kpi.weightedAmount),
            sub: t("按成交概率加权"),
          },
          {
            label: t("已赢单总额"),
            value: formatMoney(locale, kpi.wonAmount),
            sub: t("{count} 单赢单", { count: kpi.wonCount }),
          },
          {
            label: t("赢单率"),
            value: `${kpi.winRate}%`,
            sub: t("丢单 {count} 条", { count: kpi.lostCount }),
          },
        ].map((card) => (
          <div key={card.label}>
            <p className="text-xs text-stone-500">{card.label}</p>
            <p className="mt-1 wrap-anywhere text-xl font-bold text-stone-900">{card.value}</p>
            <p className="mt-0.5 text-[11px] text-stone-400">{card.sub}</p>
          </div>
        ))}
      </MetricTray>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="p-4">
          <h2 className="mb-3 text-sm font-semibold text-stone-900">{t("阶段漏斗")}</h2>
          <div className="space-y-2.5">
            {report.stageFunnel.map((s) => (
              <div key={s.stageId} className="flex items-center justify-between text-xs">
                <span className="font-medium text-stone-700">{s.name}</span>
                <div className="flex items-center gap-3">
                  <span className="text-stone-500">{t("{count} 条", { count: s.count })}</span>
                  <span className="w-28 text-right font-semibold text-stone-900">
                    {formatMoney(locale, s.amount)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="p-4">
          <h2 className="mb-3 text-sm font-semibold text-stone-900">{t("负责人业绩排行")}</h2>
          <div className="space-y-2.5">
            {report.ownerRanking.length === 0 ? (
              <p className="text-xs text-stone-400">{t("暂无数据")}</p>
            ) : (
              report.ownerRanking.map((o) => (
                <div key={o.memberId} className="flex items-center justify-between text-xs">
                  <span className="font-medium text-stone-800">{o.name}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-stone-500">
                      {t("进行中 {amount}", { amount: formatMoney(locale, o.openAmount) })}
                    </span>
                    <span className="font-semibold text-emerald-700">
                      {t("赢单 {amount}", { amount: formatMoney(locale, o.wonAmount) })}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}
