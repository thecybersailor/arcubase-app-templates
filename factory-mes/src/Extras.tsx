import { useQuery } from "arcubase/react";
import { api } from "../arcubase/_generated/api";
import { Choice, SelectField } from "./components/select-field";
import { Label } from "./components/ui/label";
import { Input } from "./components/ui/input";
import { Checkbox } from "./components/ui/checkbox";
import { Button } from "./components/ui/button";
import {
  Table as DataTable,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "./components/ui/table";
import { Textarea } from "./components/ui/textarea";
import { useState, type FormEvent } from "react";
import type { Doc, Props, Snapshot } from "./types";
import { PagePanel, PageHeader, Panel, byId, has, Modal, Table } from "./ui";
import RouteEditor, { routeSteps, type Step } from "./RouteEditor";
import Secondary from "./Secondary";
import { Plus, Trash2 } from "lucide-react";
const labels: Record<string, string> = {
  items: "产品与物料",
  processes: "工序",
  routings: "工艺路线",
  rates: "工价配置",
  defectReasons: "不良原因",
  warehouses: "仓库",
  partners: "往来单位",
  lines: "产线与机台",
  boms: "物料清单",
  raw: "原料",
  semi: "半成品",
  finished: "成品",
  auxiliary: "辅料",
  line: "产线",
  machine: "机台",
  outsource: "委外",
  buy: "采购",
  make: "自制",
  customer: "客户",
  supplier: "供应商",
  outsourcer: "外协厂",
  piece: "计件",
  time: "计时",
  pick: "领料",
  backflush: "报工扣料",
};
const choices = (keys: string[]) =>
  keys.map((k) => (
    <Choice value={k} key={k}>
      {labels[k]}
    </Choice>
  ));
const options = (rows: { _id: string; name: string }[]) =>
  rows.map((r) => (
    <Choice key={r._id} value={r._id}>
      {r.name}
    </Choice>
  ));
type Master =
  | "items"
  | "processes"
  | "routings"
  | "rates"
  | "defectReasons"
  | "warehouses"
  | "partners"
  | "lines"
  | "boms";
type Row = { [K in Master]: Doc<K> }[Master];
const bool = (f: FormData, k: string) => f.has(k);
function Field({
  name,
  label,
  value = "",
  number = false,
  required = true,
}: {
  name: string;
  label: string;
  value?: string;
  number?: boolean;
  required?: boolean;
}) {
  return (
    <Label>
      {label}
      <Input
        name={name}
        type={number ? "number" : "text"}
        min={number ? 0 : undefined}
        step={number ? "any" : undefined}
        defaultValue={value}
        required={required}
      />
    </Label>
  );
}
function Settings({ data: d, run }: Props) {
  const s = d.settings[0];
  const [notice, set] = useState("");
  return (
    <div className="stack">
      <PageHeader title="系统设置" />
      <Panel className="stack">
        <h2>工厂与报工规则</h2>
        <form
          key={s.version}
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            await run("settings", {
              factoryName: f.get("factoryName"),
              version: s.version,
              overReportRatio: f.get("overReportRatio"),
              ...Object.fromEntries(
                [
                  "allowOverReport",
                  "allowLateReport",
                  "requireReportApproval",
                  "backflushOnReport",
                ].map((k) => [k, bool(f, k)]),
              ),
            });
            set("设置已保存");
          }}
        >
          <fieldset className="fields" disabled={!has(d, "admin")}>
            <Field label="工厂名称" name="factoryName" value={s.factoryName} />
            <Field
              label="允许超出比例（0.05 代表 5%）"
              name="overReportRatio"
              number
              value={s.overReportRatio}
            />
            {(
              [
                ["allowOverReport", "不限制工序超计划报工"],
                ["allowLateReport", "允许补报，补报必须审批"],
                ["requireReportApproval", "所有报工都需审批"],
                ["backflushOnReport", "报工时按物料清单自动扣料"],
              ] as const
            ).map(([k, l]) => (
              <Label key={k} className="inline-check">
                <Checkbox name={k} defaultChecked={s[k]} />
                {l}
              </Label>
            ))}
          </fieldset>
          {has(d, "admin") && (
            <div className="toolbar">
              <Button variant="default" className="primary">
                保存设置
              </Button>
              {notice}
            </div>
          )}
        </form>
      </Panel>
      <Panel className="stack">
        <h2>成员与岗位</h2>
        <DataTable>
          <TableHeader>
            <TableRow>
              <TableHead>姓名</TableHead>
              <TableHead>岗位</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.members.map((m) => (
              <TableRow key={m.id}>
                <TableCell>{m.name}</TableCell>
                <TableCell>
                  {m.roles
                    ?.map(
                      (r: string) =>
                        ({
                          admin: "管理员",
                          planner: "计划员",
                          supervisor: "车间主管",
                          operator: "操作工",
                          warehouse: "仓管员",
                          finance: "财务",
                          qc: "质检员",
                          sales: "销售",
                        })[r] ?? r,
                    )
                    .join("、")}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </DataTable>
      </Panel>
    </div>
  );
}
function Edit({
  data: d,
  run,
  table,
  rowId,
  close,
}: Props & { table: Master; rowId: string; close: () => void }) {
  const proc = byId(d.processes, rowId),
    item = byId(d.items, rowId),
    rate = byId(d.rates, rowId),
    route = byId(d.routings, rowId),
    bom = byId(d.boms, rowId);
  const base = proc ?? item ?? route;
  const [steps, setSteps] = useState<Step[]>(() => routeSteps(d, rowId));
  const [fields, setFields] = useState(proc?.fields ?? []);
  const [restricted, restrict] = useState(!!proc?.reporterIds);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(proc?.wageMode ?? rate?.wageMode ?? "piece");
  const [lines, setLines] = useState(() =>
    d.bomLines
      .filter((l) => l.bomId === rowId)
      .map((l) => ({
        componentItemId: String(l.componentItemId),
        qtyPer: l.qtyPer,
        scrapRate: l.scrapRate,
        issueMethod: String(l.issueMethod),
        operationSeq: l.operationSeq ?? 1,
      })),
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const args: Record<string, unknown> = {
      ...Object.fromEntries(f),
      table,
      id: rowId || undefined,
    };
    if (table === "processes")
      Object.assign(args, {
        fields,
        reporterIds: restricted ? f.getAll("reporterIds") : undefined,
        defectReasonIds: f.getAll("defectReasonIds"),
        isOutsource: f.has("isOutsource"),
        needInspection: f.has("needInspection"),
      });
    if (table === "routings") args.steps = steps;
    if (table === "boms") args.lines = lines;
    setBusy(true);
    try {
      await run("master", args);
      close();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const [message, setMessage] = useState("");
  return (
    <Modal title={(rowId ? "编辑" : "新建") + labels[table]} close={close}>
      <form className="stack" onSubmit={submit}>
        <div className="fields">
          {!["boms", "rates", "lines", "partners"].includes(table) && (
            <Field
              label="编号（留空自动生成）"
              name="code"
              required={false}
              value={base?.code}
            />
          )}
          {!["boms", "rates"].includes(table) && (
            <Field label="名称" name="name" value={base?.name} />
          )}
          {table === "items" && (
            <>
              <Field
                label="规格"
                name="spec"
                value={item?.spec}
                required={false}
              />
              <Field label="单位" name="unit" value={item?.unit ?? "件"} />
              <Label>
                产品类型
                <SelectField name="kind" defaultValue={item?.kind}>
                  {choices(["finished", "semi", "raw", "auxiliary"])}
                </SelectField>
              </Label>
              <Label>
                供给方式
                <SelectField name="supplyType" defaultValue={item?.supplyType}>
                  {choices(["make", "buy", "outsource"])}
                </SelectField>
              </Label>
              <Label>
                默认工艺路线
                <SelectField
                  name="defaultRoutingId"
                  defaultValue={item?.defaultRoutingId}
                >
                  <Choice value="">创建工单时选择</Choice>
                  {options(d.routings)}
                </SelectField>
              </Label>
              <Label>
                默认仓库
                <SelectField
                  required
                  name="defaultWarehouseId"
                  defaultValue={item?.defaultWarehouseId}
                >
                  {options(d.warehouses)}
                </SelectField>
              </Label>
              <Field
                name="safetyStock"
                label="安全库存"
                value={item?.safetyStock ?? "0"}
                number
              />
            </>
          )}
          {table === "partners" && (
            <Label>
              类型
              <SelectField name="kind">
                {choices(["customer", "supplier", "outsourcer"])}
              </SelectField>
            </Label>
          )}
          {table === "warehouses" && (
            <Label>
              仓库类型
              <SelectField name="kind">
                {choices(["raw", "semi", "finished", "line", "outsource"])}
              </SelectField>
            </Label>
          )}
          {table === "lines" && (
            <>
              <Label>
                类型
                <SelectField name="kind">
                  {choices(["machine", "line"])}
                </SelectField>
              </Label>
              <Label>
                车间
                <SelectField name="workshopId">
                  {options(d.workshops)}
                </SelectField>
              </Label>
            </>
          )}
          {["boms", "rates"].includes(table) && (
            <Label>
              产品
              <SelectField
                required
                name="itemId"
                defaultValue={rate?.itemId ?? bom?.itemId}
              >
                {options(d.items)}
              </SelectField>
            </Label>
          )}
          {table === "boms" && (
            <Field
              label="基准数量"
              name="baseQty"
              number
              value={bom?.baseQty ?? "1"}
            />
          )}
          {table === "rates" && (
            <Label>
              工序
              <SelectField
                name="processId"
                required
                defaultValue={rate?.processId}
              >
                {options(d.processes)}
              </SelectField>
            </Label>
          )}
          {["processes", "rates"].includes(table) && (
            <>
              <Label>
                计价方式
                <SelectField
                  name="wageMode"
                  value={mode}
                  onValueChange={(next) => setMode(next as typeof mode)}
                >
                  {choices(["piece", "time"])}
                </SelectField>
              </Label>
              <Field
                number
                name="pieceRate"
                label="计件单价（元 / 件）"
                value={proc?.pieceRate ?? rate?.pieceRate ?? "0"}
              />
              <Field
                number
                name="hourRate"
                label="计时单价（元 / 小时）"
                value={proc?.hourRate ?? rate?.hourRate ?? "0"}
              />
            </>
          )}
          {table === "processes" && (
            <>
              <Field
                name="reportRatio"
                number
                label="默认报工数配比"
                value={proc?.reportRatio ?? "1"}
              />
              <Label className="inline-check">
                <Checkbox
                  name="isOutsource"
                  defaultChecked={proc?.isOutsource}
                />
                委外工序
              </Label>
              <Label className="inline-check">
                <Checkbox
                  name="needInspection"
                  defaultChecked={proc?.needInspection}
                />
                标记需检验（不限制报工，质检单独登记）
              </Label>
            </>
          )}
        </div>
        {table === "processes" && (
          <>
            <Label>
              作业指导书（SOP）
              <Textarea
                name="sopText"
                defaultValue={proc?.sopText}
                maxLength={1024}
              />
            </Label>
            <fieldset className="stack">
              <legend>报工权限</legend>
              <Label className="inline-check">
                <Checkbox
                  checked={restricted}
                  onCheckedChange={(next) => restrict(next === true)}
                />
                仅允许指定人员报工
              </Label>
              {restricted && (
                <div className="toolbar">
                  {d.members.map((m) => (
                    <Label key={m.id} className="inline-check">
                      <Checkbox
                        name="reporterIds"
                        value={m.id}
                        defaultChecked={proc?.reporterIds?.includes(m.id)}
                      />
                      {m.name}
                    </Label>
                  ))}
                </div>
              )}
            </fieldset>
            <fieldset>
              <legend>适用不良品项</legend>
              <div className="toolbar">
                {d.defectReasons.map((r) => (
                  <Label key={r._id} className="inline-check">
                    <Checkbox
                      name="defectReasonIds"
                      value={r._id}
                      defaultChecked={
                        proc?.defectReasonIds?.includes(r._id) ?? true
                      }
                    />
                    {r.name}
                  </Label>
                ))}
              </div>
            </fieldset>
            <div className="toolbar apart">
              <b>工序采集数据</b>
              <Button
                variant="outline"
                type="button"
                onClick={() =>
                  setFields([
                    ...fields,
                    { name: "", kind: "text", required: false, options: [] },
                  ])
                }
              >
                <Plus />
                添加采集项
              </Button>
            </div>
            {fields.map((f, i) => {
              const patch = (p: Partial<typeof f>) =>
                setFields(fields.map((v, j) => (j === i ? { ...v, ...p } : v)));
              return (
                <div key={i} className="toolbar">
                  <Input
                    required
                    placeholder="字段名称"
                    value={f.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                  <SelectField
                    value={f.kind}
                    onValueChange={(next) =>
                      patch({ kind: next as typeof f.kind })
                    }
                  >
                    <Choice value="text">文本</Choice>
                    <Choice value="number">数字</Choice>
                    <Choice value="choice">单选</Choice>
                    <Choice value="time">日期时间</Choice>
                  </SelectField>
                  {f.kind === "choice" && (
                    <Input
                      required
                      placeholder="选项用逗号分隔"
                      value={f.options.join("，")}
                      onChange={(e) =>
                        patch({ options: e.target.value.split(/[,，]/) })
                      }
                    />
                  )}
                  <Label className="inline-check">
                    <Checkbox
                      checked={f.required}
                      onCheckedChange={(next) =>
                        patch({ required: next === true })
                      }
                    />
                    必填
                  </Label>
                  <Button
                    variant="outline"
                    type="button"
                    aria-label="移除采集项"
                    onClick={() => setFields(fields.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
          </>
        )}
        {table === "routings" && (
          <RouteEditor
            data={d}
            itemId=""
            planQty=""
            steps={steps}
            onChange={setSteps}
            editing={rowId}
          />
        )}
        {table === "boms" && (
          <>
            <Button
              variant="outline"
              type="button"
              onClick={() =>
                setLines([
                  ...lines,
                  {
                    componentItemId: "",
                    qtyPer: "1",
                    scrapRate: "0",
                    issueMethod: "backflush",
                    operationSeq: 1,
                  },
                ])
              }
            >
              添加用料
            </Button>
            {lines.map((l, i) => {
              const patch = (p: Partial<typeof l>) =>
                setLines(lines.map((v, j) => (j === i ? { ...v, ...p } : v)));
              return (
                <div className="fields panel" key={i}>
                  <Label>
                    物料
                    <SelectField
                      required
                      value={l.componentItemId}
                      onValueChange={(next) => patch({ componentItemId: next })}
                    >
                      <Choice value="">选择物料</Choice>
                      {options(d.items)}
                    </SelectField>
                  </Label>
                  <Label>
                    发料方式
                    <SelectField
                      value={l.issueMethod}
                      onValueChange={(next) => patch({ issueMethod: next })}
                    >
                      {choices(["pick", "backflush"])}
                    </SelectField>
                  </Label>
                  {(["qtyPer", "scrapRate", "operationSeq"] as const).map(
                    (k, j) => (
                      <Label key={k}>
                        {["用量", "损耗比例", "投料工序序号"][j]}
                        <Input
                          type="number"
                          min={j === 2 ? 1 : 0}
                          step={j === 2 ? 1 : "any"}
                          required
                          value={l[k]}
                          onChange={(e) =>
                            patch({
                              [k]:
                                j === 2
                                  ? Number(e.target.value)
                                  : e.target.value,
                            })
                          }
                        />
                      </Label>
                    ),
                  )}
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => setLines(lines.filter((_, j) => i !== j))}
                  >
                    移除用料
                  </Button>
                </div>
              );
            })}
          </>
        )}
        {message && <p className="danger">{message}</p>}
        <div className="toolbar right">
          <Button variant="outline" type="button" onClick={close}>
            取消
          </Button>
          <Button variant="default" className="primary" disabled={busy}>
            保存
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function details(d: Snapshot, r: Row) {
  if ("processId" in r)
    return (
      byId(d.processes, r.processId)?.name +
      " · " +
      labels[r.wageMode] +
      " ¥" +
      (r.wageMode === "time" ? r.hourRate : r.pieceRate)
    );
  if ("supplyType" in r)
    return [
      r.spec,
      labels[r.kind],
      labels[r.supplyType],
      byId(d.routings, r.defaultRoutingId)?.name,
    ]
      .filter(Boolean)
      .join(" · ");
  if ("reportRatio" in r)
    return (
      labels[r.wageMode] +
      " · 配比 " +
      r.reportRatio +
      " · " +
      (r.reporterIds ? r.reporterIds.length + " 人可报工" : "按岗位报工") +
      " · " +
      (r.fields?.length ?? 0) +
      " 项采集"
    );
  if ("baseQty" in r)
    return d.bomLines
      .filter((l) => l.bomId === r._id)
      .map((l) => byId(d.items, l.componentItemId)?.name + " × " + l.qtyPer)
      .join("、");
  if ("kind" in r) return labels[r.kind];
  if ("active" in r) return r.active ? "启用" : "停用";
  return routeSteps(d, r._id)
    .map((s) => byId(d.processes, s.processId)?.name + " × " + s.reportRatio)
    .join(" → ");
}
function Messages({ run }: Pick<Props, "run">) {
  const [history, setHistory] = useState<string[]>([]);
  const result = useQuery(api.mes.messages, { cursor: history.at(-1) ?? null });
  const next = result?.next;
  return (
    <PagePanel title="消息中心">
      {!result ? "正在读取消息…" : !result.page.length && "暂无消息"}
      {result?.page.map((m) => (
        <div key={m.id} className="toolbar apart">
          <span>{m.title}</span>
          {m.read ? (
            "已读"
          ) : (
            <Button
              variant="outline"
              onClick={() => void run("read", { id: m.id }).catch(() => {})}
            >
              标为已读
            </Button>
          )}
        </div>
      ))}
      {(history.length > 0 || next) && (
        <div className="toolbar">
          <Button
            variant="outline"
            disabled={!history.length}
            onClick={() => setHistory(history.slice(0, -1))}
          >
            上一页
          </Button>
          <Button
            variant="outline"
            disabled={!next}
            onClick={() => next && setHistory([...history, next])}
          >
            下一页
          </Button>
        </div>
      )}
    </PagePanel>
  );
}

export default function Extras(p: Props) {
  const { path, data: d, run } = p;
  const [editing, set] = useState<string | null>(null);
  if (path === "/settings") return <Settings {...p} />;
  if (path === "/messages") return <Messages run={run} />;
  if (!path.startsWith("/master/")) return <Secondary {...p} />;
  const table = path
    .split("/")[2]
    .replace("defect-reasons", "defectReasons") as Master;
  if (!Object.hasOwn(labels, table) || !Array.isArray(d[table]))
    return <p>该页面不存在</p>;
  const rows: Row[] =
    table === "boms" ? d.boms.filter((b) => b.active) : d[table];
  return (
    <PagePanel
      title={labels[table] + " · " + rows.length}
      actions={
        has(d, "admin") && (
          <Button variant="default" className="primary" onClick={() => set("")}>
            <Plus />
            新建{labels[table]}
          </Button>
        )
      }
    >
      {table === "rates" && (
        <p className="muted">
          新建工单时优先匹配产品与工序的组合工价，未配置时采用工序默认工价。
        </p>
      )}
      <Table
        rows={rows}
        title={labels[table]}
        cols={[
          [
            "编号",
            (r) =>
              "code" in r
                ? r.code
                : "itemId" in r
                  ? byId(d.items, r.itemId)?.code
                  : "—",
          ],
          [
            "名称",
            (r) => ("name" in r ? r.name : byId(d.items, r.itemId)?.name),
          ],
          ["配置", (r) => details(d, r)],
          [
            "操作",
            (r) =>
              has(d, "admin") &&
              ["items", "boms", "processes", "routings", "rates"].includes(
                table,
              ) ? (
                <Button
                  variant="outline"
                  className="link"
                  onClick={() => set(r._id)}
                >
                  编辑
                </Button>
              ) : null,
          ],
        ]}
      />
      {editing !== null && (
        <Edit {...p} table={table} rowId={editing} close={() => set(null)} />
      )}
    </PagePanel>
  );
}
