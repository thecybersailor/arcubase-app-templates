import { useI18n } from "./i18n";
import { Label } from "./components/ui/label";
import { SelectField, Choice } from "./components/select-field";
import { Checkbox } from "./components/ui/checkbox";
import { Button } from "./components/ui/button";
import { Badge } from "./components/ui/badge";
import { Input } from "./components/ui/input";
import { DateField } from "./components/date-field";
import { useAsk } from "./Dialogs";
import { useState } from "react";
import { useKiosk } from "@arcubase-packages/kiosk-react";
import { ScanLine, CheckCircle, UserRound } from "lucide-react";
import type { Props, Snapshot } from "./types";
import {
  PagePanel,
  byId,
  ops,
  person,
  has,
  late,
  pct,
  date,
  time,
  labels,
  Table,
  Status,
  Ring,
  Find,
  Modal,
  Empty,
  type Operation,
} from "./ui";
import { Capture } from "./RouteEditor";

function reporters(d: Snapshot, op: Operation) {
  const allowed = byId(d.processes, op.processId)?.reporterIds;
  return d.members.filter(
    (m) =>
      (!allowed || allowed.includes(m.id)) &&
      m.roles.some((role) =>
        ["admin", "supervisor", "operator"].includes(role),
      ),
  );
}
function Dispatch({
  data: d,
  run,
  op,
  close,
}: Props & { op: Operation; close: () => void }) {
  const { t: tr } = useI18n();

  return (
    <Modal title={tr("分配任务 · ") + op.processName} close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await run("dispatch", {
            operationId: op._id,
            memberIds: f.getAll("members"),
            lineId: f.get("line") || undefined,
          })
            .then(close)
            .catch(() => {});
        }}
      >
        <Label>
          {tr("机台 / 产线")}
          <SelectField name="line" defaultValue={op.lineId ?? ""}>
            <Choice value="">{tr("未指定")}</Choice>
            {d.lines.map((x) => (
              <Choice key={x._id} value={x._id}>
                {x.name}
              </Choice>
            ))}
          </SelectField>
        </Label>
        <fieldset>
          <legend>{tr("指定报工人员")}</legend>
          <p className="muted">
            {tr("可多选，取消所有勾选后放回可领取任务池。")}
          </p>
          <div className="fields">
            {reporters(d, op).map((m) => (
              <Label className="inline-check" key={m.id}>
                <Checkbox
                  name="members"
                  value={m.id}
                  defaultChecked={op.assigneeMemberIds.includes(m.id)}
                />
                {m.name}
              </Label>
            ))}
          </div>
        </fieldset>
        <Button variant="default" className="primary">
          {tr("确认分配")}
        </Button>
      </form>
    </Modal>
  );
}
export function TaskActions(p: Props & { op: Operation }) {
  const { t: tr } = useI18n();

  const { data: d, go, run, op } = p;
  const [show, toggle] = useState(false);
  const manager = has(d, "supervisor"),
    mine = op.assigneeMemberIds.includes(d.me.id),
    available = !op.assigneeMemberIds.length;
  const live =
    byId(d.workOrders, op.workOrderId)?.status === "running" &&
    !["done", "locked"].includes(op.status);
  const order = byId(d.workOrders, op.workOrderId);
  if (!order || ["cancelled", "finished"].includes(order.status)) return null;
  if (op.isOutsource)
    return (
      <Button
        variant="outline"
        className="link"
        onClick={() => go("/production/outsource")}
      >
        {tr("委外")}
      </Button>
    );
  return (
    <div className="toolbar">
      {manager && ["ready", "paused", "locked"].includes(op.status) && (
        <Button variant="outline" className="link" onClick={() => toggle(true)}>
          {available ? tr("分配") : tr("调整")}
        </Button>
      )}
      {live && available && op.claimable && has(d, "operator") && (
        <Button
          variant="outline"
          className="link"
          onClick={() => run("claim", { operationId: op._id }).catch(() => {})}
        >
          {tr("领取")}
        </Button>
      )}
      {live && (mine || manager) && (
        <Button
          variant="outline"
          className="link"
          onClick={() => go("/m/report/" + op._id)}
        >
          {tr("报工")}
        </Button>
      )}
      {show && <Dispatch {...p} close={() => toggle(false)} />}
    </div>
  );
}

