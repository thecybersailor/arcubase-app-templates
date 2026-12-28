import { Button } from "./components/ui/button";
import { Badge } from "./components/ui/badge";
import { Label } from "./components/ui/label";
import { SelectField, Choice } from "./components/select-field";
import { Input } from "./components/ui/input";
import { useState } from "react";
import { Plus, ArrowRight } from "lucide-react";
import { add, sub, cmp, sum, mul, div } from "../arcubase/lib/decimal";
import {
  PageHeader,
  Panel,
  PagePanel,
  Table,
  Modal,
  Stats,
  byId,
  date,
  has,
  ops,
  person,
  labels,
  Find,
} from "./ui";
import type { Props, Doc } from "./types";

const itemName = (d: Props["data"], id: string) => {
  const item = byId(d.items, id);
  return item ? item.code + " · " + item.name : "—";
};
const snapshot = (
  w?: Doc<"workOrders">,
): { lines: Doc<"bomLines">[]; baseQty: string; reworkOf?: string } =>
  JSON.parse(w?.bomSnapshot || '{"lines":[],"baseQty":"1"}');
const kinds = { first: "首检", patrol: "巡检", final: "终检" };
const decisions = { rework: "返工", scrap: "报废", concession: "让步接收" };
function Quality({ data: d, run, go, path }: Props) {
  const [open, set] = useState(false),
    [work, select] = useState(""),
    [op, choose] = useState(""),
    [bad, defects] = useState("0"),
    [q, search] = useState("");
  const defectsOnly = path === "/quality/defects";
  const rows = d.inspections
    .filter(
      (r) =>
        (!defectsOnly || r.result === "fail") &&
        (byId(d.workOrders, r.workOrderId)?.no + "" + r.remark).includes(q),
    )
    .sort((a, b) => b.inspectedAt - a.inspectedAt);
  const workOrders = d.workOrders.filter(
    (w) => w.status === "running" || w.status === "finished",
  );
  const allowRework = op && !byId(d.workOrderOperations, op)?.isOutsource;
  const controls = (
    <Find value={q} set={search} hint="搜索工单编号或检验备注" />
  );
  const rework = (r: Doc<"inspections">) =>
    d.workOrders.find(
      (w) =>
        w.parentWorkOrderId === r.workOrderId && snapshot(w).reworkOf === r._id,
    );
  return (
    <div className="stack">
      <PageHeader
        title={defectsOnly ? "不良处理" : "质检记录"}
        actions={
          has(d, "qc") && (
            <Button
              variant="default"
              className="primary"
              onClick={() => {
                select("");
                choose("");
                defects("0");
                set(true);
              }}
            >
              <Plus />
              新增质检
            </Button>
          )
        }
      />
      <Stats
        pairs={[
          ["检验批次", rows.length],
          ["检验数量", sum(rows.map((r) => r.inspectedQty))],
          ["不良数量", sum(rows.map((r) => r.defectQty))],
          ["返工批次", rows.filter((r) => r.disposition === "rework").length],
        ]}
      />
      <Panel>
        <Table
          title={defectsOnly ? "不良处理" : "质检记录"}
          actions={controls}
          rows={rows}
          cols={[
            ["工单编号", (r) => byId(d.workOrders, r.workOrderId)?.no],
            [
              "工序",
              (r) =>
                byId(d.workOrderOperations, r.operationId)?.processName ??
                "整单",
            ],
            ["检验类型", (r) => kinds[r.kind]],
            ["检验数", (r) => r.inspectedQty],
            ["良品", (r) => r.goodQty],
            ["不良品", (r) => r.defectQty],
            [
              "结果",
              (r) => (
                <Badge
                  className={"badge " + (r.result === "pass" ? "green" : "red")}
                >
                  {r.result === "pass" ? "合格" : "不合格"}
                </Badge>
              ),
              (r) => (r.result === "pass" ? "合格" : "不合格"),
            ],
            [
              "处置方式",
              (r) => (r.disposition ? decisions[r.disposition] : "—"),
            ],
            [
              "返工单",
              (r) => {
                const w = rework(r);
                return w ? (
                  <Button
                    variant="outline"
                    className="link"
                    onClick={() => go("/production/work-orders/" + w._id)}
                  >
                    {w.no}
                  </Button>
                ) : (
                  "—"
                );
              },
              (r) => rework(r)?.no ?? "",
            ],
            ["质检员", (r) => person(d, r.inspectorMemberId)],
            ["检验时间", (r) => date(r.inspectedAt)],
            ["备注", (r) => r.remark],
          ]}
        />
      </Panel>
      {open && (
        <Modal title="新增质检" close={() => set(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run("inspect", Object.fromEntries(new FormData(e.currentTarget)))
                .then(() => set(false))
                .catch(() => {});
            }}
          >
            <Label>
              生产工单
              <SelectField
                name="workOrderId"
                required
                value={work}
                onValueChange={(next) => {
                  select(next);
                  choose("");
                }}
              >
                <Choice value="">选择工单</Choice>
                {workOrders.map((w) => (
                  <Choice key={w._id} value={w._id}>
                    {w.no} · {itemName(d, w.itemId)}
                  </Choice>
                ))}
              </SelectField>
            </Label>
            <div className="fields">
              <Label>
                检验工序
                <SelectField
                  name="operationId"
                  value={op}
                  onValueChange={(next) => choose(next)}
                >
                  <Choice value="">整单检验</Choice>
                  {ops(d, work)
                    .filter((o) => o.status !== "locked")
                    .map((o) => (
                      <Choice key={o._id} value={o._id}>
                        {o.seq} · {o.processName}
                      </Choice>
                    ))}
                </SelectField>
              </Label>
              <Label>
                检验类型
                <SelectField name="kind">
                  {Object.entries(kinds).map(([k, t]) => (
                    <Choice value={k} key={k}>
                      {t}
                    </Choice>
                  ))}
                </SelectField>
              </Label>
              <Label>
                良品数量
                <Input
                  name="goodQty"
                  required
                  inputMode="decimal"
                  defaultValue="0"
                />
              </Label>
              <Label>
                不良数量
                <Input
                  name="defectQty"
                  required
                  inputMode="decimal"
                  value={bad}
                  onChange={(e) => defects(e.target.value)}
                />
              </Label>
            </div>
            {+bad > 0 && (
              <>
                <Label>
                  不良处置
                  <SelectField name="disposition" required defaultValue="">
                    <Choice value="">请选择处置方式</Choice>
                    {Object.entries(decisions).map(([k, t]) => (
                      <Choice
                        key={k}
                        value={k}
                        disabled={k === "rework" && !allowRework}
                      >
                        {t}
                      </Choice>
                    ))}
                  </SelectField>
                </Label>
                <small className="muted">
                  选择本厂工序可生成对应的加急返工单。返工完成后沿用原工单的库存记录。
                </small>
              </>
            )}
            <Label>
              检验备注
              <Input
                name="remark"
                placeholder="记录不良原因、实测值或处理要求"
              />
            </Label>
            <Button variant="default" className="primary">
              保存质检记录
            </Button>
          </form>
        </Modal>
      )}
    </div>
  );
}

