import {
  AsyncForm,
  AsyncButton,
  usePendingAction,
} from "./components/async-action";
import { appEn } from "./locales/app";
import { errorMessage } from "./locales/messages";
import { useI18n } from "./i18n";
import { defineSheet, field } from "@arcubase-packages/sheet-reader";
import { SheetReader } from "@arcubase-packages/sheet-reader-react";
import "@arcubase-packages/sheet-reader-react/styles.css";
import { Label } from "./components/ui/label";
import { Input } from "./components/ui/input";
import { SelectField, Choice } from "./components/select-field";
import { DateField } from "./components/date-field";
import { Checkbox } from "./components/ui/checkbox";
import { Button } from "./components/ui/button";
import { Badge } from "./components/ui/badge";
import { useAsk } from "./Dialogs";
import { useState } from "react";
import {
  Flag,
  Plus,
  Upload,
  Printer,
  ArrowLeft,
  Filter,
  Clock3,
} from "lucide-react";
import RouteEditor, { type Step } from "./RouteEditor";
import type { Props, Doc } from "./types";
import {
  PagePanel,
  PageHeader,
  byId,
  ops,
  person,
  late,
  pct,
  date,
  time,
  labels,
  has,
  Table,
  Status,
  Ring,
  Find,
  Modal,
  Empty,
  csv,
  type Operation,
  type Order,
} from "./ui";
import { TaskActions } from "./Tasks";
import { ReportLogs } from "./Reports";

function Create(p: Props & { close: () => void }) {
  const { t: tr } = useI18n();

  const { data: d, run, go } = p;
  const products = d.items.filter((i) => i.active && i.supplyType !== "buy");
  const [itemId, setItem] = useState<string>(products[0]?._id ?? ""),
    [qty, setQty] = useState("1");
  const [steps, setSteps] = useState<Step[]>([]),
    [saveTemplate, save] = useState(false);

  return (
    <Modal title={tr("创建工单")} close={p.close}>
      <AsyncForm
        className="stack"
        onSubmit={async (e) => {
          const f = new FormData(e.currentTarget);
          const val = (k: string) => String(f.get(k) ?? "").trim();

          try {
            const result = await run("createOrder", {
              itemId,
              planQty: qty,
              steps,
              urgent: f.has("urgent"),
              priority: +val("priority"),
              no: val("no") || undefined,
              remark: val("remark") || undefined,
              templateName: val("templateName") || undefined,
              planEnd: time(val("end")),
            });
            p.close();
            if (result.id) go("/production/work-orders/" + result.id);
          } catch {
            /* The application displays the server error. */
          }
        }}
      >
        <div className="fields">
          <Label>
            {tr("工单编号")}
            <Input name="no" placeholder={tr("留空自动生成")} />
          </Label>
          <Label>
            {tr("产品")}
            <SelectField
              required
              value={itemId}
              onValueChange={(next) => {
                setItem(next);
                setSteps([]);
              }}
            >
              {products.map((x) => (
                <Choice key={x._id} value={x._id}>
                  {x.code} · {x.name}
                </Choice>
              ))}
            </SelectField>
          </Label>
          <Label>
            {tr("计划数")}
            <Input
              type="number"
              step="any"
              min="0"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </Label>
          <Label>
            {tr("计划结束时间")}
            <DateField type="datetime-local" name="end" />
          </Label>
          <Label>
            {tr("优先级")}
            <Input
              name="priority"
              type="number"
              min="1"
              max="10"
              required
              defaultValue="5"
            />
          </Label>
          <Label className="inline-check">
            <Checkbox name="urgent" />
            {tr("加急工单")}
          </Label>
        </div>
        <RouteEditor
          data={d}
          itemId={itemId}
          planQty={qty}
          steps={steps}
          onChange={setSteps}
        />
        <div className="fields">
          <div>
            <Label className="inline-check">
              <Checkbox
                checked={saveTemplate}
                onCheckedChange={(next) => save(next === true)}
              />
              {tr("保存为模板")}
            </Label>
            {saveTemplate && (
              <Input
                required
                name="templateName"
                placeholder={tr("输入新模板名称")}
              />
            )}
          </div>
          <Label>
            {tr("备注")}
            <Input name="remark" />
          </Label>
        </div>
        <div className="toolbar right">
          <Button variant="outline" type="button" onClick={p.close}>
            {tr("取消")}
          </Button>
          <Button
            variant="default"
            className="primary"
            disabled={!steps.length}
          >
            {tr("确认创建")}
          </Button>
        </div>
      </AsyncForm>
    </Modal>
  );
}

