import { Skeleton } from "../components/ui/skeleton.js";
import { useI18n } from "../i18n.js";
import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { useView, type Data, type ReadState } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { ChartColumn, Wallet } from "lucide-react";
import { add, money } from "../lib/decimal.js";
import { Records, Status } from "../components/Records.js";
import { OrderSheet } from "../components/OrderSheet.js";

export function Purchase() {
  const {
    filters: { q, filter },
  } = useWorkspace();
  const state = useView("purchase", useMutation(api.purchase.list), {
    q,
    status: (filter as "询价" | "待审批" | "已确认") || undefined,
  });
  return <Orders state={state} />;
}
export function Orders({
  state,
}: {
  state: ReadState<Data<typeof api.purchase.list>>;
}) {
  const { t, locale } = useI18n();
  const { page, can, creating, id } = useWorkspace();
  const pr = page === "purchase";
  const statuses = pr ? ["询价", "待审批", "已确认"] : ["报价", "已确认"];
  const { rows = [], total = 0 } = state.data ?? {};
  const amount = rows.reduce((acc, row) => add(acc, row.total), "0");
  const segments = statuses.map((status) => ({
    status,
    count: rows.filter((row) => row.status === status).length,
    color:
      status === "已确认"
        ? "bg-emerald-600"
        : status === "待审批"
          ? "bg-orange-500"
          : "bg-blue-500",
  }));
  return (
    <>
      <Records
        state={state}
        detail
        stats={
          !state.data && !state.error ? (
            <div
              className="grid gap-3 sm:grid-cols-[1fr_1.6fr]"
              aria-busy="true"
            >
              <Skeleton className="h-28" />
              <Skeleton className="hidden h-28 sm:block" />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
              <div className="rounded-xl border p-3 sm:p-4">
                <div className="flex items-center gap-2 text-sm">
                  <Wallet size={16} className="text-orange-600" />
                  {t("订单金额合计")}
                </div>
                <strong className="mt-2 block text-xl tracking-tight wrap-anywhere lg:text-[26px]">
                  {state.data ? money(amount, locale) : "—"}
                </strong>
                <p className="mt-1 text-xs text-muted-foreground">
                  {state.data && t("{count} 笔订单", { count: total })}
                </p>
              </div>
              <div className="hidden rounded-xl border p-4 sm:block">
                <div className="flex items-center gap-2 text-sm">
                  <ChartColumn size={16} className="text-teal-600" />
                  {t("订单状态分布")}
                </div>
                <div
                  className="my-4 flex h-3 overflow-hidden rounded-sm bg-muted"
                  aria-hidden="true"
                >
                  {segments.map(({ color, count, status }) => (
                    <span
                      key={status}
                      className={color}
                      style={{ width: total ? (count / total) * 100 + "%" : 0 }}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {segments.map(({ color, count, status }) => (
                    <span key={status} className="flex items-center gap-1.5">
                      <span className={"size-2 rounded-full " + color} />
                      {t(status)} {state.data ? count : "—"}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )
        }
        heads={[
          "订单编号",
          pr ? t("供应商") : t("客户"),
          "仓库",
          "订单金额",
          pr ? t("净已收 / 订购") : t("净已发 / 订购"),
          "状态",
        ]}
        placeholder={t("搜索订单、往来方或商品")}
        make={
          can(page + ".write")
            ? pr
              ? t("新建询价")
              : t("新建报价")
            : undefined
        }
        all={t("全部状态")}
        options={statuses}
        rowKey={(r) => r.orderId}
        cells={(r) => [
          r.no,
          r.partner,
          r.warehouse,
          <strong className="text-foreground">{money(r.total, locale)}</strong>,
          r.lines.map((l) => (
            <div key={l.orderLineId}>
              {l.kind === "service"
                ? t("无需收发")
                : l.net + " / " + l.qty + " " + l.unit}
            </div>
          )),
          <Status s={r.status} />,
        ]}
      />
      {(creating || id) && <OrderSheet key={id} />}
    </>
  );
}
