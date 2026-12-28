import { useState } from "react";
import { useMutation } from "arcubase/react";
import { Trash2, Plus } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import { useView, type Data } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { add, mul, money, numeric, positive } from "../lib/decimal.js";
import { precedingDemand } from "../lib/quotation.js";
import { warehouseChoices } from "../pages/Stock.js";
import { Button } from "./ui/button.js";
import {
  Actions,
  Field,
  Num,
  Pick,
  Panel,
  Notice,
  Product,
  Loading,
  status,
  flow,
  productName,
} from "./Records.js";
import { Supply, skuChoices } from "./Supply.js";

type Line = { skuId: Id<"skus">; qty: string; unitPrice: string };
type Draft = {
  partnerId: Id<"partners">;
  warehouseId: Id<"warehouses">;
  lines: Line[];
};

function NewOrder() {
  const { page, request, go } = useWorkspace();
  const pr = page === "purchase";
  const state = useView("options", useMutation(api.options.forForm), {
    kind: pr ? "采购" : "销售",
  });
  const save = useMutation(pr ? api.purchase.save : api.sales.save);
  const [draft, setDraft] = useState<Draft>();
  const options = state.data;
  if (!options) return <Loading state={state} />;
  if (options.missing.length)
    return <Notice>缺少{options.missing.join("、")}，暂时无法保存。</Notice>;
  const newLine = (): Line => ({
    skuId: options.skus[0].skuId,
    qty: "1",
    unitPrice: "",
  });
  const current = draft ?? {
    partnerId: options.partners[0].partnerId,
    warehouseId: options.warehouses[0].warehouseId,
    lines: [newLine()],
  };
  const { partnerId, warehouseId, lines } = current;
  const patch = (change: Partial<Draft>) => setDraft({ ...current, ...change });
  const changeLine = (index: number, change: Partial<Line>) =>
    patch({
      lines: lines.map((l, i) => (i === index ? { ...l, ...change } : l)),
    });
  const prior = precedingDemand(lines);
  const total = lines.reduce((n, l) => add(n, mul(l.qty, l.unitPrice)), "0");
  const submit = () => {
    for (const [i, l] of lines.entries()) {
      if (!positive(l.qty))
        return request.setError("第 " + (i + 1) + " 行数量必须大于零");
      if (!numeric(l.unitPrice))
        return request.setError("第 " + (i + 1) + " 行请填写非负单价");
    }
    request.submit(
      pr ? "purchase.save" : "sales.save",
      (requestId) => save({ ...current, requestId }),
      (r) => go("/" + page + "/" + r.orderId, "已保存 " + r.no),
    );
  };
  const partners = options.partners.map((p) => ({
    value: p.partnerId,
    label: options.partners.some(
      (t) => t.name === p.name && p.partnerId !== t.partnerId,
    )
      ? p.name + " · " + p.partnerId
      : p.name,
  }));
  return (
    <>
      <div className="pair">
        <Field name={pr ? "供应商" : "客户"}>
          <Pick
            v={partnerId}
            set={(v) => patch({ partnerId: v as Id<"partners"> })}
            list={partners}
            label="往来方"
          />
        </Field>
        <Field name={pr ? "收货仓" : "发货仓"}>
          <Pick
            v={warehouseId}
            set={(v) => patch({ warehouseId: v as Id<"warehouses"> })}
            list={warehouseChoices(options.warehouses)}
            label="仓库"
          />
        </Field>
      </div>
      {lines.map((l, i) => {
        const sku = options.skus.find((s) => s.skuId === l.skuId);
        return (
          <section key={i}>
            <div className="between">
              <b>商品行 {i + 1}</b>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={lines.length === 1}
                title="移除商品行"
                onClick={() =>
                  patch({ lines: lines.filter((_, j) => i !== j) })
                }
              >
                <Trash2 />
              </Button>
            </div>
            <Pick
              label="商品规格"
              v={l.skuId}
              list={skuChoices(options)}
              set={(v) => changeLine(i, { skuId: v as Id<"skus"> })}
            />
            <div className="pair">
              <Field name={"数量（" + (sku?.unit ?? "") + "）"}>
                <Num
                  label="数量"
                  v={l.qty}
                  set={(qty) => changeLine(i, { qty })}
                />
              </Field>
              <Field name="单价（元）">
                <Num
                  label="单价"
                  v={l.unitPrice}
                  set={(unitPrice) => changeLine(i, { unitPrice })}
                />
              </Field>
            </div>
            <div className="between">
              {sku && (
                <Supply
                  sku={sku}
                  warehouseId={warehouseId}
                  qty={l.qty}
                  prior={prior[i]}
                />
              )}
              <b>{money(mul(l.qty, l.unitPrice))}</b>
            </div>
          </section>
        );
      })}
      <div className="between">
        <Button
          variant="outline"
          onClick={() => patch({ lines: [...lines, newLine()] })}
        >
          <Plus />
          添加商品行
        </Button>
        <b>合计　{money(total)}</b>
      </div>
      <Actions label={pr ? "保存询价" : "保存报价"} submit={submit} />
    </>
  );
}

