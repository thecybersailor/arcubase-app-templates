import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { useView, type Data, type ReadState } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { money } from "../lib/decimal.js";
import { Records, status } from "../components/Records.js";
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
  const { page, can, creating, id } = useWorkspace();
  const pr = page === "purchase";
  return (
    <>
      <Records
        state={state}
        detail
        heads={[
          "订单编号",
          pr ? "供应商" : "客户",
          "仓库",
          "订单金额",
          pr ? "净已收 / 订购" : "净已发 / 订购",
          "状态",
        ]}
        placeholder="搜索订单、往来方或商品"
        make={can(page + ".write") ? (pr ? "新建询价" : "新建报价") : undefined}
        all="全部状态"
        options={pr ? ["询价", "待审批", "已确认"] : ["报价", "已确认"]}
        rowKey={(r) => r.orderId}
        cells={(r) => [
          r.no,
          r.partner,
          r.warehouse,
          money(r.total),
          r.lines.map((l) => (
            <div key={l.orderLineId}>
              {l.kind === "service"
                ? "无需收发"
                : l.net + " / " + l.qty + " " + l.unit}
            </div>
          )),
          status(r.status),
        ]}
      />
      {(creating || id) && <OrderSheet key={id} />}
    </>
  );
}
