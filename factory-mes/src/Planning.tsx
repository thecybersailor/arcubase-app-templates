import { Button } from "./components/ui/button";
import { Badge } from "./components/ui/badge";
import { Label } from "./components/ui/label";
import { SelectField, Choice } from "./components/select-field";
import { DateField } from "./components/date-field";
import { Input } from "./components/ui/input";
import { Checkbox } from "./components/ui/checkbox";
import { useState, type DragEvent, Fragment } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Calculator,
  GripVertical,
} from "lucide-react";
import type { Props, Doc, Snapshot } from "./types";
import {
  PagePanel,
  Toolbar,
  Table,
  Modal,
  Find,
  has,
  byId,
  date,
  day,
  time,
  person,
  type Operation,
} from "./ui";
import { overdue, place } from "../arcubase/lib/planning-engine";
import { add, sub, cmp, sum } from "../arcubase/lib/decimal";
import "./planning.css";

const DAY = 86400000;
const kind = {
  production: "生产计划",
  purchase: "采购计划",
  outsource: "委外计划",
};
const label = (d: Snapshot, key: string) => {
  const i = byId(d.items, key);
  return i ? i.code + " · " + i.name : "—";
};
const source = (d: Snapshot, key?: string) =>
  byId(d.salesOrders, byId(d.salesOrderLines, key)?.salesOrderId);
const supplyName = (d: Snapshot, key?: string) =>
  byId(d.partners, key)?.name ?? "—";