function ImportOrders({ run, data }: Props) {
  const { t: tr, locale } = useI18n();

  const header = (key: keyof typeof appEn) =>
    field.string(tr(key)).aliases([locale === "en-US" ? key : appEn[key]]);
  const orderSheet = defineSheet({
    fields: {
      no: header("工单编号"),
      code: header("产品编号"),
      // Preserve the exact decimal text expected by the production mutation.
      planQty: header("计划数"),
    },
  });
  const orderImport = {
    ...orderSheet,
    async open(file: File, options: { signal: AbortSignal }) {
      if (file.size > 10 * 1024 * 1024)
        throw Error(tr("文件大小不能超过 10 MB"));
      return orderSheet.open(file, options);
    },
  };

  return (
    <SheetReader
      schema={orderImport}
      locale={locale === "en-US" ? "en" : "zh-CN"}
      title={tr("批量导入工单")}
      instructions={
        <>
          <p>
            {tr(
              "选择 XLSX 或 CSV 文件（不超过 10 MB），每次可导入 1 至 100 张工单。请确认产品已设置默认工艺路线。",
            )}
          </p>
          <Button
            variant="link"
            type="button"
            onClick={() =>
              csv(tr("导入工单模板"), [
                Object.values(orderSheet.fields).map((f) => f.label),
              ])
            }
          >
            {tr("下载 CSV 模板")}
          </Button>
        </>
      }
      onConfirm={async (sheet) => {
        const orders = [];
        const seen = new Set<string>();
        for await (const rows of sheet.batches(101)) {
          if (orders.length + rows.length > 100)
            throw Error(tr("单次最多导入 100 张工单"));
          for (const { data: row, rowNumber } of rows) {
            const no = row.no?.trim();
            const code = row.code?.trim();
            const planQty = row.planQty?.trim();
            const prefix = tr("第 {row} 行：", { row: rowNumber });
            if (!no || !code || !planQty)
              throw Error(
                prefix + tr("请检查工单编号、产品编号和计划数的映射与内容"),
              );
            if (seen.has(no)) throw Error(prefix + tr("工单编号重复：") + no);
            seen.add(no);
            if (!/^\d+(?:\.\d+)?$/.test(planQty) || !/[1-9]/.test(planQty))
              throw Error(prefix + tr("计划数必须为正数"));
            const product = data.items.find(
              (item) => item.code === code && item.active,
            );
            if (!product)
              throw Error(prefix + tr("产品不存在或已停用：") + code);
            orders.push({ no, itemId: product._id, planQty });
          }
        }
        if (!orders.length) throw Error(tr("请选择包含工单数据的工作表"));
        try {
          await run("createOrder", { orders });
        } catch (error) {
          if (error instanceof Error)
            throw new Error(errorMessage(tr, error.message));
          throw error;
        }
      }}
    >
      <Button variant="outline">
        <Upload />
        {tr("导入")}
      </Button>
    </SheetReader>
  );
}
const verbs: Record<string, string> = {
  release: "下发",
  finish: "结束",
  withdraw: "撤回",
  cancel: "取消工单",
  deleteOrder: "删除",
  urgent: "切换加急",
};
function Detail(p: Props & { o: Order; mobile: boolean }) {
  const { t: tr } = useI18n();

  const ask = useAsk();
  const { o, data: d, go, mobile, run } = p;
  const item = byId(d.items, o.itemId),
    stages = ops(d, o._id),
    logs = d.reportLogs.filter((l) => l.workOrderId === o._id);
  const [tab, setTab] = useState("生产进度");
  const bom: { lines: Doc<"bomLines">[]; baseQty: string } = JSON.parse(
    o.bomSnapshot || '{"lines":[],"baseQty":"1"}',
  );
  const buttons =
    o.status === "notStarted"
      ? ["release", "urgent", "cancel", "deleteOrder"]
      : o.status === "running"
        ? ["urgent", "withdraw", "finish", "cancel"]
        : [];
  const actions = (s: Operation) => <TaskActions {...p} op={s} />;
  return (
    <div className="stack">
      {!mobile && (
        <PageHeader
          title={tr("工单详情")}
          actions={
            <>
              <Button
                variant="outline"
                onClick={() => go("/production/work-orders")}
              >
                <ArrowLeft />
                {tr("返回工单")}
              </Button>
              {!!d.printTemplates.length && (
                <Button variant="outline" onClick={() => go("/print/" + o._id)}>
                  <Printer />
                  {tr("打印流转卡")}
                </Button>
              )}
            </>
          }
        />
      )}
      <div className="panel stack">
        <div className="toolbar">
          <h2>{o.no}</h2>
          <Status value={o.status} />
          {o.urgent && <Badge className="badge red">{tr("加急")}</Badge>}
        </div>
        <div className="order-info">
          <div>
            <small>{tr("产品信息")}</small>
            {item?.code} · {item?.name} {item?.spec}
          </div>
          <div>
            <small>{tr("完工数 / 计划数")}</small>
            {o.finishedQty} / {o.planQty} {item?.unit}
          </div>
          <div className={late(o) ? "danger" : ""}>
            <small>{tr("计划结束时间")}</small>
            {date(o.planEnd)}
          </div>
          <div>
            <small>{tr("优先级")}</small>
            {o.priority}
          </div>
        </div>
        {o.remark && <p>{o.remark}</p>}
        <div className="toolbar">
          {buttons
            .filter(
              (a) =>
                has(d, "planner") ||
                (["urgent", "finish", "release"].includes(a) &&
                  has(d, "supervisor")),
            )
            .map((a) => (
              <AsyncButton
                variant="outline"
                key={a}
                className={a === "release" ? "primary" : ""}
                onClick={async () => {
                  if (
                    a !== "urgent" &&
                    !(await ask(
                      tr("确认{action} {no}？", {
                        action: tr(verbs[a]),
                        no: o.no,
                      }),
                    ))
                  )
                    return;
                  await run(a, { workOrderId: o._id })
                    .then(() => {
                      if (a === "deleteOrder") go("/production/work-orders");
                    })
                    .catch(() => {});
                }}
              >
                {a === "urgent"
                  ? o.urgent
                    ? tr("取消加急")
                    : tr("加急")
                  : tr(verbs[a])}
              </AsyncButton>
            ))}
        </div>
      </div>
      <div className="panel stack">
        <div className="tabs">
          {["生产进度", "用料清单", "报工记录", "生产履历"].map((t) => (
            <Button
              variant="outline"
              aria-pressed={t === tab}
              key={t}
              className={t === tab ? "active" : ""}
              onClick={() => setTab(t)}
            >
              {tr(t)}
            </Button>
          ))}
        </div>
        {tab === "生产进度" &&
          (mobile ? (
            <div className="stack">
              {stages.map((s) => (
                <div className="ticket" key={s._id}>
                  <div className="toolbar apart">
                    <h3>
                      {s.seq}. {s.processName}
                    </h3>
                    <Status value={s.status} />
                    <Ring rate={pct(s.goodQty, s.planQty)} />
                  </div>
                  <p>
                    {tr("计划")} {s.planQty} {tr("良品")} {s.goodQty}{" "}
                    {tr("不良")} {s.defectQty}
                  </p>
                  <p>
                    {byId(d.lines, s.lineId)?.name ?? tr("待定机台")} ·{" "}
                    {s.assigneeMemberIds
                      .map((id) => person(tr, d, id))
                      .join(tr("、")) || tr("未分配")}
                  </p>
                  {actions(s)}
                </div>
              ))}
            </div>
          ) : (
            <Table
              title="工序任务"
              rows={stages}
              cols={[
                ["工序", (s) => s.seq + " · " + s.processName],
                [
                  "状态",
                  (s) => <Status value={s.status} />,
                  (s) => tr(labels[s.status]),
                ],
                ["计划数", (s) => s.planQty],
                ["良品数", (s) => s.goodQty],
                ["不良数", (s) => s.defectQty],
                [
                  "分配人",
                  (s) =>
                    s.assigneeMemberIds
                      .map((id) => person(tr, d, id))
                      .join(tr("、")) || tr("未分配"),
                ],
                ["机台", (s) => byId(d.lines, s.lineId)?.name],
                [
                  "计划时间",
                  (s) => date(s.planStart) + " ~ " + date(s.planEnd),
                ],
                ["工序码", (s) => s.qrCode],
                ["操作", actions],
              ]}
            />
          ))}
        {tab === "用料清单" && (
          <Table
            title="用料清单"
            rows={bom.lines}
            cols={[
              ["物料", (l) => byId(d.items, l.componentItemId)?.name],
              ["基准数量", () => bom.baseQty],
              ["用量", (l) => l.qtyPer],
              ["损耗率", (l) => Number(l.scrapRate) * 100 + "%"],
              [
                "领料方式",
                (l) =>
                  l.issueMethod === "pick" ? tr("手工领料") : tr("报工扣料"),
              ],
            ]}
          />
        )}
        {tab === "报工记录" && <ReportLogs {...p} logs={logs} />}
        {tab === "生产履历" && (
          <ol className="timeline">
            {[
              [o.createdAt, tr("创建工单")],
              [o.actualStart, tr("下发工单")],
              [o.actualEnd, tr(labels[o.status])],
              ...d.operationAssignments
                .filter((a) => stages.some((s) => s._id === a.operationId))
                .map((a) => [
                  a.assignedAt,
                  person(tr, d, a.memberId) +
                    (a.claimed ? tr(" 领取 ") : tr(" 获派 ")) +
                    byId(stages, a.operationId)?.processName,
                ]),
              ...d.workSessions
                .filter((a) => stages.some((s) => s._id === a.operationId))
                .map((a) => [
                  a.startedAt,
                  person(tr, d, a.memberId) +
                    tr(" 开工 · ") +
                    byId(stages, a.operationId)?.processName,
                ]),
              ...logs.map((l) => [
                l.createdAt,
                person(tr, d, l.memberId) +
                  " · " +
                  byId(stages, l.operationId)?.processName +
                  tr(" 良品 ") +
                  l.goodQty +
                  tr("，不良 ") +
                  l.defectQty +
                  (l.reversed ? tr("（已冲销）") : ""),
              ]),
            ]
              .filter((a) => a[0])
              .sort((a, b) => Number(b[0]) - Number(a[0]))
              .map(([t, msg], i) => (
                <li key={i}>
                  <time>{date(Number(t))}</time>
                  {msg}
                </li>
              ))}
          </ol>
        )}
      </div>
    </div>
  );
}

