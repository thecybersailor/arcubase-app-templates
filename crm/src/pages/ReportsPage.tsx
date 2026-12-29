import { Loading } from "../components/feedback.js";
import { useI18n } from "../i18n.js";
import { PageHeader, Panel, MetricTray } from "../components/workspace-layout.js";
import { BriefcaseBusiness, Calculator, Trophy } from "lucide-react";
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
  if (!report) return <Loading variant="report" />;

  const { kpi, stageFunnel, ownerRanking } = report;
  const maxAmount = stageFunnel.reduce((max, stage) => Math.max(max, stage.amount), 0);
  return (
    <>
      <PageHeader title={t("销售报表")} description={t("按销售阶段和负责人查看商机与赢单情况")} />

      <MetricTray>
        {[
          {
            icon: <BriefcaseBusiness className="text-blue-600" size={17} aria-hidden />,
            label: t("进行中商机总额"),
            value: formatMoney(locale, kpi.openAmount),
            sub: t("{count} 条商机", { count: kpi.openOppCount }),
          },
          {
            icon: <Calculator className="text-orange-500" size={17} aria-hidden />,
            label: t("加权预测金额"),
            value: formatMoney(locale, kpi.weightedAmount),
            sub: t("按成交概率加权"),
          },
          {
            icon: <Trophy className="text-emerald-600" size={17} aria-hidden />,
            label: t("已赢单总额"),
            value: formatMoney(locale, kpi.wonAmount),
            sub: t("{count} 单赢单", { count: kpi.wonCount }),
          },
          {
            icon: (
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                strokeWidth="4"
              >
                <circle cx="12" cy="12" r="9" stroke="currentColor" className="text-neutral-200" />
                <circle
                  cx="12"
                  cy="12"
                  r="9"
                  stroke="currentColor"
                  className="text-emerald-500"
                  pathLength="100"
                  strokeDasharray={`${kpi.winRate} 100`}
                  transform="rotate(-90 12 12)"
                />
              </svg>
            ),
            label: t("赢单率"),
            value: `${kpi.winRate}%`,
            sub: t("丢单 {count} 条", { count: kpi.lostCount }),
          },
        ].map((card) => (
          <div key={card.label} className="flex flex-col">
            <div className="flex flex-1 items-start justify-between gap-2 text-xs font-medium leading-5 text-neutral-600">
              {card.label}
              <span className="grid size-5 shrink-0 place-items-center">{card.icon}</span>
            </div>
            <p className="mt-3 wrap-anywhere text-xl font-semibold tracking-tight text-neutral-950 xl:text-2xl">
              {card.value}
            </p>
            <p className="mt-1 text-xs text-neutral-500">{card.sub}</p>
          </div>
        ))}
      </MetricTray>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-neutral-900">{t("阶段漏斗")}</h2>
          <div className="mt-5 space-y-5">
            {stageFunnel.length === 0 && (
              <p className="text-xs text-neutral-500">{t("暂无数据")}</p>
            )}
            {stageFunnel.map((stage) => (
              <div key={stage.stageId}>
                <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 wrap-anywhere text-[13px]">
                  <span className="font-medium text-neutral-800">{stage.name}</span>
                  <span className="text-xs text-neutral-500">
                    {t("{count} 条", { count: stage.count })}
                  </span>
                  <span className="ml-auto font-semibold text-neutral-900">
                    {formatMoney(locale, stage.amount)}
                  </span>
                </div>
                <div aria-hidden className="h-2 rounded-full bg-neutral-100">
                  <div
                    className={`h-full rounded-full ${stage.isWon ? "bg-emerald-500" : "bg-blue-500"}`}
                    style={{ width: maxAmount ? `${(stage.amount / maxAmount) * 100}%` : "0%" }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-neutral-900">{t("负责人业绩排行")}</h2>
          {ownerRanking.length === 0 ? (
            <p className="mt-5 text-xs text-neutral-500">{t("暂无数据")}</p>
          ) : (
            <table className="mt-4 w-full table-fixed text-left wrap-anywhere">
              <thead>
                <tr>
                  <th scope="col" className="rounded-l-lg px-2 py-2">
                    {t("负责人")}
                  </th>
                  <th scope="col" className="px-1 py-2 text-right">
                    {t("进行中")}
                  </th>
                  <th scope="col" className="rounded-r-lg px-2 py-2 text-right">
                    {t("已赢单")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {ownerRanking.map((owner, index) => (
                  <tr key={owner.memberId} className="border-b border-neutral-100 last:border-0">
                    <th scope="row" className="px-2 py-4 font-medium text-neutral-800">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-neutral-500">{index + 1}</span>
                        {owner.name}
                      </div>
                    </th>
                    <td className="px-1 text-right text-neutral-600">
                      {formatMoney(locale, owner.openAmount)}
                    </td>
                    <td className="px-2 text-right font-semibold text-emerald-700">
                      {formatMoney(locale, owner.wonAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </>
  );
}
