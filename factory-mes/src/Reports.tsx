import { Button } from "./components/ui/button";
import { Label } from "./components/ui/label";
import { SelectField, Choice } from "./components/select-field";
import { DateField } from "./components/date-field";
import { Progress } from "./components/ui/progress";
import { useAsk } from "./Dialogs";
import { useState } from "react";
import {
  Factory,
  ClockAlert,
  ClipboardCheck,
  Warehouse,
  PackageSearch,
  Maximize2,
  RefreshCw,
  Plus,
  ScanLine,
  ArrowRight,
} from "lucide-react";
import { add, sum, cmp, sub, max } from "../arcubase/lib/decimal";
import { machineUtilization } from "../arcubase/lib/utilization";
import type { Props } from "./types";
import {
  PagePanel,
  PageHeader,
  Toolbar,
  byId,
  ops,
  day,
  date,
  person,
  has,
  late,
  pct,
  labels,
  Table,
  Stats,
  Panel,
  Status,
  Ring,
  Find,
  Empty,
  Modal,
  type Log,
} from "./ui";

const active = (r: Log) => !r.reversed && !r.reversalOf;
const total = (
  logs: Log[],
  field: "goodQty" | "defectQty" | "wageAmount" | "durationMinutes",
) => sum(logs.map((r) => r[field]));
const hours = (minutes: number) => Number((minutes / 60).toFixed(2));
export function ReportLogs({ data: d, logs, run }: Props & { logs: Log[] }) {
  const ask = useAsk();
  const canApprove = (l: Log) =>
    has(d, "supervisor") ||
    (has(d, "finance") && l.wageMode === "time" && !l.late);
  const status = (l: Log) => (active(l) ? l.approval : "reversed");
  const review = async (action: string, l: Log) => {
    if (
      await ask(
        "确认" +
          (
            { approve: "通过", reject: "驳回", reverse: "冲销" } as Record<
              string,
              string
            >
          )[action] +
          "报工单 " +
          l.no +
          "？",
      )
    )
      void run(action, { reportLogId: l._id }).catch(() => {});
  };
  return (
    <Table
      rows={logs}
      title="报工记录"
      actions={
        has(d, "finance") && (
          <Button
            variant="outline"
            onClick={async () => {
              if (await ask("按当前工价刷新所有待审批报工记录？"))
                void run("refreshRates", {}).catch(() => {});
            }}
          >
            <RefreshCw />
            刷新待审批工价
          </Button>
        )
      }
      cols={[
        ["报工编号", (l) => l.no],
        ["工单编号", (l) => byId(d.workOrders, l.workOrderId)?.no],
        [
          "工序",
          (l) => byId(d.workOrderOperations, l.operationId)?.processName,
        ],
        ["员工", (l) => person(d, l.memberId)],
        ["良品", (l) => l.goodQty],
        ["不良", (l) => l.defectQty],
        ["工资", (l) => l.wageAmount],
        [
          "状态",
          (l) => (
            <>
              <Status value={status(l)} />
              {l.late && " 补报"}
            </>
          ),
          (l) => labels[status(l)],
        ],
        [
          "操作",
          (l) =>
            active(l) &&
            !byId(d.workOrderOperations, l.operationId)?.isOutsource && (
              <div className="toolbar">
                {l.approval === "pending" && canApprove(l) && (
                  <>
                    <Button
                      variant="outline"
                      className="link"
                      onClick={() => review("approve", l)}
                    >
                      通过
                    </Button>
                    <Button
                      variant="outline"
                      className="link"
                      onClick={() => review("reject", l)}
                    >
                      驳回
                    </Button>
                  </>
                )}
                {has(d, "supervisor") && (
                  <Button
                    variant="outline"
                    className="link danger"
                    onClick={() => review("reverse", l)}
                  >
                    冲销
                  </Button>
                )}
              </div>
            ),
        ],
        ["机台", (l) => byId(d.lines, l.lineId)?.name],
        ["报工时间", (l) => date(l.endedAt)],
        ["时长（分钟）", (l) => l.durationMinutes],
        [
          "记录字段",
          (l) => l.values?.map((x) => x.name + " " + x.value).join("，"),
        ],
        ["审批人", (l) => l.approvedBy && person(d, l.approvedBy)],
        ["审批时间", (l) => date(l.approvedAt)],
      ]}
    />
  );
}