export default function Orders(p: Props) {
  const { t: tr } = useI18n();

  const ask = useAsk();
  const batch = usePendingAction();
  const { data: d, path, go, run } = p;
  const mobile = path.startsWith("/m/"),
    base = mobile ? "/m/work-orders" : "/production/work-orders";
  const [tab, setTab] = useState("全部工单"),
    [status, setStatus] = useState(""),
    [q, search] = useState(""),
    [sort, setSort] = useState("最新创建"),
    [creating, setCreating] = useState(false),
    [selected, select] = useState<string[]>([]),
    [over, filter] = useState(false);
  const detail = byId(d.workOrders, path.split("/")[3]);
  if (detail) return <Detail {...p} o={detail} mobile={mobile} />;
  const item = (o: Order) => byId(d.items, o.itemId);
  const all = d.workOrders.filter(
    (o) =>
      (tab === "全部工单" ||
        (tab === "加急单" ? o.urgent : o.status === "running")) &&
      (!over || late(o)) &&
      [o.no, item(o)?.code, item(o)?.name].some((s) =>
        s?.toLowerCase().includes(q.toLowerCase()),
      ),
  );
  const rows = all
    .filter((o) => !status || o.status === status)
    .sort((a, b) =>
      sort === "最新创建"
        ? b.createdAt - a.createdAt
        : sort === "优先级"
          ? b.priority - a.priority
          : (a.planEnd ?? Infinity) - (b.planEnd ?? Infinity),
    );
  const view = (o: Order) => go(base + "/" + o._id);
  const progress = (o: Order) => (
    <div className="steps">
      {ops(d, o._id).map((s) => (
        <Button
          variant="outline"
          key={s._id}
          title={s.processName + " · " + s.goodQty + "/" + s.planQty}
          onClick={() =>
            go(mobile ? base + "/" + o._id : "/production/reports/" + s._id)
          }
        >
          <Ring rate={pct(s.goodQty, s.planQty)} />
          <small>{s.processName}</small>
        </Button>
      ))}
    </div>
  );
  const code = (o: Order) => (
    <Button variant="outline" className="link" onClick={() => view(o)}>
      {o.urgent && <Flag size={13} className="danger" fill="currentColor" />}
      {o.no}
    </Button>
  );
  const planner = has(d, "planner");
  const filters = (
    <>
      <div className="pills">
        {["", "notStarted", "running", "finished", "cancelled"].map((st) => (
          <Button
            variant="outline"
            aria-pressed={st === status}
            key={st}
            className={st === status ? "active" : ""}
            onClick={() => {
              setStatus(st);
              select([]);
            }}
          >
            {tr(labels[st] ?? "全部")}{" "}
            <b>{all.filter((o) => !st || o.status === st).length}</b>
          </Button>
        ))}
      </div>
      <div className="toolbar">
        <Find
          value={q}
          set={(v) => {
            search(v);
            select([]);
          }}
        />
        <Button
          variant="outline"
          className={over ? "primary" : ""}
          onClick={() => {
            filter(!over);
            select([]);
          }}
        >
          <Filter />
          {tr("逾期")}
        </Button>
        <SelectField
          aria-label={tr("排序")}
          value={sort}
          onValueChange={(next) => setSort(next)}
        >
          {["最新创建", "优先级", "计划结束时间"].map((x) => (
            <Choice key={x} value={x}>
              {tr(x)}
            </Choice>
          ))}
        </SelectField>
      </div>
    </>
  );
  const toolbar = (
    <>
      {!!selected.length && (
        <>
          {!!d.printTemplates.length && (
            <Button
              variant="outline"
              onClick={() => go("/print/" + selected.join(","))}
            >
              <Printer />
              {tr("批量打印 ({count})", { count: selected.length })}
            </Button>
          )}
          {planner && (
            <SelectField
              aria-label={tr("批量操作")}
              value=""
              disabled={batch.pending}
              onValueChange={(key) =>
                batch.perform(async () => {
                  if (
                    key &&
                    (await ask(
                      tr("确认对 {count} 张工单执行{action}？", {
                        count: selected.length,
                        action: tr(verbs[key]),
                      }),
                    ))
                  ) {
                    await run(key, { workOrderIds: selected })
                      .then(() => select([]))
                      .catch(() => {});
                  }
                })
              }
            >
              <Choice value="">
                {batch.pending ? tr("正在提交…") : tr("批量操作")}
              </Choice>
              {Object.entries(verbs).map(([k, v]) => (
                <Choice value={k} key={k}>
                  {tr(v)}
                </Choice>
              ))}
            </SelectField>
          )}
        </>
      )}
    </>
  );
  return (
    <PagePanel
      mobile={mobile}
      className={mobile ? "mobile-orders" : "order-list"}
      title={tr("工单")}
      actions={
        planner && (
          <>
            <Button
              variant="default"
              className="primary"
              onClick={() => setCreating(true)}
            >
              <Plus />
              {tr("创建工单")}
            </Button>
            <ImportOrders {...p} />
          </>
        )
      }
    >
      {creating && <Create {...p} close={() => setCreating(false)} />}
      {!mobile && (
        <div className="tabs">
          {["全部工单", "执行工单", "加急单"].map((t) => (
            <Button
              variant="outline"
              aria-pressed={tab === t}
              className={tab === t ? "active" : ""}
              key={t}
              onClick={() => {
                setTab(t);
                setStatus("");
                select([]);
              }}
            >
              {tr(t)}
            </Button>
          ))}
        </div>
      )}
      {mobile && <div className="toolbar apart">{filters}</div>}
      {mobile ? (
        <>
          {!rows.length && <Empty />}
          {rows.map((o) => (
            <article className="ticket" key={o._id}>
              <div className="toolbar apart">
                {code(o)}
                <Status value={o.status} />
              </div>
              <h3>
                {item(o)?.name} · {item(o)?.code}
              </h3>
              <p className={late(o) ? "danger" : ""}>
                <Clock3 size={14} /> {date(o.planEnd)} {tr("完成")}{" "}
                {o.finishedQty}/{o.planQty}
              </p>
              {progress(o)}
            </article>
          ))}
        </>
      ) : (
        <Table
          title="工单"
          rows={rows}
          chosen={selected}
          select={planner || d.printTemplates.length ? select : undefined}
          actions={
            <>
              {filters}
              {toolbar}
            </>
          }
          cols={[
            ["工单编号", code, (o) => o.no],
            [
              "产品名称",
              (o) => (
                <>
                  <b>{item(o)?.name}</b>
                  <small>
                    {item(o)?.code} · {o.planQty} {item(o)?.unit}
                  </small>
                </>
              ),
              (o) => item(o)?.name ?? "",
            ],
            [
              "计划结束时间",
              (o) => (
                <span className={late(o) ? "order-due danger" : "order-due"}>
                  {date(o.planEnd)} {late(o) && tr("逾期")}
                </span>
              ),
              (o) => date(o.planEnd),
            ],
            [
              "状态",
              (o) => <Status value={o.status} />,
              (o) => tr(labels[o.status]),
            ],
            [
              "工单进度",
              progress,
              (o) =>
                ops(d, o._id)
                  .map(
                    (s) =>
                      s.processName + " " + pct(s.goodQty, s.planQty) + "%",
                  )
                  .join(" / "),
            ],
            [
              "操作",
              (o) => (
                <div className="toolbar">
                  <Button
                    variant="outline"
                    className="link"
                    onClick={() => view(o)}
                  >
                    {tr("查看")}
                  </Button>
                  {!!d.printTemplates.length && (
                    <Button
                      variant="outline"
                      className="link"
                      onClick={() => go("/print/" + o._id)}
                    >
                      {tr("打印")}
                    </Button>
                  )}
                </div>
              ),
            ],
          ]}
        />
      )}
    </PagePanel>
  );
}
