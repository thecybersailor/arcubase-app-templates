import { Skeleton } from "../components/ui/skeleton.js";
import { useI18n } from "../i18n.js";
import { useMutation } from "arcubase/react";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  CornerUpLeft,
  Undo2,
  ClipboardList,
  CircleCheck,
  Clock3,
} from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import { useView } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { Badge } from "../components/ui/badge.js";
import { MetricTray } from "../components/workspace-layout.js";
import { Button } from "../components/ui/button.js";
import {
  Pick,
  Records,
  flow,
  productName,
  Status,
} from "../components/Records.js";
import { PickingSheet } from "../components/PickingSheet.js";

const kinds = ["收货", "发货", "内部调拨", "客户退货", "采购退货"] as const;
const metrics = [
  ["全部作业", "", "all", ClipboardList],
  ["等待", "等待", "waiting", Clock3],
  ["就绪", "就绪", "ready", Activity],
  ["已完成", "已完成", "done", CircleCheck],
] as const;
function OpIcon({ kind }: { kind: (typeof kinds)[number] }) {
  const i = kinds.indexOf(kind),
    Icon = [ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CornerUpLeft, Undo2][
      i
    ];
  return (
    <span className={"opicon oi" + i}>
      <Icon size={17} />
    </span>
  );
}
export function Operations() {
  const { t } = useI18n();
  const {
    can,
    creating,
    id,
    filters: { q, filter, kind },
    filter: set,
  } = useWorkspace();
  const state = useView("operations", useMutation(api.operations.list), {
    q,
    kind: (kind as (typeof kinds)[number] | "欠单") || undefined,
    status: (filter as "等待" | "就绪" | "已完成") || undefined,
  });
  const totals = state.data?.stats;
  const stats = (
    <>
      <p className="text-xs text-muted-foreground">
        {t("全仓作业统计 · 筛选仅影响下方列表")}
      </p>
      <MetricTray>
        {!totals && !state.error
          ? metrics.map(([, , key]) => (
              <div key={key}>
                <Skeleton className="h-12 sm:h-[70px]" />
              </div>
            ))
          : metrics.map(([name, value, key, Icon], i) => (
              <Button
                key={key}
                variant="outline"
                className={"metric m" + i}
                aria-pressed={filter === value}
                onClick={() => set({ filter: value })}
              >
                <span>
                  <span>{t(name)}</span>
                  <b>{totals?.[key] ?? "—"}</b>
                </span>
                <span className="tile">
                  <Icon />
                </span>
                <span className="share" aria-hidden="true">
                  {metrics.map(([, , status]) =>
                    status !== "all" &&
                    (key === "all" || key === status) &&
                    totals?.all ? (
                      <span
                        key={status}
                        className={status}
                        style={{
                          width: (totals[status] / totals.all) * 100 + "%",
                        }}
                      />
                    ) : null,
                  )}
                </span>
              </Button>
            ))}
      </MetricTray>
    </>
  );
  return (
    <>
      <Records
        state={state}
        detail
        stats={stats}
        heads={[
          "作业单号",
          "作业类型",
          "来源 → 目标",
          "商品",
          "数量",
          "来源单据",
          "状态",
        ]}
        placeholder={t("搜索作业单号、来源单据或商品")}
        make={can("operations.execute") ? t("新建内部调拨") : undefined}
        all={t("全部状态")}
        options={["等待", "就绪", "已完成"]}
        more={
          <Pick
            label={t("作业类型")}
            v={kind}
            set={(kind) => set({ kind })}
            list={[{ value: "", label: t("全部类型") }, ...kinds, "欠单"]}
          />
        }
        rowKey={(r) => r.pickingId}
        cells={(r) => {
          const line = r.lines[0];
          return [
            r.no,
            <span className="flex gap-2 items-center">
              <OpIcon kind={r.kind} />
              {t(r.kind)}
              {r.relation === "欠单" && (
                <Badge variant="outline">{t("欠单")}</Badge>
              )}
            </span>,
            flow(r.from, r.to),
            productName(line) +
              (r.lineCount > 1
                ? t(" 等 {count} 项", { count: r.lineCount })
                : ""),
            r.lineCount === 1
              ? (r.status === "已完成" ? line.actual : line.demand) +
                " " +
                line.unit
              : t("{count} 行", { count: r.lineCount }),
            r.sourceNo || "—",
            <Status s={r.status} />,
          ];
        }}
      />
      {(creating || id) && <PickingSheet key={id} />}
    </>
  );
}