type Order = Data<typeof api.purchase.get> | Data<typeof api.sales.get>;
function OrderDetail({ order: o }: { order: Order }) {
  const { page, request, can } = useWorkspace();
  const pr = page === "purchase";
  const purchase = useMutation(api.purchase.confirm);
  const sales = useMutation(api.sales.confirm);
  const approve = useMutation(api.purchase.approve);
  const prior = precedingDemand(o.lines);
  const waiting = o.status === "待审批";
  const confirm = () => {
    const args = { orderId: o.orderId, expectedVersion: o.version };
    const saved = (r: { status: string }) =>
      request.setMessage(
        r.status === "待审批" ? "已送交采购经理" : "订单已生效",
      );
    if (waiting)
      request.submit(
        "purchase.approve",
        (requestId) => approve({ ...args, requestId }),
        saved,
        o.orderId,
      );
    else if ("settingsVersion" in o)
      request.submit(
        "purchase.confirm",
        (requestId) =>
          purchase({ ...args, requestId, settingsVersion: o.settingsVersion }),
        saved,
        o.orderId,
      );
    else
      request.submit(
        "sales.confirm",
        (requestId) => sales({ ...args, requestId }),
        saved,
        o.orderId,
      );
  };
  const actionable = waiting
    ? "canApprove" in o && o.canApprove && can("purchase.approve")
    : o.status !== "已确认" && can(page + ".write");
  return (
    <>
      <div className="between">
        {status(o.status)}
        <b>
          {o.partner}　·　{o.warehouse}
        </b>
      </div>
      {o.lines.map((l, i) => (
        <section key={l.orderLineId}>
          <div className="between">
            <Product sku={l} />
            <b>{money(l.amount)}</b>
          </div>
          <div className="between">
            <span>
              {l.qty} {l.unit} × {money(l.unitPrice)}
            </span>
            <b>
              {l.kind === "service"
                ? "无需收发"
                : (pr ? "净已收 " : "净已发 ") + l.net + " " + l.unit}
            </b>
          </div>
          {o.status === "报价" && (
            <Supply
              sku={l}
              warehouseId={o.warehouseId}
              qty={l.qty}
              prior={prior[i]}
            />
          )}
        </section>
      ))}
      <div className="between">
        <span>
          {"threshold" in o ? "审批阈值 " + money(o.threshold) : "订单金额"}
        </span>
        <b className="text-lg">{money(o.total)}</b>
      </div>
      {waiting && (
        <Notice kind="warn">等待采购经理审批，尚未生成收货单。</Notice>
      )}
      {o.pickings.length > 0 && (
        <>
          <h3>关联作业</h3>
          {o.pickings.map((t) => (
            <section key={t.pickingId}>
              <div className="between">
                <b>
                  {t.no} · {t.relation === "欠单" ? "欠单 · " : ""}
                  {t.kind}
                </b>
                {status(t.status)}
              </div>
              {flow(t.from, t.to)}
              {t.lines.map((l, i) => (
                <div key={i}>
                  {productName(l)}　
                  {t.status === "已完成"
                    ? "完成 " + l.actual
                    : "预占 " + l.reserved + " / " + l.demand}{" "}
                  {l.unit}
                </div>
              ))}
            </section>
          ))}
        </>
      )}
      {actionable && (
        <Actions
          label={!pr ? "确认销售" : waiting ? "审批通过" : "确认采购"}
          submit={confirm}
        />
      )}
    </>
  );
}

export function OrderSheet() {
  const { id, page } = useWorkspace();
  const pr = page === "purchase";
  const args = id ? { orderId: id as Id<"orders"> } : null;
  const purchase = useView(
    "purchase",
    useMutation(api.purchase.get),
    pr ? args : null,
  );
  const sales = useView("sales", useMutation(api.sales.get), pr ? null : args);
  const state = pr ? purchase : sales;
  return (
    <Panel
      title={id ? state.data?.no || "订单详情" : pr ? "新建询价" : "新建报价"}
    >
      {!id ? (
        <NewOrder />
      ) : state.data ? (
        <OrderDetail order={state.data} />
      ) : (
        <Loading state={state} detail />
      )}
    </Panel>
  );
}