export function Tasks(p: Props) {
  const { t: tr } = useI18n();

  const { data: d, go, path } = p;
  const [q, search] = useState(""),
    manager = has(d, "supervisor"),
    [tab, choose] = useState(0);
  const order = (s: Operation) => byId(d.workOrders, s.workOrderId);
  const all = d.workOrderOperations
    .filter((s) => {
      const o = order(s);
      return (
        o &&
        ["notStarted", "running"].includes(o.status) &&
        s.status !== "done" &&
        [o.no, s.processName, byId(d.items, o.itemId)?.name].some((t) =>
          t?.includes(q),
        )
      );
    })
    .sort(
      (a, b) =>
        Number(b.status === "ready") - Number(a.status === "ready") ||
        (order(b)?.priority ?? 0) - (order(a)?.priority ?? 0),
    );
  const assigned = (s: Operation) =>
    s.assigneeMemberIds.map((id) => person(tr, d, id)).join(tr("、")) ||
    tr("未分配");
  const categories = manager
    ? [tr("全部"), tr("未分配"), tr("已分配")]
    : [tr("我的任务"), tr("可领取任务")];
  const list = (n: number) =>
    all.filter((s) =>
      manager
        ? n === 0 || !!s.assigneeMemberIds.length === (n === 2)
        : n
          ? s.claimable && !s.assigneeMemberIds.length && s.status !== "locked"
          : s.assigneeMemberIds.includes(d.me.id),
    );
  const rows = list(tab);
  const actions = (s: Operation) => <TaskActions {...p} op={s} />;
  const filters = (
    <>
      <div className="pills">
        {categories.map((label, i) => (
          <Button
            variant="outline"
            aria-pressed={i === tab}
            className={i === tab ? "active" : ""}
            key={i}
            onClick={() => choose(i)}
          >
            {label} {list(i).length}
          </Button>
        ))}
      </div>
      <Find value={q} set={search} hint={tr("搜索工单、产品或工序")} />
    </>
  );
  const scanAction = (
    <Button variant="default" className="primary" onClick={() => go("/m/scan")}>
      <ScanLine />
      {tr("扫码报工")}
    </Button>
  );
  const title = manager ? tr("分配看板") : tr("生产任务");
  return (
    <PagePanel title={title} mobile={path === "/m/tasks"} actions={scanAction}>
      {path === "/m/tasks" && (
        <div className="toolbar apart">
          <h2>{title}</h2>
          {scanAction}
        </div>
      )}
      {path === "/m/tasks" && <div className="toolbar apart">{filters}</div>}{" "}
      {path === "/m/tasks" ? (
        <>
          {tr("总计")} {rows.length} {tr("项")}
          {!rows.length && <Empty />}
          {rows.map((s) => {
            const o = order(s)!;
            return (
              <article className="ticket" key={s._id}>
                <div className="toolbar">
                  <Status value={s.status} />
                  {late(o) && <Badge className="badge red">{tr("逾期")}</Badge>}
                  {o.urgent && (
                    <Badge className="badge red">{tr("加急")}</Badge>
                  )}
                </div>
                <h3>
                  <Button
                    variant="outline"
                    className="link"
                    onClick={() => go("/m/work-orders/" + o._id)}
                  >
                    {o.no}
                  </Button>{" "}
                  | {s.processName}
                </h3>
                <p>
                  {tr("计划时间")} {date(s.planStart ?? o.planStart)} {tr("至")}{" "}
                  {date(s.planEnd ?? o.planEnd)}
                </p>
                <p>
                  {tr("产品信息")} {byId(d.items, o.itemId)?.name} ·{" "}
                  {byId(d.lines, s.lineId)?.name ?? tr("待定机台")}
                </p>
                <p>
                  {tr("任务进度")} {s.goodQty} / {s.planQty}
                </p>
                <div className="ticket-foot">
                  <span>
                    <UserRound size={15} />
                    {assigned(s)}
                  </span>
                  {actions(s)}
                </div>
              </article>
            );
          })}
        </>
      ) : (
        <Table
          title="生产任务"
          actions={filters}
          rows={rows}
          cols={[
            [
              "工单编号",
              (s) => (
                <Button
                  variant="outline"
                  className="link"
                  onClick={() => go("/production/work-orders/" + s.workOrderId)}
                >
                  {order(s)?.no}
                </Button>
              ),
              (s) => order(s)?.no ?? "",
            ],
            ["工序", (s) => s.processName],
            [
              "状态",
              (s) => <Status value={s.status} />,
              (s) => tr(labels[s.status]),
            ],
            ["计划结束时间", (s) => date(s.planEnd ?? order(s)?.planEnd)],
            ["良品 / 计划", (s) => s.goodQty + " / " + s.planQty],
            ["机台", (s) => byId(d.lines, s.lineId)?.name],
            ["分配人", assigned],
            ["工序码", (s) => s.qrCode],
            ["操作", actions],
          ]}
        />
      )}
    </PagePanel>
  );
}

