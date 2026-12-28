import { Button } from "./components/ui/button";
import { Label } from "./components/ui/label";
import { SelectField, Choice } from "./components/select-field";
import { Input } from "./components/ui/input";
import { useAsk } from "./Dialogs";
import { useRef, useState } from "react";
import { useKiosk } from "@arcubase-packages/kiosk-react";
import {
  ArrowLeft,
  CheckCircle,
  MonitorCog,
  ScanLine,
  UserRound,
} from "lucide-react";
import {
  type Props,
  type Doc,
  type Snapshot,
  OperationRejected,
} from "./types";
import { byId, date, has, ops, pct, Ring, Status, type Operation } from "./ui";
import { useReportFields } from "./Tasks";

const storageKey = "mes.kiosk.machine";
type Machine = Doc<"lines">;

export default function Kiosk(p: Props) {
  const { data: d, go } = p;
  const [machineId, choose] = useState(
    () => localStorage.getItem(storageKey) ?? "",
  );
  const machines = d.lines.filter((l) => l.kind === "machine");
  const machine = byId(machines, machineId);
  function select(id: string) {
    if (id) localStorage.setItem(storageKey, id);
    else localStorage.removeItem(storageKey);
    choose(id);
  }
  const back = () => go("/production/work-orders");
  if (!has(d, "operator", "supervisor"))
    return (
      <main className="mes station">
        <div className="panel stack">
          当前账号没有报工权限。
          <Button variant="outline" onClick={back}>
            返回桌面
          </Button>
        </div>
      </main>
    );
  if (machine)
    return (
      <Terminal
        key={machine._id}
        {...p}
        machine={machine}
        reset={() => select("")}
      />
    );
  return (
    <main className="mes station">
      <form
        className="panel stack station-center"
        onSubmit={(e) => {
          e.preventDefault();
          select(String(new FormData(e.currentTarget).get("line")));
        }}
      >
        <MonitorCog size={44} />
        <h2>工控工作站</h2>
        <p>本设备将记住机台，仅为当前登录人 {d.me.name} 报工。</p>
        <Label>
          固定机台
          <SelectField name="line" defaultValue="" required>
            <Choice value="" disabled>
              请选择机台
            </Choice>
            {machines.map((l) => (
              <Choice key={l._id} value={l._id}>
                {l.name}
              </Choice>
            ))}
          </SelectField>
        </Label>
        {!machines.length && <p>请先在基础数据中添加机台。</p>}
        <Button
          variant="default"
          className="primary"
          disabled={!machines.length}
        >
          进入工作站
        </Button>
        <Button variant="outline" type="button" onClick={back}>
          返回桌面
        </Button>
      </form>
    </main>
  );
}

function blocked(d: Snapshot, op: Operation, machine: Machine) {
  if (op.lineId && op.lineId !== machine._id)
    return (
      "派工机台不符，请前往 " + (byId(d.lines, op.lineId)?.name ?? "指定机台")
    );
  if (byId(d.workOrders, op.workOrderId)?.status !== "running")
    return "工单未在执行中";
  if (op.isOutsource) return "委外工序请通过委外收货登记";
  if (op.status === "locked") return "前道工序未完成";
  if (op.status === "done") return "本工序已完成";
  const permitted = byId(d.processes, op.processId)?.reporterIds;
  if (permitted && !permitted.includes(d.me.id))
    return "当前账号没有此工序的报工权限";
  if (op.assigneeMemberIds.length && !op.assigneeMemberIds.includes(d.me.id))
    return "任务已派给其他员工";
  if (!op.assigneeMemberIds.length && (!op.claimable || !has(d, "operator")))
    return "请先由主管分配任务";
  return "";
}