type OutsourceOrder = Doc<"outsourceOrders">;
const waiting = (r: OutsourceOrder) =>
  sub(sub(r.sentQty, r.receivedQty), r.lossQty);
const remaining = (r: OutsourceOrder) =>
  sub(add(r.planQty, r.lossQty), r.sentQty);
function Outsource({ data: d, run }: Props) {
  const [action, set] = useState(""),
    [row, select] = useState<OutsourceOrder>(),
    [op, choose] = useState("");
  const writable = has(d, "warehouse", "supervisor");
  const open = (command: string, r?: OutsourceOrder) => {
    set(command);
    select(r);
    choose(r?.operationId ?? "");
  };
  const available = d.workOrderOperations.filter(
    (o) =>
      o.isOutsource &&
      o.status === "ready" &&
      byId(d.workOrders, o.workOrderId)?.status === "running" &&
      !d.outsourceOrders.some((r) => r.operationId === o._id),
  );
  const current = byId(d.workOrderOperations, op);
  const w = byId(d.workOrders, current?.workOrderId);
  const { baseQty, lines } = snapshot(w);
  const send = action === "send";
  const states = {
    draft: "待发料",
    sent: "已发料",
    partial: "部分收货",
    done: "已完成",
    cancelled: "已取消",
  };
  const valid = (r: OutsourceOrder) =>
    writable &&
    r.status !== "done" &&
    r.status !== "cancelled" &&
    byId(d.workOrders, r.workOrderId)?.status === "running";
  return (
    <div className="stack">
      <PageHeader
        title="委外"
        actions={
          writable && (
            <Button
              variant="default"
              className="primary"
              onClick={() => open("send")}
            >
              <Plus />
              委外发料
            </Button>
          )
        }
      />
      <Stats
        pairs={[
          ["委外单", d.outsourceOrders.length],
          ["委外在途", sum(d.outsourceOrders.map(waiting))],
          ["累计收货", sum(d.outsourceOrders.map((r) => r.receivedQty))],
          ["累计损耗", sum(d.outsourceOrders.map((r) => r.lossQty))],
        ]}
      />
      <Panel>
        <Table
          title="委外管理"
          rows={[...d.outsourceOrders].sort(
            (a, b) => b._creationTime - a._creationTime,
          )}
          cols={[
            ["委外单号", (r) => r.no],
            ["工单编号", (r) => byId(d.workOrders, r.workOrderId)?.no],
            [
              "委外工序",
              (r) => byId(d.workOrderOperations, r.operationId)?.processName,
            ],
            ["外协厂", (r) => byId(d.partners, r.outsourcerId)?.name],
            ["计划", (r) => r.planQty],
            ["已发料", (r) => r.sentQty],
            ["已收货", (r) => r.receivedQty],
            ["损耗", (r) => r.lossQty],
            ["在途", waiting],
            ["计划收回", (r) => date(r.planReturnDate).slice(0, 10)],
            ["状态", (r) => states[r.status]],
            [
              "操作",
              (r) =>
                valid(r) ? (
                  <div className="toolbar">
                    {+remaining(r) > 0 && (
                      <Button
                        variant="outline"
                        className="link"
                        onClick={() => open("send", r)}
                      >
                        发料
                      </Button>
                    )}
                    {+waiting(r) > 0 && (
                      <Button
                        variant="outline"
                        className="link"
                        onClick={() => open("receive", r)}
                      >
                        收货
                      </Button>
                    )}
                  </div>
                ) : (
                  "—"
                ),
            ],
          ]}
        />
      </Panel>
      {action && (
        <Modal title={send ? "委外发料" : "委外收货"} close={() => set("")}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run(action, {
                ...Object.fromEntries(new FormData(e.currentTarget)),
                outsourceOrderId: row?._id,
                operationId: op,
              })
                .then(() => set(""))
                .catch(() => {});
            }}
          >
            {row ? (
              <strong>
                {row.no} · {byId(d.partners, row.outsourcerId)?.name}
              </strong>
            ) : (
              <>
                <Label>
                  未建委外单的工序
                  <SelectField
                    required
                    value={op}
                    onValueChange={(next) => choose(next)}
                  >
                    <Choice value="">选择执行中工单的委外工序</Choice>
                    {available.map((o) => (
                      <Choice value={o._id} key={o._id}>
                        {byId(d.workOrders, o.workOrderId)?.no} ·{" "}
                        {o.processName}
                      </Choice>
                    ))}
                  </SelectField>
                </Label>
                {!available.length && (
                  <p className="muted">
                    请先下发包含委外工序的工单。已生成委外单的工序可在列表中直接发料。
                  </p>
                )}
                <Label>
                  外协厂
                  <SelectField name="outsourcerId" required>
                    {d.partners
                      .filter((p) => p.kind === "outsourcer")
                      .map((p) => (
                        <Choice value={p._id} key={p._id}>
                          {p.name}
                        </Choice>
                      ))}
                  </SelectField>
                </Label>
              </>
            )}
            {w && current && (
              <div className="mrp-rules">
                {w.no} · {itemName(d, w.itemId)} · {current.processName}
                <br />每 {baseQty} 件产品用料　
                {lines
                  .filter((l) =>
                    l.operationSeq === undefined
                      ? !current.prevOperationId
                      : l.operationSeq === current.seq,
                  )
                  .map(
                    (l) =>
                      itemName(d, l.componentItemId) +
                      " × " +
                      mul(l.qtyPer, add("1", l.scrapRate)),
                  )
                  .join("、") || "无"}
              </div>
            )}
            <Label>
              {send ? "本次发料对应的加工数量" : "收回良品数量"}
              <Input
                key={op}
                name="qty"
                inputMode="decimal"
                required
                defaultValue={
                  row
                    ? send
                      ? remaining(row)
                      : waiting(row)
                    : current?.planQty
                }
              />
            </Label>
            {!send && (
              <Label>
                损耗数量
                <Input
                  name="lossQty"
                  required
                  inputMode="decimal"
                  defaultValue="0"
                />
              </Label>
            )}
            <p className="muted">
              {send
                ? "按工单用料清单从物料默认仓转入外协仓。"
                : "良品和损耗合计不能超过在途数量。收货后自动登记工序良品，损耗可补发。"}
            </p>
            <Button variant="default" disabled={!current} className="primary">
              {send ? "确认发料" : "确认收货"}
            </Button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function InventoryPost({ data: d, go, run }: Props) {
  const [biz, set] = useState("pickOut"),
    [order, choose] = useState(""),
    [manualItem, select] = useState(""),
    [salesLineId, selectSalesLine] = useState(""),
    [warehouse, assign] = useState("");
  const sales = biz === "salesOut";
  const outstanding = sales
    ? d.salesOrderLines.filter((line) => {
        const sale = byId(d.salesOrders, line.salesOrderId);
        return (
          (sale?.status === "confirmed" || sale?.status === "inProduction") &&
          cmp(line.qty, line.deliveredQty) > 0 &&
          byId(d.items, line.itemId)?.active
        );
      })
    : [];
  const salesLine = byId(outstanding, salesLineId);
  const item = sales ? (salesLine?.itemId ?? "") : manualItem;
  const material = ["pickOut", "returnIn", "supplementOut"].includes(biz);
  const work = byId(d.workOrders, order);
  const { lines, baseQty } = snapshot(work);
  const pick = lines.filter((l) => l.issueMethod === "pick");
  const items = d.items.filter(
    (i) =>
      i.active && (!material || pick.some((l) => l.componentItemId === i._id)),
  );
  const current = byId(items, item);
  const wh = warehouse || current?.defaultWarehouseId;
  const b = d.stockBalances.find(
    (b) => b.itemId === item && b.warehouseId === wh,
  );
  const available = b ? sub(b.onHand, b.reserved) : "0";
  const quota = work
    ? sum(
        pick
          .filter((l) => l.componentItemId === item)
          .map((l) =>
            div(
              mul(mul(l.qtyPer, work.planQty), add("1", l.scrapRate)),
              baseQty,
            ),
          ),
      )
    : "0";
  const issued = sum(
    d.stockDocLines
      .filter((l) => l.itemId === item && !!order)
      .map((l) => {
        const doc = byId(d.stockDocs, l.docId);
        return doc && doc.workOrderId === order && doc.status === "posted"
          ? doc.bizType === "returnIn"
            ? sub("0", l.qty)
            : ["pickOut", "supplementOut"].includes(doc.bizType)
              ? l.qty
              : "0"
          : "0";
      }),
  );
  if (!has(d, "warehouse"))
    return <Panel>需要仓管权限才能办理库存过账。</Panel>;
  return (
    <PagePanel title="库存过账">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run("stock", {
            itemId: item,
            warehouseId: wh,
            bizType: biz,
            workOrderId: material ? order : undefined,
            salesOrderLineId: salesLine?._id,
            qty: new FormData(e.currentTarget).get("qty"),
          })
            .then(() => go("/inventory/ledger"))
            .catch(() => {});
        }}
      >
        <div className="tabs">
          {[
            "pickOut",
            "returnIn",
            "supplementOut",
            "purchaseIn",
            "salesOut",
            "otherIn",
            "otherOut",
          ].map((k) => (
            <Button
              variant="outline"
              aria-pressed={k === biz}
              type="button"
              className={k === biz ? "active" : ""}
              key={k}
              onClick={() => {
                set(k);
                selectSalesLine("");
                select("");
                assign("");
              }}
            >
              {labels[k]}
            </Button>
          ))}
        </div>
        {material && (
          <Label>
            执行中工单
            <SelectField
              required
              value={order}
              onValueChange={(next) => {
                choose(next);
                select("");
                assign("");
              }}
            >
              <Choice value="">选择工单</Choice>
              {d.workOrders
                .filter((w) => w.status === "running")
                .map((w) => (
                  <Choice value={w._id} key={w._id}>
                    {w.no} · {itemName(d, w.itemId)} × {w.planQty}
                  </Choice>
                ))}
            </SelectField>
          </Label>
        )}
        {material && work && !pick.length && (
          <p className="muted">
            该工单没有手动领料项，自动扣料将在报工时完成。
          </p>
        )}
        {sales && (
          <Label>
            销售订单明细
            <SelectField
              required
              value={salesLine?._id ?? ""}
              onValueChange={(next) => {
                selectSalesLine(next);
                assign("");
              }}
            >
              <Choice value="">
                {outstanding.length ? "选择待交付明细" : "暂无待交付明细"}
              </Choice>
              {outstanding.map((line) => (
                <Choice key={line._id} value={line._id}>
                  {byId(d.salesOrders, line.salesOrderId)?.no} · 第{" "}
                  {line.position} 行 · {itemName(d, line.itemId)} · 待交付{" "}
                  {sub(line.qty, line.deliveredQty)}
                </Choice>
              ))}
            </SelectField>
          </Label>
        )}
        <div className="fields">
          {sales ? (
            <Label>
              产品 / 物料
              <Input readOnly value={current ? itemName(d, item) : ""} />
            </Label>
          ) : (
            <Label>
              产品 / 物料
              <SelectField
                value={item}
                required
                onValueChange={(next) => {
                  select(next);
                  assign("");
                }}
              >
                <Choice value="">选择物料</Choice>
                {items.map((i) => (
                  <Choice key={i._id} value={i._id}>
                    {itemName(d, i._id)}
                  </Choice>
                ))}
              </SelectField>
            </Label>
          )}
          <Label>
            仓库
            <SelectField
              value={wh ?? ""}
              required
              onValueChange={(next) => assign(next)}
            >
              <Choice value="">选择仓库</Choice>
              {d.warehouses
                .filter((w) => w.kind !== "outsource")
                .map((w) => (
                  <Choice value={w._id} key={w._id}>
                    {w.name}
                  </Choice>
                ))}
            </SelectField>
          </Label>
        </div>
        {current && (
          <div className="mrp-rules">
            可用库存 {available} {current.unit}
            {material && (
              <>
                　·　工单定额 {quota}　·　已领净额 {issued}
              </>
            )}
          </div>
        )}
        <Label>
          本次{labels[biz]}数量
          <Input
            key={biz + item + order + salesLineId}
            required
            inputMode="decimal"
            name="qty"
            defaultValue={
              biz === "returnIn"
                ? issued
                : biz === "pickOut" && cmp(quota, issued) > 0
                  ? sub(quota, issued)
                  : ""
            }
          />
        </Label>
        <div className="toolbar">
          <Button
            variant="default"
            type="submit"
            className="primary"
            disabled={sales && !salesLine}
          >
            确认过账
          </Button>
          <Button
            variant="outline"
            type="button"
            className="link"
            onClick={() => go("/inventory/ledger")}
          >
            查看收发明细
            <ArrowRight />
          </Button>
        </div>
      </form>
    </PagePanel>
  );
}

export default function Secondary(props: Props) {
  if (props.path === "/inventory/post") return <InventoryPost {...props} />;
  if (props.path === "/production/outsource") return <Outsource {...props} />;
  return <Quality {...props} />;
}