export function Scanner({ data: d, go }: Props) {
  const { t: tr } = useI18n();

  const station = useKiosk<Operation>({
    load: async (code) => {
      const order = d.workOrders.find((o) => o.no === code);
      return (
        d.workOrderOperations.find((s) => s.qrCode === code) ??
        (order &&
          ops(d, order._id).find(
            (s) => !["done", "locked"].includes(s.status),
          )) ??
        null
      );
    },
    submit: async ({ task }) => {
      go("/m/report/" + task._id);
      return { status: "accepted" };
    },
  });
  const op = station.task;
  return (
    <div className="panel stack scan">
      <ScanLine size={50} />
      <h2>{tr("扫描流转卡")}</h2>
      <p className="muted">
        {tr("使用扫码枪读取工单或工序二维码，也可输入编号后按回车。")}
      </p>
      <Input
        {...station.inputProps}
        autoFocus
        aria-label={tr("工单号或工序码")}
        placeholder={tr("工单号或工序码")}
      />
      {op ? (
        <>
          <p>
            {byId(d.workOrders, op.workOrderId)?.no} · {op.processName}
          </p>
          <Status value={op.status} />
          <Button
            variant="default"
            className="primary"
            disabled={!station.canSubmit}
            onClick={station.submit}
          >
            {tr("进入报工")}
          </Button>
          <Button
            variant="outline"
            disabled={!station.canCancel}
            onClick={station.cancel}
          >
            {tr("重新扫码")}
          </Button>
        </>
      ) : (
        <Button
          variant="default"
          className="primary"
          disabled={!station.inputProps.value || station.inputProps.disabled}
          onClick={() => station.scan(station.inputProps.value)}
        >
          {tr("查询任务")}
        </Button>
      )}
      <div role="status">
        {station.message &&
          (!op ? tr("未找到可报工的任务，请核对编号和派工信息。") : "")}
      </div>
      <Button variant="outline" className="link" onClick={() => go("/m/tasks")}>
        {tr("从任务列表选择")}
      </Button>
    </div>
  );
}