export function Reports(p: Props & { title: string }) {
  const { data: d, path, go } = p;
  const [who, setWho] = useState(""),
    [start, from] = useState(""),
    [end, to] = useState(""),
    [approval, check] = useState(""),
    [query, search] = useState(""),
    [process, select] = useState(
      path.startsWith("/production/reports/") ? path.split("/")[3] : "",
    ),
    [state, filter] = useState("");
  const mine = path === "/m/reports",
    wages = path === "/reports/wages";
  const during = (t: number) =>
    (!start || day(t) >= start) && (!end || day(t) <= end);
  const order = (r: Log) => byId(d.workOrders, r.workOrderId);
  const item = (r: Log) => byId(d.items, order(r)?.itemId);
  const filtered = d.reportLogs
    .filter(
      (r) =>
        (!mine || r.memberId === d.me.id) &&
        (!who || r.memberId === who) &&
        (!approval || (!!r.approvedAt && day(r.approvedAt) === approval)) &&
        during(r.endedAt) &&
        (!process || r.operationId === process) &&
        (!state || r.approval === state) &&
        [order(r)?.no, item(r)?.name, r.no, person(d, r.memberId)].some((s) =>
          s?.includes(query),
        ),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const logs = filtered.filter(active),
    paid = logs.filter((l) => l.approval !== "rejected");
  const orderOnly = path === "/reports/production" || path === "/reports/wip";
  const FilterBar = mine ? "div" : Toolbar;
  const controls = (
    <FilterBar className="toolbar filters">
      {!mine && (
        <>
          <Find
            value={query}
            set={search}
            hint={orderOnly ? "搜索工单或产品" : "搜索工单、产品或员工"}
          />
          {!orderOnly && (
            <Label>
              员工
              <SelectField value={who} onValueChange={(next) => setWho(next)}>
                <Choice value="">全部员工</Choice>
                {d.members.map((x) => (
                  <Choice key={x.id} value={x.id}>
                    {x.name}
                  </Choice>
                ))}
              </SelectField>
            </Label>
          )}
        </>
      )}
      <Label>
        开始日期
        <DateField
          type="date"
          value={start}
          onValueChange={(next) => from(next)}
        />
      </Label>
      <Label>
        结束日期
        <DateField
          type="date"
          min={start}
          value={end}
          onValueChange={(next) => to(next)}
        />
      </Label>
      {(wages || path.startsWith("/production/reports")) && (
        <>
          <Label>
            审批日期
            <DateField
              type="date"
              value={approval}
              onValueChange={(next) => check(next)}
            />
          </Label>
          <Label>
            审批状态
            <SelectField value={state} onValueChange={(next) => filter(next)}>
              <Choice value="">全部</Choice>
              {["pending", "approved", "rejected"].map((s) => (
                <Choice key={s} value={s}>
                  {labels[s]}
                </Choice>
              ))}
            </SelectField>
          </Label>
        </>
      )}
      {process && (
        <Button
          variant="outline"
          onClick={() => {
            select("");
            go("/production/reports");
          }}
        >
          {byId(d.workOrderOperations, process)?.processName} ×
        </Button>
      )}
    </FilterBar>
  );
  if (mine)
    return (
      <div className="stack">
        <h2>{d.me.name} · 报工列表</h2>
        {controls}
        <Stats
          plain
          pairs={[
            [
              "计件工资（元）",
              total(
                paid.filter((l) => l.wageMode === "piece"),
                "wageAmount",
              ),
            ],
            [
              "审批 / 总计",
              logs.filter((l) => l.approval === "approved").length +
                " / " +
                logs.length,
            ],
            ["良品合计", total(logs, "goodQty")],
            ["不良合计", total(logs, "defectQty")],
          ]}
        />
        {!logs.length && <Empty />}
        {logs.map((l) => (
          <article className="ticket" key={l._id}>
            <div className="toolbar apart">
              <h3>
                {item(l)?.name} ·{" "}
                {byId(d.workOrderOperations, l.operationId)?.processName}
              </h3>
              <Status value={l.approval} />
            </div>
            <p>
              {date(l.endedAt)}　{order(l)?.no}
            </p>
            <p>
              报工 {add(l.goodQty, l.defectQty)}　良品 {l.goodQty}　不良{" "}
              {l.defectQty}
            </p>
            <div className="ticket-foot">
              <span>
                {l.unitRate} 元/{l.wageMode === "piece" ? "件" : "小时"}
              </span>
              <b>预计工资 ¥{l.wageAmount}</b>
            </div>
          </article>
        ))}
      </div>
    );
  const people = d.members
    .map((m) => ({
      ...m,
      _id: m.id,
      rows: logs.filter((l) => l.memberId === m.id),
      paid: paid.filter((l) => l.memberId === m.id),
    }))
    .filter((m) => m.rows.length);
  const amount = (rows: Log[], state: string) =>
    total(
      rows.filter((r) => r.approval === state && r.wageMode === "time"),
      "wageAmount",
    );
  const defects = logs.flatMap((l) =>
    l.defects.map((v, i) => ({ ...v, _id: l._id + "-" + i, l })),
  );
  const reasons = d.defectReasons
    .map((r) => ({ ...r, rows: defects.filter((v) => v.reasonId === r._id) }))
    .filter((r) => r.rows.length);
  const defectTotal = Number(total(logs, "defectQty"));
  const orders = d.workOrders.filter(
    (o) =>
      [o.no, byId(d.items, o.itemId)?.name].some((s) => s?.includes(query)) &&
      during(o.createdAt),
  );
  const sessions = d.workSessions
    .map((s) => {
      const op = byId(d.workOrderOperations, s.operationId);
      const order = byId(d.workOrders, op?.workOrderId);
      return {
        ...s,
        orderNo: order?.no,
        product: byId(d.items, order?.itemId)?.name,
        processName: op?.processName,
      };
    })
    .filter(
      (s) =>
        (!who || s.memberId === who) &&
        during(s.startedAt) &&
        [person(d, s.memberId), s.orderNo, s.product].some((v) =>
          v?.includes(query),
        ),
    );
  function body() {
    if (path.startsWith("/production/reports"))
      return (
        <>
          <ReportLogs {...p} logs={filtered} />
        </>
      );
    if (wages)
      return (
        <>
          <Stats
            pairs={[
              ["员工数", people.length],
              ["工资小计（元）", total(paid, "wageAmount")],
              [
                "待审批（元）",
                total(
                  paid.filter((l) => l.approval === "pending"),
                  "wageAmount",
                ),
              ],
              [
                "已审批（元）",
                total(
                  paid.filter((l) => l.approval === "approved"),
                  "wageAmount",
                ),
              ],
            ]}
          />
          <Table
            rows={people}
            title="工资报表"
            cols={[
              ["序号", (r) => people.indexOf(r) + 1],
              ["姓名", (r) => r.name],
              ["报工总数", (r) => r.rows.length],
              ["工资小计", (r) => total(r.paid, "wageAmount")],
              ["未审批计时工资", (r) => amount(r.rows, "pending")],
              ["已审批计时工资", (r) => amount(r.rows, "approved")],
              [
                "未审批报工数",
                (r) => r.rows.filter((l) => l.approval === "pending").length,
              ],
              [
                "已审批报工数",
                (r) => r.rows.filter((l) => l.approval === "approved").length,
              ],
            ]}
          />
          <small>
            工资小计包含待审批和已审批的有效报工，已驳回或已冲销的报工不计薪。
          </small>
        </>
      );
    if (path === "/reports/performance")
      return (
        <Table
          title="员工绩效"
          rows={people}
          cols={[
            ["员工", (r) => r.name],
            ["报工次数", (r) => r.rows.length],
            ["良品数", (r) => total(r.rows, "goodQty")],
            ["不良品数", (r) => total(r.rows, "defectQty")],
            ["工时（小时）", (r) => hours(+total(r.rows, "durationMinutes"))],
          ]}
        />
      );
    if (path === "/reports/attendance")
      return (
        <Table
          title="工序作业记录"
          rows={sessions}
          cols={[
            ["员工", (s) => person(d, s.memberId)],
            ["工单", (s) => s.orderNo],
            ["产品", (s) => s.product],
            ["工序", (s) => s.processName],
            ["开工时间", (s) => date(s.startedAt)],
            ["结束时间", (s) => date(s.endedAt)],
            ["暂停原因", (s) => s.pauseReason],
          ]}
        />
      );
    if (path === "/reports/defects/detail")
      return (
        <Table
          title="不良品项明细"
          rows={defects}
          cols={[
            ["发生时间", (r) => date(r.l.endedAt)],
            ["报工单", (r) => r.l.no],
            ["员工", (r) => person(d, r.l.memberId)],
            ["产品", (r) => item(r.l)?.name],
            ["不良原因", (r) => byId(d.defectReasons, r.reasonId)?.name],
            ["数量", (r) => r.qty],
          ]}
        />
      );
    if (path.startsWith("/reports/defects/"))
      return (
        <Table
          title="不良品项"
          rows={reasons}
          cols={[
            ["不良原因", (r) => r.name],
            ["报工次数", (r) => r.rows.length],
            ["数量", (r) => sum(r.rows.map((l) => l.qty))],
            [
              "占比",
              (r) => {
                const v =
                  (
                    (100 * Number(sum(r.rows.map((l) => l.qty)))) /
                    defectTotal
                  ).toFixed(1) + "%";
                return (
                  <div className="toolbar">
                    {path.endsWith("distribution") && (
                      <Progress value={parseFloat(v)} max={100} />
                    )}{" "}
                    {v}
                  </div>
                );
              },
              (r) =>
                (
                  (100 * Number(sum(r.rows.map((l) => l.qty)))) /
                  defectTotal
                ).toFixed(1) + "%",
            ],
          ]}
        />
      );
    if (path === "/reports/wip")
      return (
        <Table
          title="在制品报表"
          rows={orders
            .filter((o) => o.status === "running")
            .flatMap((o) => ops(d, o._id))}
          cols={[
            ["工单编号", (s) => byId(d.workOrders, s.workOrderId)?.no],
            ["工序", (s) => s.processName],
            ["计划数", (s) => s.planQty],
            ["累计良品", (s) => s.goodQty],
            ["待加工", (s) => max("0", sub(s.planQty, s.goodQty))],
            ["状态", (s) => labels[s.status]],
          ]}
        />
      );
    if (path === "/reports/production")
      return (
        <Table
          title="生产报表"
          rows={orders}
          cols={[
            ["工单编号", (o) => o.no],
            ["产品", (o) => byId(d.items, o.itemId)?.name],
            ["计划数", (o) => o.planQty],
            ["完工数", (o) => o.finishedQty],
            ["不良数", (o) => o.defectQty],
            ["状态", (o) => labels[o.status]],
            ["计划结束", (o) => date(o.planEnd)],
            ["实际结束", (o) => date(o.actualEnd)],
          ]}
        />
      );
    const products = d.items
      .map((i) => ({ ...i, rows: logs.filter((r) => item(r)?._id === i._id) }))
      .filter((i) => i.rows.length);
    return (
      <Table
        title="产量统计"
        rows={products}
        cols={[
          ["产品名称", (i) => i.name],
          ["产品编号", (i) => i.code],
          ["规格", (i) => i.spec],
          ["单位", (i) => i.unit],
          ["报工次数", (i) => i.rows.length],
          [
            "末道良品数",
            (i) =>
              total(
                i.rows.filter(
                  (r) => ops(d, r.workOrderId).at(-1)?._id === r.operationId,
                ),
                "goodQty",
              ),
          ],
          ["各工序不良数", (i) => total(i.rows, "defectQty")],
        ]}
      />
    );
  }
  return (
    <PagePanel
      title={p.title}
      actions={
        path.startsWith("/production/reports") && (
          <Button
            variant="outline"
            className="primary fit"
            onClick={() => go("/m/scan")}
          >
            <ScanLine />
            扫码报工
          </Button>
        )
      }
    >
      {controls}
      {body()}
    </PagePanel>
  );
}

export function Inventory({
  path,
  data: d,
  go,
  title,
}: Props & { title: string }) {
  const [show, inspect] = useState(""),
    [warehouseId, warehouse] = useState(""),
    [kind, choose] = useState(""),
    [q, search] = useState(""),
    [itemId, detail] = useState(""),
    [since, from] = useState("");
  const balance = path === "/inventory/balance",
    summary = path === "/inventory/summary";
  const ledger = path === "/inventory/ledger" || !!itemId;
  const docs = path === "/inventory/in" || path === "/inventory/out";
  const rows = d.stockBalances
    .filter(
      (b) =>
        (!kind || byId(d.warehouses, b.warehouseId)?.kind === kind) &&
        [byId(d.items, b.itemId)?.name, byId(d.items, b.itemId)?.code].some(
          (v) => v?.includes(q),
        ),
    )
    .map((b, i) => {
      const activity = d.stockLedger.filter(
        (l) =>
          l.itemId === b.itemId &&
          l.warehouseId === b.warehouseId &&
          (!since || day(l.occurredAt) >= since),
      );
      const qty = (dir: string) =>
          sum(activity.filter((l) => l.direction === dir).map((l) => l.qty)),
        received = qty("in"),
        issued = qty("out");
      return {
        ...b,
        item: byId(d.items, b.itemId)!,
        index: i + 1,
        received,
        issued,
        opening: add(sub(b.onHand, received), issued),
      };
    });
  const selected = byId(rows, show);
  const entries = d.stockLedger
    .filter(
      (l) =>
        (!itemId || l.itemId === itemId) &&
        (!warehouseId || l.warehouseId === warehouseId) &&
        [
          byId(d.items, l.itemId)?.name,
          byId(d.items, l.itemId)?.code,
          byId(d.stockDocs, l.docId)?.no,
        ].some((v) => v?.includes(q)),
    )
    .sort((a, b) => b.occurredAt - a.occurredAt);
  return (
    <PagePanel
      title={title}
      actions={
        has(d, "warehouse") && (
          <Button
            variant="default"
            className="primary"
            onClick={() => go("/inventory/post")}
          >
            <Plus />
            库存过账
          </Button>
        )
      }
    >
      {selected && (
        <Modal
          title={selected.item.name + " · 库存详情"}
          close={() => inspect("")}
        >
          <div className="stack">
            <p>
              {selected.item.code}　{selected.item.spec}　
              {byId(d.warehouses, selected.warehouseId)?.name}
            </p>
            <Stats
              pairs={[
                ["库存数量", selected.onHand],
                ["可用数量", sub(selected.onHand, selected.reserved)],
              ]}
            />
            <p>
              安全库存 {selected.item.safetyStock} {selected.item.unit} ·
              工艺路线{" "}
              {byId(d.routings, selected.item.defaultRoutingId)?.name ?? "无"}
            </p>
          </div>
        </Modal>
      )}
      {(balance || summary) && !ledger && (
        <div className="tabs">
          {Object.entries({
            "": "全部",
            raw: "原料库",
            finished: "成品库",
            semi: "半成品",
            line: "线边仓",
            outsource: "外协仓",
          }).map(([k, v]) => (
            <Button
              variant="outline"
              aria-pressed={kind === k}
              key={k}
              className={kind === k ? "active" : ""}
              onClick={() => choose(k)}
            >
              {v}
            </Button>
          ))}
        </div>
      )}
      <Toolbar className="apart">
        {itemId && (
          <Button
            variant="outline"
            onClick={() => {
              detail("");
              warehouse("");
            }}
          >
            返回余额
          </Button>
        )}
        <Find
          value={q}
          set={search}
          hint={docs ? "搜索库存单号" : "搜索产品名称或编号"}
        />
        {summary && (
          <Label>
            统计起始日期
            <DateField
              type="date"
              value={since}
              onValueChange={(next) => from(next)}
            />
          </Label>
        )}
      </Toolbar>
      {ledger ? (
        <Table
          title="库存收发明细"
          rows={entries}
          cols={[
            ["收发时间", (r) => date(r.occurredAt)],
            ["库存单号", (r) => byId(d.stockDocs, r.docId)?.no],
            [
              "业务类型",
              (r) => labels[byId(d.stockDocs, r.docId)?.bizType ?? ""],
            ],
            ["仓库", (r) => byId(d.warehouses, r.warehouseId)?.name],
            ["产品", (r) => byId(d.items, r.itemId)?.name],
            ["收发数量", (r) => (r.direction === "in" ? "+" : "-") + r.qty],
            ["结存", (r) => r.balanceAfter],
          ]}
        />
      ) : docs ? (
        <Table
          title="库存单据"
          rows={d.stockDocs.filter(
            (doc) => path === "/inventory/" + doc.kind && doc.no.includes(q),
          )}
          cols={[
            ["单据号", (r) => r.no],
            ["业务类型", (r) => labels[r.bizType]],
            ["仓库", (r) => byId(d.warehouses, r.warehouseId)?.name],
            ["工单编号", (r) => byId(d.workOrders, r.workOrderId)?.no],
            [
              "产品及数量",
              (r) =>
                d.stockDocLines
                  .filter((l) => l.docId === r._id)
                  .map((l) => byId(d.items, l.itemId)?.name + " × " + l.qty)
                  .join("、"),
            ],
            ["过账时间", (r) => date(r.postedAt)],
            ["状态", (r) => labels[r.status]],
          ]}
        />
      ) : summary ? (
        <Table
          title="进销存汇总"
          rows={rows}
          cols={[
            ["产品名称", (r) => r.item.name],
            ["仓库", (r) => byId(d.warehouses, r.warehouseId)?.name],
            ["期初", (r) => r.opening],
            ["入库", (r) => r.received],
            ["出库", (r) => r.issued],
            ["期末", (r) => r.onHand],
          ]}
        />
      ) : (
        <Table
          title="库存余额"
          rows={rows}
          cols={[
            ["序号", (r) => r.index],
            [
              "库存数量",
              (r) => (
                <b
                  className={
                    cmp(r.onHand, r.item.safetyStock) < 0 ? "danger" : ""
                  }
                >
                  {r.onHand}
                </b>
              ),
              (r) => r.onHand,
            ],
            ["产品名称", (r) => r.item.name],
            ["单位", (r) => r.item.unit],
            ["产品编号", (r) => r.item.code],
            ["仓库", (r) => byId(d.warehouses, r.warehouseId)?.name],
            [
              "工艺路线",
              (r) => byId(d.routings, r.item.defaultRoutingId)?.name,
            ],
            ["产品规格", (r) => r.item.spec],
            ["安全库存", (r) => r.item.safetyStock],
            [
              "操作",
              (r) => (
                <div className="toolbar">
                  <Button
                    variant="outline"
                    className="link"
                    onClick={() => inspect(r._id)}
                  >
                    详情
                  </Button>
                  <Button
                    variant="outline"
                    className="link"
                    onClick={() => {
                      detail(r.itemId);
                      warehouse(r.warehouseId);
                    }}
                  >
                    收发明细
                  </Button>
                </div>
              ),
            ],
          ]}
        />
      )}
    </PagePanel>
  );
}
export function Board(p: Props) {
  const [when, setWhen] = useState(day());
  const { data: d, path } = p;
  const machines = machineUtilization(d.lines, d.reportLogs, when);
  const rates = machines.map((m) => m.rate);
  const full = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.querySelector(".board")?.requestFullscreen();
  return (
    <div className="board stack">
      <div className="toolbar apart">
        <h2>
          {path === "/board/machines" ? "机台报工时长看板" : "车间进度看板"}
        </h2>
        <div className="toolbar">
          {path === "/board/machines" && (
            <>
              <DateField
                type="date"
                aria-label="统计日期"
                value={when}
                onValueChange={(next) => setWhen(next || day())}
              />
              <Button variant="outline" onClick={() => setWhen(day())}>
                今天
              </Button>
            </>
          )}
          <Button variant="outline" onClick={full}>
            <Maximize2 />
            全屏
          </Button>
        </div>
      </div>
      {path === "/board/machines" ? (
        <>
          <p className="muted">
            报工占比按当日累计报工时长除以 24 小时计算，跨天工时按北京时间拆分。
          </p>
          <Stats
            plain
            pairs={[
              ["机台总数", machines.length],
              ["当日报工机台", machines.filter((m) => m.count).length],
              [
                "平均报工占比",
                (
                  rates.reduce((a, b) => a + b, 0) / (rates.length || 1)
                ).toFixed(1) + "%",
              ],
              ["最高报工占比", Math.max(0, ...rates).toFixed(1) + "%"],
              ["累计报工条数", machines.reduce((a, b) => a + b.count, 0)],
            ]}
          />
          <div className="machine-grid">
            {machines.map((m) => (
              <div className="panel" key={m.lineId}>
                <h3>{byId(d.lines, m.lineId)?.name}</h3>
                <Ring big rate={+m.rate.toFixed(1)} />
                <p>报工 {m.count} 条</p>
                <small>累计时长 {hours(m.minutes)} 小时</small>
              </div>
            ))}
          </div>
        </>
      ) : (
        <Overview {...p} />
      )}
    </div>
  );
}
export function Overview({ data: d, path, go }: Props) {
  const rows = d.workOrders
    .filter((o) => o.status === "running" || o.status === "notStarted")
    .sort((a, b) => b.priority - a.priority);
  const home = path === "/";
  const ProgressPanel = home ? Panel : "div";
  return (
    <>
      {home && <PageHeader title="工作台" />}
      <Stats
        plain={!home}
        pairs={[
          [
            "执行中",
            rows.filter((o) => o.status === "running").length,
            home ? Factory : undefined,
          ],
          ["已逾期", rows.filter(late).length, home ? ClockAlert : undefined],
          [
            "待审批报工",
            d.reportLogs.filter((r) => active(r) && r.approval === "pending")
              .length,
            home ? ClipboardCheck : undefined,
          ],
          [
            "低于安全库存",
            !d.canViewInventory
              ? "无权限"
              : d.stockBalances.filter(
                  (b) =>
                    cmp(b.onHand, byId(d.items, b.itemId)?.safetyStock ?? "0") <
                    0,
                ).length,
            home ? Warehouse : undefined,
          ],
          [
            "缺料项",
            !d.canViewInventory
              ? "无权限"
              : d.mrpLines.filter(
                  (l) =>
                    +l.shortageQty > 0 &&
                    byId(d.mrpRuns, l.runId)?.status === "calculated",
                ).length,
            home ? PackageSearch : undefined,
          ],
        ]}
      />
      <ProgressPanel
        className={home ? "stack production-progress" : "panel stack"}
      >
        <div className="toolbar apart">
          <h2>生产进度</h2>
          {home && (
            <Button
              variant="outline"
              onClick={() => go("/production/work-orders")}
            >
              全部工单
              <ArrowRight />
            </Button>
          )}
        </div>
        {home && !rows.length && <Empty />}
        {rows.map((o) => (
          <Button
            variant="outline"
            key={o._id}
            className="overview-order"
            onClick={() =>
              go(
                (path.startsWith("/m/") ? "/m" : "/production") +
                  "/work-orders/" +
                  o._id,
              )
            }
          >
            <span>
              {o.no} · {byId(d.items, o.itemId)?.name}
            </span>
            <Progress max={100} value={pct(o.finishedQty, o.planQty)} />
            <strong>
              {o.finishedQty} / {o.planQty}
            </strong>
            <span className={late(o) ? "danger" : ""}>
              {date(o.planEnd)} {late(o) && "逾期"}
            </span>
            <ArrowRight />
          </Button>
        ))}
      </ProgressPanel>
    </>
  );
}