const initialLine = () => ({ itemId: "", qty: "" });
function Sales({ data: d, run, go }: Props) {
  const [open, set] = useState(false),
    [word, search] = useState(""),
    [lines, setLines] = useState([initialLine()]);
  const rows = d.salesOrderLines
    .map((l) => ({ ...l, order: byId(d.salesOrders, l.salesOrderId)! }))
    .filter(
      (r) =>
        r.order &&
        (
          r.order.no +
          supplyName(d, r.order.customerId) +
          label(d, r.itemId)
        ).includes(word),
    )
    .sort((a, b) => b.order.orderDate - a.order.orderDate);
  const status = {
    draft: "草稿",
    confirmed: "已确认",
    inProduction: "生产中",
    done: "已完成",
    cancelled: "已取消",
  };
  return (
    <PagePanel
      title="销售订单"
      actions={
        <>
          {has(d, "sales", "planner") && (
            <Button
              variant="default"
              className="primary"
              onClick={() => {
                setLines([initialLine()]);
                set(true);
              }}
            >
              <Plus />
              新建销售订单
            </Button>
          )}
          {has(d, "planner") && (
            <Button variant="outline" onClick={() => go("/production/mrp")}>
              <Calculator />
              需求计算
            </Button>
          )}
        </>
      }
    >
      <Table
        title="销售订单"
        rows={rows}
        actions={
          <>
            <Find value={word} set={search} hint="搜索单号、客户或产品" />
          </>
        }
        cols={[
          ["订单编号", (r) => r.order.no],
          ["客户", (r) => supplyName(d, r.order.customerId)],
          ["产品", (r) => label(d, r.itemId)],
          ["订单数量", (r) => r.qty],
          ["已交付", (r) => r.deliveredQty],
          ["优先级", (r) => r.order.priority],
          ["交货日期", (r) => date(r.dueDate).slice(0, 10)],
          [
            "状态",
            (r) => (
              <Badge className="badge green">{status[r.order.status]}</Badge>
            ),
            (r) => status[r.order.status],
          ],
          ["订单时间", (r) => date(r.order.orderDate)],
        ]}
      />
      {open && (
        <Modal title="新建销售订单" close={() => set(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              run("sale", {
                customerId: form.get("customerId"),
                priority: Number(form.get("priority")),
                dueDate: time(String(form.get("dueDate"))),
                lines,
              })
                .then(() => set(false))
                .catch(() => {});
            }}
          >
            <Label>
              客户
              <SelectField name="customerId" required>
                {d.partners
                  .filter((p) => p.kind === "customer")
                  .map((p) => (
                    <Choice key={p._id} value={p._id}>
                      {p.name}
                    </Choice>
                  ))}
              </SelectField>
            </Label>
            <div className="fields">
              <Label>
                交货日期
                <DateField
                  name="dueDate"
                  type="date"
                  required
                  defaultValue={day(Date.now() + DAY * 7)}
                />
              </Label>
              <Label>
                优先级（10 最高）
                <Input
                  name="priority"
                  type="number"
                  min="1"
                  max="10"
                  required
                  defaultValue="5"
                />
              </Label>
            </div>
            {lines.map((l, i) => (
              <div className="toolbar" key={i}>
                <Label>
                  产品
                  <SelectField
                    required
                    value={l.itemId}
                    onValueChange={(next) =>
                      setLines(
                        lines.map((v, k) =>
                          i === k ? { ...v, itemId: next } : v,
                        ),
                      )
                    }
                  >
                    <Choice value="">请选择产品</Choice>
                    {d.items
                      .filter((v) => v.active)
                      .map((v) => (
                        <Choice value={v._id} key={v._id}>
                          {label(d, v._id)}
                        </Choice>
                      ))}
                  </SelectField>
                </Label>
                <Label>
                  订单数量
                  <Input
                    required
                    inputMode="decimal"
                    value={l.qty}
                    onChange={(e) =>
                      setLines(
                        lines.map((v, k) =>
                          i === k ? { ...v, qty: e.target.value } : v,
                        ),
                      )
                    }
                  />
                </Label>
                {lines.length > 1 && (
                  <Button
                    variant="outline"
                    type="button"
                    className="link"
                    onClick={() => setLines(lines.filter((_, k) => k !== i))}
                  >
                    移除
                  </Button>
                )}
              </div>
            ))}
            <div className="toolbar apart">
              <Button
                variant="outline"
                type="button"
                onClick={() => setLines([...lines, initialLine()])}
              >
                <Plus />
                添加产品
              </Button>
              <Button variant="default" className="primary">
                保存订单
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </PagePanel>
  );
}

function Purchases({ data: d, run }: Props) {
  const [line, set] = useState<Doc<"purchaseOrderLines">>();
  const rows = d.purchaseOrderLines
    .map((l) => ({ ...l, order: byId(d.purchaseOrders, l.purchaseOrderId)! }))
    .filter((r) => r.order)
    .sort((a, b) => b.order.no.localeCompare(a.order.no));
  const states = {
    open: "待收货",
    partial: "部分收货",
    received: "已收货",
    cancelled: "已取消",
  };
  return (
    <PagePanel title="采购订单">
      <Table
        title="采购订单"
        rows={rows}
        cols={[
          ["采购单号", (r) => r.order.no],
          ["供应商", (r) => supplyName(d, r.order.supplierId)],
          ["产品", (r) => label(d, r.itemId)],
          ["采购数量", (r) => r.qty],
          ["已收货", (r) => r.receivedQty],
          ["待收货", (r) => sub(r.qty, r.receivedQty)],
          ["预计到货", (r) => date(r.order.expectedDate).slice(0, 10)],
          ["状态", (r) => states[r.order.status]],
          [
            "操作",
            (r) =>
              has(d, "warehouse") &&
              ["open", "partial"].includes(r.order.status) ? (
                <Button
                  variant="outline"
                  className="link"
                  onClick={() => set(r)}
                >
                  收货入库
                </Button>
              ) : (
                "—"
              ),
          ],
        ]}
      />
      {line && (
        <Modal title="采购收货" close={() => set(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run("receivePurchase", {
                purchaseOrderLineId: line._id,
                qty: new FormData(e.currentTarget).get("qty"),
              })
                .then(() => set(undefined))
                .catch(() => {});
            }}
          >
            <strong>{label(d, line.itemId)}</strong>
            <span>
              收货仓库 ·{" "}
              {byId(
                d.warehouses,
                byId(d.items, line.itemId)?.defaultWarehouseId,
              )?.name ?? "未配置"}
            </span>
            <Label>
              本次收货数量
              <Input
                required
                name="qty"
                inputMode="decimal"
                defaultValue={sub(line.qty, line.receivedQty)}
              />
            </Label>
            <Button variant="default" className="primary">
              确认入库
            </Button>
          </form>
        </Modal>
      )}
    </PagePanel>
  );
}

function Forecast({ data: d }: { data: Snapshot }) {
  const [key, select] = useState<string>(d.items[0]?._id ?? ""),
    [length, set] = useState(7);
  let balance = sum(
    d.stockBalances
      .filter(
        (r) =>
          r.itemId === key &&
          byId(d.warehouses, r.warehouseId)?.kind !== "outsource",
      )
      .map((r) => sub(r.onHand, r.reserved)),
  );
  const rows = Array.from({ length }, (_, i) => {
    const when = day(Date.now() + i * DAY);
    const matches = (t?: number) =>
      i === 0 ? day(t) <= when : day(t) === when;
    const need = sum(
      d.salesOrderLines
        .filter(
          (l) =>
            l.itemId === key &&
            matches(l.dueDate) &&
            ["confirmed", "inProduction"].includes(
              source(d, l._id)?.status ?? "",
            ),
        )
        .map((l) => sub(l.qty, l.deliveredQty)),
    );
    const purchase = sum(
      d.purchaseOrderLines
        .filter((l) => {
          const o = byId(d.purchaseOrders, l.purchaseOrderId);
          return (
            o &&
            l.itemId === key &&
            matches(o.expectedDate) &&
            ["open", "partial"].includes(o.status)
          );
        })
        .map((l) => sub(l.qty, l.receivedQty)),
    );
    const wip = sum(
      d.workOrders
        .filter(
          (w) =>
            w.itemId === key &&
            !JSON.parse(w.bomSnapshot || "{}").reworkOf &&
            matches(w.planEnd) &&
            ["running", "notStarted"].includes(w.status),
        )
        .map((w) => sub(w.planQty, w.finishedQty)),
    );
    const opening = balance;
    balance = sub(add(opening, add(purchase, wip)), need);
    return { _id: when, opening, need, purchase, wip, balance };
  });
  return (
    <Table
      title="供需汇总"
      rows={rows}
      actions={
        <>
          <SelectField
            aria-label="供需物料"
            value={key}
            onValueChange={(next) => select(next)}
          >
            {d.items.map((i) => (
              <Choice value={i._id} key={i._id}>
                {label(d, i._id)}
              </Choice>
            ))}
          </SelectField>
          <SelectField
            aria-label="预测天数"
            value={length}
            onValueChange={(next) => set(+next)}
          >
            {Array.from({ length: 30 }, (_, i) => (
              <Choice key={i} value={i + 1}>
                {i + 1} 天
              </Choice>
            ))}
          </SelectField>
          <span className="muted">首日含逾期及未排期单据</span>
        </>
      }
      cols={[
        ["日期", (r) => r._id],
        ["期初可用", (r) => r.opening],
        ["销售待发", (r) => r.need],
        ["采购待收", (r) => r.purchase],
        ["预计完工", (r) => r.wip],
        [
          "预计结存",
          (r) => (
            <b className={cmp(r.balance, "0") < 0 ? "danger" : ""}>
              {r.balance}
            </b>
          ),
          (r) => r.balance,
        ],
      ]}
    />
  );
}
function Mrp({ data: d, run, go }: Props) {
  const [open, set] = useState(false),
    [chosen, choose] = useState<string[]>([]),
    [only, filter] = useState(false),
    [tab, show] = useState("计算过程"),
    [key, select] = useState<string>("");
  const runs = [...d.mrpRuns].sort((a, b) => b.createdAt - a.createdAt);
  const active = byId(runs, key) ?? runs[0];
  const lines = d.mrpLines
    .filter(
      (l) => l.runId === active?._id && (!only || cmp(l.shortageQty, "0") > 0),
    )
    .sort((a, b) => a.position - b.position);
  const docs = d.salesOrderLines
    .filter((l) =>
      open
        ? ["confirmed", "inProduction"].includes(
            source(d, l._id)?.status ?? "",
          ) && cmp(l.qty, l.deliveredQty) > 0
        : active?.salesOrderLineIds.includes(l._id),
    )
    .sort(
      (a, b) =>
        (source(d, b._id)?.orderDate ?? 0) - (source(d, a._id)?.orderDate ?? 0),
    );
  const docList = (
    <Table
      title="计算单据"
      rows={docs}
      select={open ? choose : undefined}
      chosen={chosen}
      cols={[
        ["销售单号", (r) => source(d, r._id)?.no],
        ["产品", (r) => label(d, r.itemId)],
        ["交期", (r) => date(r.dueDate).slice(0, 10)],
        ["待交付", (r) => sub(r.qty, r.deliveredQty)],
        ["优先级", (r) => source(d, r._id)?.priority],
      ]}
    />
  );
  const rules = JSON.parse(active?.ruleSnapshot || "{}");
  const plans = (k: string) => {
    sessionStorage.setItem("mes.plans", JSON.stringify([active?._id, k]));
    go("/production/plans");
  };
  return (
    <PagePanel
      title="需求计算"
      actions={
        has(d, "planner") && (
          <Button
            variant="default"
            className="primary"
            onClick={() => {
              set(true);
              choose([]);
            }}
          >
            <Calculator />
            发起需求计算
          </Button>
        )
      }
    >
      <Toolbar className="apart">
        <div className="toolbar">
          {!!runs.length && (
            <SelectField
              aria-label="需求计算记录"
              value={active?._id}
              onValueChange={(next) => select(next)}
            >
              {runs.map((r) => (
                <Choice key={r._id} value={r._id}>
                  {r.no}
                </Choice>
              ))}
            </SelectField>
          )}
        </div>
        {active && (
          <div className="toolbar">
            <Button variant="outline" onClick={() => plans("purchase")}>
              查看采购计划
            </Button>
            <Button variant="outline" onClick={() => plans("production")}>
              查看生产计划
            </Button>
            <Button variant="outline" onClick={() => plans("outsource")}>
              查看委外计划
            </Button>
          </div>
        )}
      </Toolbar>
      {active && (
        <>
          <div className="toolbar">
            <h2>{active.no}</h2>
            <span className="muted">
              {person(d, active.createdBy)} · {date(active.createdAt)}
            </span>
          </div>
          <div className="mrp-rules">
            <strong>需求计算规则</strong>
            　按优先级和交期分配库存，逐级展开自制件物料清单，缺料后生成计划，手动确认下发。
            <br />
            预计可用库存 ＝ 期初可用量 ＋ 待下发计划
            {rules.inTransit !== false && " ＋ 采购在途"}
            {rules.inProcess !== false && " ＋ 生产在制"} − 其他销售待发 −
            计划及生产待领{rules.safety !== false && " − 安全库存"}
          </div>
        </>
      )}
      <div className="tabs">
        {["计算单据", "计算过程", "供需工作台"].map((t) => (
          <Button
            variant="outline"
            aria-pressed={tab === t}
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => show(t)}
          >
            {t}
          </Button>
        ))}
      </div>
      {tab === "供需工作台" ? (
        <Forecast data={d} />
      ) : tab === "计算单据" ? (
        !open && docList
      ) : (
        <Table
          rows={lines}
          title="需求计算过程"
          actions={
            <Label className="inline-check">
              <Checkbox
                checked={only}
                onCheckedChange={(next) => filter(next === true)}
              />
              仅展示缺料项
            </Label>
          }
          cols={[
            ["BOM 层级", (l) => l.level],
            ["产品编号", (l) => byId(d.items, l.itemId)?.code],
            ["产品名称", (l) => byId(d.items, l.itemId)?.name],
            [
              "来源单据",
              (l) => (
                <Button
                  variant="outline"
                  className="link"
                  onClick={() => show("计算单据")}
                >
                  {source(d, l.sourceLineId)?.no}
                </Button>
              ),
              (l) => source(d, l.sourceLineId)?.no ?? "",
            ],
            ["层级编号", (l) => l.levelCode],
            ["毛需求", (l) => l.grossQty],
            [
              "分配后可用量",
              (l) => sub(l.projectedAvailable, l.allocatedAvailable),
            ],
            [
              "缺料数（净）",
              (l) => (
                <b className={cmp(l.shortageQty, "0") > 0 ? "danger" : ""}>
                  {l.shortageQty}
                </b>
              ),
              (l) => l.shortageQty,
            ],
            ["预计可用库存", (l) => l.projectedAvailable],
            ["现有库存", (l) => l.onHand],
            ["安全库存", (l) => l.safetyStock],
            ["计划新增", (l) => l.plannedAdd],
          ]}
        />
      )}
      {open && (
        <Modal title="发起需求计算" close={() => set(false)}>
          <div className="stack">
            {docList}
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                run("mrp", {
                  salesOrderLineIds: chosen,
                  inTransit: f.has("inTransit"),
                  inProcess: f.has("inProcess"),
                  safety: f.has("safety"),
                })
                  .then((result) => {
                    select(result.id ?? "");
                    set(false);
                    show("计算过程");
                    filter(false);
                  })
                  .catch(() => {});
              }}
            >
              <div className="toolbar">
                {[
                  ["inTransit", "采购在途"],
                  ["inProcess", "生产在制"],
                  ["safety", "安全库存"],
                ].map(([k, t]) => (
                  <Label key={k} className="inline-check">
                    <Checkbox name={k} defaultChecked />
                    {t}
                  </Label>
                ))}
              </div>
              <p className="muted">重新计算会替换所选明细尚未下发的计划。</p>
              <Button
                variant="default"
                className="primary"
                disabled={!chosen.length}
              >
                开始计算（{chosen.length}）
              </Button>
            </form>
          </div>
        </Modal>
      )}
    </PagePanel>
  );
}