export function useReportFields(d: Snapshot, op?: Operation) {
  const { t: tr } = useI18n();

  const [values, setValues] = useState<{ name: string; value: string }[]>([]);
  const [defectRows, setDefectRows] = useState(1);
  const [bad, setBad] = useState("0");
  const reasons = op
    ? d.defectReasons.filter(
        (r) =>
          r.active &&
          (!op.defectReasonIds || op.defectReasonIds.includes(r._id)),
      )
    : [];

  return {
    invalid: !reasons.length && Number(bad) > 0,
    read: (f: FormData) => {
      const get = (k: string) => String(f.get(k) ?? "");
      return {
        goodQty: get("good"),
        defectQty: bad,
        defects:
          Number(bad) > 0
            ? f.getAll("reason").map((reasonId, i) => ({
                reasonId,
                qty: defectRows === 1 ? bad : get("count" + i),
              }))
            : [],

        values,
      };
    },
    fields: op && (
      <>
        <div className="qty-fields">
          <Label>
            {tr("良品数")}
            <Input
              type="number"
              name="good"
              required
              min="0"
              step="any"
              placeholder="0"
            />
          </Label>
          <Label>
            {tr("不良品数")}
            <Input
              type="number"
              min="0"
              step="any"
              required
              value={bad}
              onChange={(e) => {
                setBad(e.target.value);
                if (Number(e.target.value) <= 0) setDefectRows(1);
              }}
            />
          </Label>
        </div>
        {Number(bad) > 0 &&
          (reasons.length ? (
            <>
              {Array.from({ length: defectRows }, (_, i) => (
                <div className="qty-fields" key={i}>
                  <Label>
                    {tr("不良原因")}
                    <SelectField name="reason" required>
                      <Choice value="">{tr("请选择")}</Choice>
                      {reasons.map((r) => (
                        <Choice key={r._id} value={r._id}>
                          {r.name}
                        </Choice>
                      ))}
                    </SelectField>
                  </Label>
                  {defectRows > 1 && (
                    <Label>
                      {tr("不良数量")}
                      <Input
                        type="number"
                        min="0"
                        name={"count" + i}
                        step="any"
                        required
                      />
                    </Label>
                  )}
                </div>
              ))}
              <div className="toolbar">
                {defectRows < reasons.length && (
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => setDefectRows(defectRows + 1)}
                  >
                    {tr("增加不良品项")}
                  </Button>
                )}
                {defectRows > 1 && (
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => setDefectRows(defectRows - 1)}
                  >
                    {tr("移除末项")}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="danger">
              {tr("当前工序没有可用的不良品项，请联系管理员。")}
            </p>
          ))}
        <Capture op={op} values={values} onChange={setValues} />
      </>
    ),
  };
}