function Terminal({
  data: d,
  run,
  go,
  machine,
  reset,
}: Props & { machine: Machine; reset: () => void }) {
  const ask = useAsk();
  const [notice, tell] = useState("");
  const [success, setSuccess] = useState(false);
  const [busy, wait] = useState(false);
  const draft = useRef<Record<string, unknown>>({});
  async function send() {
    try {
      await run("report", draft.current);
      setSuccess(true);
      tell(
        "报工成功 · 良品 " +
          draft.current.goodQty +
          " · 不良 " +
          draft.current.defectQty,
      );
      return { status: "accepted" as const };
    } catch (e) {
      if (e instanceof OperationRejected)
        return { status: "rejected" as const, message: e.message };
      throw e;
    }
  }
  const station = useKiosk<{ id: string }>({
    load: async (code) => {
      tell("");
      setSuccess(false);
      const order = d.workOrders.find((o) => o.no === code);
      const steps = order ? ops(d, order._id) : [];
      const op =
        d.workOrderOperations.find((s) => s.qrCode === code) ??
        steps.find((s) => s.status !== "done" && s.status !== "locked") ??
        steps.at(-1);
      const reason = op
        ? blocked(d, op, machine)
        : "未找到任务，请核对编号或本人派工信息";
      if (!op || reason) {
        tell(reason);
        return null;
      }
      return { id: op._id };
    },
    submit: send,
    verify: send,
  });
  const op = byId(d.workOrderOperations, station.task?.id);
  const order = byId(d.workOrders, op?.workOrderId);
  const session = d.workSessions.find(
    (s) => s.operationId === op?._id && s.memberId === d.me.id && !s.endedAt,
  );
  const reason =
    op && order
      ? blocked(d, op, machine) ||
        (session && session.lineId !== machine._id
          ? "开工记录与当前机台不符，请先核对开工记录。"
          : "")
      : "任务已变更，请重新扫码";
  const locked = busy || station.phase !== "waiting";
  const payload = {
    operationId: op?._id,
    memberId: d.me.id,
    lineId: machine._id,
  };
  async function act(action: string) {
    if (busy) return;
    wait(true);
    try {
      await run(action, payload);
    } catch {
      /* Workspace shows the server response. */
    } finally {
      wait(false);
    }
  }
  return (
    <div className="mes station">
      <header className="toolbar apart">
        <div className="toolbar">
          <MonitorCog />
          <strong>工控工作站</strong>
          <span>{machine.name}</span>
        </div>
        <div className="toolbar">
          <UserRound />
          {d.me.name}
          <Button variant="outline" disabled={locked} onClick={reset}>
            切换机台
          </Button>
          <Button
            variant="outline"
            disabled={locked}
            onClick={() => go("/production/work-orders")}
          >
            <ArrowLeft />
            返回桌面
          </Button>
        </div>
      </header>
      {!station.task ? (
        <main className="panel station-center stack">
          <ScanLine size={58} />
          <h2>请扫描工单或工序码</h2>
          <p>使用扫码枪读取流转卡，或手动输入编号后按回车。</p>
          <Input
            autoFocus
            {...station.inputProps}
            aria-label="工单号或工序码"
            placeholder="工单号或工序码"
            autoComplete="off"
          />
          <Button
            variant="default"
            className="primary"
            disabled={
              !station.inputProps.value.trim() || station.inputProps.disabled
            }
            onClick={() => station.scan(station.inputProps.value)}
          >
            查询任务
          </Button>
          {notice && (
            <div
              role="status"
              className={success ? "station-success" : "danger"}
            >
              {success && <CheckCircle />}
              {notice}
            </div>
          )}
        </main>
      ) : (
        <main className="station-grid">
          <section className="panel stack">
            <div className="toolbar apart">
              <h2>当前任务</h2>
              {op && <Status value={op.status} />}
            </div>
            {op && order && (
              <>
                <div>
                  <p className="muted">
                    {order.no} · 工序 {op.seq}
                  </p>
                  <h2>{op.processName}</h2>
                  <p>{byId(d.items, order.itemId)?.name}</p>
                </div>
                <div className="toolbar apart">
                  <div>
                    <p className="muted">已完成 / 计划数量</p>
                    <strong>
                      {op.goodQty} / {op.planQty}
                    </strong>
                  </div>
                  <Ring rate={pct(op.goodQty, op.planQty)} />
                </div>
                {op.sopText && (
                  <p className="instruction">作业指导 · {op.sopText}</p>
                )}
                {session && <p>开工时间　{date(session.startedAt)}</p>}
              </>
            )}
            <Button
              variant="outline"
              disabled={busy || !station.canCancel}
              onClick={async () => {
                if (
                  session &&
                  !(await ask(
                    "返回扫码会清空本次填写的数量，已开工作业将继续计时。确认返回？",
                  ))
                )
                  return;
                station.cancel();
              }}
            >
              返回扫码
            </Button>
          </section>
          <section className="panel stack">
            <h2>生产报工</h2>
            {station.canVerify ? (
              <>
                <p role="alert" className="danger">
                  提交结果暂未确认。请恢复网络后核对本次提交，避免重新报工。
                </p>
                <Button
                  variant="default"
                  className="primary"
                  onClick={station.verify}
                >
                  核对本次提交
                </Button>
              </>
            ) : station.phase === "verifying" ||
              station.phase === "submitting" ? (
              <p role="status">正在确认报工结果…</p>
            ) : !op || reason ? (
              <p role="alert" className="danger">
                {reason}
              </p>
            ) : !op.assigneeMemberIds.length ? (
              <Button
                variant="default"
                className="primary"
                disabled={busy}
                onClick={() => act("claim")}
              >
                领取任务
              </Button>
            ) : !session ? (
              <>
                <p>请核对工单、工序与机台，开工后填写本次数量。</p>
                <Button
                  variant="default"
                  disabled={busy}
                  className="primary"
                  onClick={() => act("start")}
                >
                  开始作业
                </Button>
              </>
            ) : null}
            {op && !reason && session && (
              <fieldset
                disabled={!station.canSubmit}
                hidden={!station.canSubmit}
              >
                <Entry
                  key={session._id}
                  data={d}
                  op={op}
                  submit={(fields) => {
                    draft.current = {
                      ...payload,
                      sessionId: session._id,
                      ...fields,
                    };
                    station.submit();
                  }}
                />
              </fieldset>
            )}
            {station.phase === "active" && station.message && (
              <p className="danger">{station.message}</p>
            )}
          </section>
        </main>
      )}
    </div>
  );
}

function Entry({
  data,
  op,
  submit,
}: {
  data: Snapshot;
  op: Operation;
  submit: (fields: Record<string, unknown>) => void;
}) {
  const entry = useReportFields(data, op);
  return (
    <form
      className="stack"
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement)
          e.preventDefault();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!entry.invalid) submit(entry.read(new FormData(e.currentTarget)));
      }}
    >
      {entry.fields}
      <Button variant="default" className="primary" disabled={entry.invalid}>
        提交报工
      </Button>
    </form>
  );
}