function Plans({ data: d, run, go }: Props) {
  const [seed] = useState(() =>
    JSON.parse(sessionStorage.getItem("mes.plans") ?? '["","production"]'),
  );
  const [tab, show] = useState<string>(seed[1]),
    [key, select] = useState<string>(seed[0] ?? ""),
    [selection, choose] = useState<string[]>([]),
    [review, set] = useState<Doc<"planOrders">[]>([]);
  const current = review[0];
  const rows = d.planOrders
    .filter((p) => p.kind === tab && (!key || p.runId === key))
    .sort((a, b) => b._creationTime - a._creationTime);
  const chosen = rows.filter(
    (p) => p.status === "pending" && selection.includes(p._id),
  );
  const states = {
    pending: "待审批",
    released: "已下发",
    cancelled: "已取消",
    approved: "已审批",
    approving: "审批中",
  };
  return (
    <PagePanel
      title="生产计划"
      actions={
        !!chosen.length && (
          <Button
            variant="default"
            className="primary"
            onClick={() => set(chosen)}
          >
            批量确认并下发（{chosen.length}）
          </Button>
        )
      }
    >
      <div className="tabs">
        {Object.entries(kind).map(([k, t]) => (
          <Button
            variant="outline"
            aria-pressed={tab === k}
            key={k}
            className={tab === k ? "active" : ""}
            onClick={() => {
              show(k);
              choose([]);
            }}
          >
            {t}
          </Button>
        ))}
      </div>
      <Table
        title="计划单"
        rows={rows}
        chosen={chosen.map((s) => s._id)}
        select={has(d, "planner") ? choose : undefined}
        actions={
          <>
            <SelectField
              aria-label="按计算单筛选"
              value={key}
              onValueChange={(next) => {
                select(next);
                choose([]);
              }}
            >
              <Choice value="">全部计算单</Choice>
              {d.mrpRuns.map((r) => (
                <Choice key={r._id} value={r._id}>
                  {r.no}
                </Choice>
              ))}
            </SelectField>
          </>
        }
        cols={[
          ["计算单号", (r) => byId(d.mrpRuns, r.runId)?.no],
          [
            "销售单号",
            (r) => source(d, byId(d.mrpLines, r.mrpLineId)?.sourceLineId)?.no,
          ],
          ["产品", (r) => label(d, r.itemId)],
          ["计划数量", (r) => r.qty],
          ["需求日期", (r) => date(r.needDate).slice(0, 10)],
          [
            "状态",
            (r) => (
              <Badge
                className={
                  "badge " +
                  (r.status === "pending"
                    ? "orange"
                    : r.status === "released"
                      ? "green"
                      : "")
                }
              >
                {states[r.status]}
              </Badge>
            ),
            (r) => states[r.status],
          ],
          [
            "操作",
            (r) =>
              r.status === "pending" && has(d, "planner") ? (
                <Button
                  variant="outline"
                  className="link"
                  onClick={() => set([r])}
                >
                  确认并下发
                </Button>
              ) : r.releasedDocId ? (
                <Button
                  variant="outline"
                  className="link"
                  onClick={() =>
                    go(
                      r.kind === "purchase"
                        ? "/purchase/orders"
                        : r.kind === "production"
                          ? "/production/work-orders/" + r.releasedDocId
                          : "/production/outsource",
                    )
                  }
                >
                  {r.kind === "purchase"
                    ? byId(d.purchaseOrders, r.releasedDocId)?.no
                    : r.kind === "production"
                      ? byId(d.workOrders, r.releasedDocId)?.no
                      : byId(d.outsourceOrders, r.releasedDocId)?.no}
                </Button>
              ) : (
                "—"
              ),
          ],
        ]}
      />
      {current && (
        <Modal title="确认并下发" close={() => set([])}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run("releasePlan", {
                ...(review.length === 1
                  ? { planOrderId: current._id }
                  : { planOrderIds: review.map((r) => r._id) }),
                supplierId: new FormData(e.currentTarget).get("supplierId"),
              })
                .then(() => {
                  set([]);
                  choose([]);
                })
                .catch(() => {});
            }}
          >
            {review.map((r) => (
              <div key={r._id} className="toolbar apart">
                <strong>
                  {label(d, r.itemId)}　× {r.qty}
                </strong>
                <small>需求日期 {date(r.needDate).slice(0, 10)}</small>
              </div>
            ))}
            <p>
              确认即完成计划审批并生成
              {current.kind === "production"
                ? "待下发的生产工单"
                : current.kind === "purchase"
                  ? "采购订单"
                  : "委外工单和委外单"}
              。
            </p>
            {current.kind !== "production" && (
              <Label>
                {current.kind === "purchase" ? "供应商" : "外协厂"}
                <SelectField name="supplierId" required>
                  {d.partners
                    .filter(
                      (p) =>
                        p.kind ===
                        (current.kind === "purchase"
                          ? "supplier"
                          : "outsourcer"),
                    )
                    .map((p) => (
                      <Choice key={p._id} value={p._id}>
                        {p.name}
                      </Choice>
                    ))}
                </SelectField>
              </Label>
            )}
            <Button variant="default" className="primary">
              确认下发
            </Button>
          </form>
        </Modal>
      )}
    </PagePanel>
  );
}