export function Report(p: Props) {
  const { t: tr } = useI18n();

  const ask = useAsk();
  const { data: d, run, go, path } = p;
  const [wage, done] = useState<string>(),
    [busy, wait] = useState(false),
    [selected, choose] = useState("");
  const op = byId(d.workOrderOperations, path.split("/")[3]);
  const entry = useReportFields(d, op);
  if (wage !== undefined)
    return (
      <div className="panel stack scan">
        <CheckCircle size={50} />
        <h2>{tr("报工成功")}</h2>
        <p>
          {tr("本次报工预计工资 ¥")}
          {wage}
        </p>
        <Button
          variant="default"
          className="primary"
          onClick={() => go("/m/scan")}
        >
          {tr("继续扫码")}
        </Button>
        <Button variant="outline" onClick={() => go("/m/reports")}>
          {tr("查看我的报工")}
        </Button>
      </div>
    );
  if (!op) return <Scanner {...p} />;
  const o = byId(d.workOrders, op.workOrderId)!;
  const choices = reporters(d, op);
  const worker =
    choices.find((m) => m.id === selected)?.id ??
    choices.find((m) => op.assigneeMemberIds.includes(m.id))?.id ??
    choices.find((m) => m.id === d.me.id)?.id ??
    choices[0]?.id ??
    "";
  const session = d.workSessions.find(
    (s) => s.operationId === op._id && s.memberId === worker && !s.endedAt,
  );
  const manager = has(d, "supervisor");
  const allowed =
    !!worker &&
    o.status === "running" &&
    (manager || op.assigneeMemberIds.includes(d.me.id));
  const payload = { operationId: op._id, memberId: worker };
  return (
    <div className="stack">
      <div className="panel stack">
        <div className="toolbar apart">
          <h2>
            {op.processName} · {byId(d.items, o.itemId)?.name}
          </h2>
          <Status value={op.status} />
        </div>
        <div className="toolbar apart">
          <div>
            <p>{o.no}</p>
            <p>
              {tr("已完成")} {op.goodQty} / {op.planQty} ·{" "}
              {op.wageMode === "piece"
                ? op.pieceRate + tr(" 元/件")
                : op.hourRate + tr(" 元/小时")}
            </p>
          </div>
          <Ring rate={pct(op.goodQty, op.planQty)} />
        </div>
        {op.sopText && (
          <p className="instruction">
            {tr("作业指导 ·")} {op.sopText}
          </p>
        )}
        {manager && (
          <Label>
            {tr("报工人员")}
            <SelectField value={worker} onValueChange={(next) => choose(next)}>
              {reporters(d, op).map((m) => (
                <Choice key={m.id} value={m.id}>
                  {m.name}
                </Choice>
              ))}
            </SelectField>
          </Label>
        )}
        {!allowed ||
        op.status === "locked" ||
        op.status === "done" ||
        op.isOutsource ? (
          <>
            <p>
              {o.status !== "running"
                ? tr("工单未在执行中")
                : !worker
                  ? tr("当前没有符合该工序报工权限的员工")
                  : op.isOutsource
                    ? tr("请通过委外收货登记")
                    : op.status === "locked"
                      ? tr("前道工序未完成")
                      : op.status === "done"
                        ? tr("本工序已完成")
                        : tr("请先领取任务")}
            </p>
            <TaskActions {...p} op={op} />
          </>
        ) : session ? (
          <div className="toolbar apart">
            {tr("开工于")} {date(session.startedAt)}
            <Button
              variant="outline"
              onClick={async () => {
                const reason = await ask(tr("请填写暂停原因"), tr("暂停原因"));
                if (reason)
                  void run("pause", { ...payload, reason }).catch(() => {});
              }}
            >
              {tr("暂停作业")}
            </Button>
          </div>
        ) : (
          <Button
            variant="default"
            className="primary"
            onClick={() => run("start", payload).catch(() => {})}
          >
            {tr("开始作业")}
          </Button>
        )}
      </div>
      {allowed &&
        !op.isOutsource &&
        !["done", "locked"].includes(op.status) && (
          <form
            className="panel stack report-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const f = new FormData(e.currentTarget),
                get = (k: string) => String(f.get(k) ?? "");
              wait(true);
              try {
                const r = await run("report", {
                  ...payload,
                  ...entry.read(f),
                  lineId: get("line") || op.lineId,
                  startedAt: time(get("started")),
                  endedAt: time(get("ended")),
                  late: f.has("late"),
                });
                done(r.wageAmount ?? "0");
              } catch {
                /* Workspace shows the server response. */
              } finally {
                wait(false);
              }
            }}
          >
            <Label>
              {tr("机台")}
              <SelectField
                name="line"
                defaultValue={op.lineId ?? ""}
                disabled={!!op.lineId}
              >
                <Choice value="">{tr("选择机台")}</Choice>
                {d.lines.map((l) => (
                  <Choice value={l._id} key={l._id}>
                    {l.name}
                  </Choice>
                ))}
              </SelectField>
            </Label>
            {entry.fields}
            <Label>
              {tr("开始时间")}
              <DateField
                type="datetime-local"
                name="started"
                required={!session && op.wageMode === "time"}
              />
            </Label>
            <Label>
              {tr("结束时间（默认当前时间）")}
              <DateField type="datetime-local" name="ended" />
            </Label>
            {d.settings[0]?.allowLateReport && (
              <Label className="inline-check">
                <Checkbox name="late" />
                {tr("补报，提交主管审批")}
              </Label>
            )}
            <Button
              variant="default"
              disabled={busy || entry.invalid}
              className="primary"
            >
              {busy ? tr("正在提交…") : tr("提交报工")}
            </Button>
          </form>
        )}
    </div>
  );
}