function Schedule({ data: d, run }: Props) {
  const [start, set] = useState(day()),
    [item, choose] = useState<Operation>(),
    [line, assign] = useState(""),
    [from, begin] = useState(""),
    [to, end] = useState(""),
    [rush, insert] = useState(false);
  const [drag, setDrag] = useState<Operation>(),
    [preview, position] = useState<{ line: string; start: number }>();
  const [mode, group] = useState("设备"),
    [days, zoom] = useState(4);
  const first = time(start)!,
    span = days * DAY,
    last = first + span,
    now = Date.now(),
    allowed = has(d, "planner");
  const order = (op: Operation) => byId(d.workOrders, op.workOrderId)!;
  const all = d.workOrderOperations.filter(
    (o) => order(o) && order(o).status !== "cancelled",
  );
  const movable = (o: Operation) =>
    allowed && (o.status === "ready" || o.status === "locked");
  const pool = all
    .filter(
      (o) =>
        (o.status === "ready" || o.status === "locked") &&
        (!o.lineId || !o.planStart || !o.planEnd),
    )
    .sort((a, b) => order(b).priority - order(a).priority);
  const grid = all.filter(
    (o) =>
      o.lineId &&
      o.planStart &&
      o.planEnd &&
      o.planEnd > first &&
      o.planStart < last,
  );
  const rows =
    mode === "设备"
      ? d.lines.map((l) => ({
          key: l._id,
          name: l.name,
          ops: grid.filter((o) => o.lineId === l._id),
        }))
      : mode === "工单"
        ? d.workOrders
            .map((w) => ({
              key: w._id,
              name: w.no,
              ops: grid.filter((o) => o.workOrderId === w._id),
            }))
            .filter((r) => r.ops.length)
        : mode === "工序"
          ? d.processes
              .map((p) => ({
                key: p._id,
                name: p.name,
                ops: grid.filter((o) => o.processId === p._id),
              }))
              .filter((r) => r.ops.length)
          : d.members
              .map((m) => ({
                key: m.id,
                name: m.name,
                ops: grid.filter((o) => o.assigneeMemberIds.includes(m.id)),
              }))
              .filter((r) => r.ops.length);
  const title = (o: Operation) =>
    order(o).no + "-" + o.seq + " · " + o.processName;
  const duration = (o: Operation) =>
    o.planEnd && o.planStart
      ? o.planEnd - o.planStart
      : Math.max(
          1,
          Math.ceil(
            +o.planQty *
              Number(
                d.routingSteps.find(
                  (s) => s.routingId === order(o).routingId && s.seq === o.seq,
                )?.stdMinutesPerUnit ?? 1,
              ),
          ),
        ) * 60000;
  const pct = (n: number) => (n / span) * 100 + "%";
  function open(
    o: Operation,
    l = o.lineId as string,
    t = o.planStart ??
      Math.max(first + 8 * 3600000, Math.ceil(now / 3600000) * 3600000),
  ) {
    choose(o);
    assign(l || d.lines[0]?._id || "");
    begin(date(t).replace(" ", "T"));
    end(date(t + duration(o)).replace(" ", "T"));
    insert(false);
  }
  const slot = (e: DragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return (
      first +
      Math.floor(((e.clientX - rect.left) / rect.width) * 48 * days) * 1800000
    );
  };
  let blocked = "",
    moved: string[] = [];
  if (item && line && from && to) {
    try {
      const others = all
        .filter((o) => o.lineId === line && o.planStart && o.planEnd)
        .map((o) => ({
          id: o._id,
          start: o.planStart!,
          end: o.planEnd!,
          priority: order(o).priority,
          fixed: !movable(o),
        }));
      moved = place(
        others,
        {
          id: item._id,
          start: time(from)!,
          end: time(to)!,
          priority: order(item).priority,
        },
        rush,
      ).map((s) => title(byId(all, s.id)!));
    } catch (e) {
      blocked = (e as Error).message;
    }
  }
  return (
    <PagePanel title="排产">
      <Toolbar className="apart">
        <div className="toolbar">
          <Button
            variant="outline"
            aria-label="上一时段"
            onClick={() => set(day(first - span))}
          >
            <ChevronLeft />
          </Button>
          <DateField
            aria-label="排产开始日期"
            type="date"
            value={start}
            onValueChange={(next) => set(next || day())}
          />
          <Button
            variant="outline"
            aria-label="下一时段"
            onClick={() => set(day(last))}
          >
            <ChevronRight />
          </Button>
          <Button variant="outline" onClick={() => set(day())}>
            <CalendarDays />
            今天
          </Button>
          <SelectField
            aria-label="时间跨度"
            value={days}
            onValueChange={(next) => zoom(+next)}
          >
            {[1, 2, 4].map((n) => (
              <Choice key={n} value={n}>
                {n} 天
              </Choice>
            ))}
          </SelectField>
          <SelectField
            aria-label="排产视图"
            value={mode}
            onValueChange={(next) => group(next)}
          >
            {["设备", "工单", "人员", "工序"].map((m) => (
              <Choice value={m} key={m}>
                按{m}查看
              </Choice>
            ))}
          </SelectField>
        </div>
        <div className="toolbar">
          <Badge className="badge blue">计划</Badge>
          <Badge className="badge red">逾期</Badge>
          <Badge className="badge green">已完成</Badge>
        </div>
      </Toolbar>
      <div className="mes-gantt">
        <div className="timeline">
          <div className="gantt-row gantt-title">
            <b>{mode === "设备" ? "产线 / 设备" : mode}</b>
            <div
              className="gantt-days"
              style={{ gridTemplateColumns: "repeat(" + days + ",1fr)" }}
            >
              {Array.from({ length: days }, (_, n) => {
                const t = first + n * DAY;
                return (
                  <div key={n} className={day(t) === day() ? "today" : ""}>
                    {day(t)} 周
                    {"日一二三四五六"[new Date(t + 28800000).getUTCDay()]}
                    <div>
                      {["0", "6", "12", "18"].map((x) => (
                        <span key={x}>{x}</span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {rows.map((row) => {
            const tracks: number[] = [];
            const blocks = [...row.ops]
              .sort((a, b) => a.planStart! - b.planStart!)
              .map((o) => {
                let i = tracks.findIndex((t) => t <= o.planStart!);
                if (i === -1) i = tracks.length;
                tracks[i] = o.planEnd!;
                const late = overdue(o.status, o.planEnd, now),
                  text =
                    title(o) +
                    "　" +
                    date(o.planStart).slice(5) +
                    " ~ " +
                    date(o.planEnd).slice(5) +
                    (late ? "（逾期）" : "");
                const short = o.planEnd! - o.planStart! < span * 0.25;
                const limit = Math.min(
                  last,
                  ...row.ops
                    .filter((next) => next.planStart! >= o.planEnd!)
                    .map((next) => next.planStart!),
                );
                return (
                  <Fragment key={o._id}>
                    <Button
                      variant="outline"
                      aria-label={text}
                      className={
                        "gantt-block " +
                        (late ? "over" : o.status === "done" ? "complete" : "")
                      }
                      draggable={movable(o)}
                      onDragStart={(e) => {
                        setDrag(o);
                        e.dataTransfer.setData("text/plain", o._id);
                      }}
                      onDragEnd={() => {
                        setDrag(undefined);
                        position(undefined);
                      }}
                      disabled={!movable(o)}
                      onClick={() => open(o)}
                      title={text}
                      style={{
                        left: pct(Math.max(first, o.planStart!) - first),
                        width: pct(
                          Math.min(o.planEnd!, last) -
                            Math.max(first, o.planStart!),
                        ),
                        top: i * 34 + 8,
                      }}
                    >
                      {!short && text}
                    </Button>
                    {short && limit > o.planEnd! && (
                      <span
                        className="gantt-caption"
                        style={{
                          top: i * 34 + 8,
                          left: pct(o.planEnd! - first),
                          width: pct(limit - o.planEnd!),
                        }}
                      >
                        {title(o)}　{date(o.planStart).slice(11)} –{" "}
                        {date(o.planEnd).slice(11)}
                        {late && <b className="danger">（逾期）</b>}
                      </span>
                    )}
                  </Fragment>
                );
              });
            return (
              <div key={row.key} className="gantt-row">
                <b title={row.name}>{row.name}</b>
                <div
                  className="gantt-track"
                  style={{
                    height: Math.max(1, tracks.length) * 34 + 8,
                    backgroundSize: 400 / days + "% 100%",
                  }}
                  onDragOver={(e) => {
                    if (drag && mode === "设备") {
                      e.preventDefault();
                      position({ line: row.key, start: slot(e) });
                    }
                  }}
                  onDrop={(e) => {
                    if (drag && mode === "设备") {
                      e.preventDefault();
                      open(drag, row.key, slot(e));
                      position(undefined);
                      setDrag(undefined);
                    }
                  }}
                >
                  {!row.ops.length && mode === "设备" && (
                    <small>暂无排产，可从下方待排池拖入工序</small>
                  )}
                  {blocks}
                  {drag && preview?.line === row.key && (
                    <div
                      className="gantt-preview"
                      style={{
                        left: pct(preview.start - first),
                        width: pct(duration(drag)),
                      }}
                    >
                      {date(preview.start).slice(11)} –{" "}
                      {date(preview.start + duration(drag)).slice(11)}
                    </div>
                  )}
                  {now >= first && now < last && (
                    <i style={{ left: pct(now - first) }} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="toolbar">
        <h2>待排工单池</h2>
        <span className="muted">
          共 {new Set(pool.map((o) => o.workOrderId)).size} 张，其中加急{" "}
          {
            new Set(
              pool.filter((o) => order(o).urgent).map((o) => o.workOrderId),
            ).size
          }{" "}
          张 · {pool.length} 道工序
        </span>
      </div>
      <div className="pool">
        {pool.map((o) => (
          <Button
            variant="outline"
            key={o._id}
            disabled={!allowed}
            draggable={allowed}
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", o._id);
              setDrag(o);
            }}
            onDragEnd={() => {
              setDrag(undefined);
              position(undefined);
            }}
            onClick={() => open(o)}
          >
            <GripVertical />
            <span>
              {title(o)}
              <small>
                {order(o).urgent && <b className="danger">加急　</b>}
                {label(d, order(o).itemId)} × {o.planQty}
              </small>
            </span>
          </Button>
        ))}
      </div>
      {item && (
        <Modal title="安排工序" close={() => choose(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run("schedule", {
                operationId: item._id,
                lineId: line,
                planStart: time(from),
                planEnd: time(to),
                insert: rush,
              })
                .then(() => {
                  set(from.slice(0, 10));
                  choose(undefined);
                })
                .catch(() => {});
            }}
          >
            <strong>
              {title(item)}　优先级 {order(item).priority}
            </strong>
            <Label>
              产线 / 设备
              <SelectField
                required
                value={line}
                onValueChange={(next) => assign(next)}
              >
                {d.lines.map((l) => (
                  <Choice value={l._id} key={l._id}>
                    {l.name}
                  </Choice>
                ))}
              </SelectField>
            </Label>
            <div className="fields">
              <Label>
                计划开始
                <DateField
                  type="datetime-local"
                  required
                  value={from}
                  onValueChange={(next) => {
                    begin(next);
                    if (next)
                      end(date(time(next)! + duration(item)).replace(" ", "T"));
                  }}
                />
              </Label>
              <Label>
                计划结束
                <DateField
                  type="datetime-local"
                  required
                  value={to}
                  onValueChange={(next) => end(next)}
                />
              </Label>
            </div>
            <Label className="inline-check">
              <Checkbox
                checked={rush}
                onCheckedChange={(next) => insert(next === true)}
              />
              优先插单，顺延受影响的低优先级工序
            </Label>
            {blocked && <p className="danger">{blocked}</p>}
            {!!moved.length && <p>确认后将顺延 {moved.join("、")}</p>}
            <Button variant="default" className="primary" disabled={!!blocked}>
              确认排产
            </Button>
          </form>
        </Modal>
      )}
    </PagePanel>
  );
}

export default function Planning(props: Props) {
  switch (props.path) {
    case "/sales/orders":
      return <Sales {...props} />;
    case "/purchase/orders":
      return <Purchases {...props} />;
    case "/production/plans":
      return <Plans {...props} />;
    case "/production/mrp":
      return <Mrp {...props} />;
    default:
      return <Schedule {...props} />;
  }
}
