import { useI18n } from "./i18n";
import {
  PageHeader,
  Panel,
  Toolbar,
  MetricTray,
} from "./components/workspace-layout";
export { PageHeader, Panel, Toolbar };
import { Badge } from "./components/ui/badge";
import { Input } from "./components/ui/input";
import { Button } from "./components/ui/button";
import { Label } from "./components/ui/label";
import { Checkbox } from "./components/ui/checkbox";
import {
  Table as DataTable,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "./components/ui/table";
import { SelectField, Choice } from "./components/select-field";
import { Modal } from "./Dialogs";
import { useEffect, useState, type ReactNode } from "react";
import {
  type LucideIcon,
  Check,
  Columns3,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  Inbox,
} from "lucide-react";
import type { Doc, Snapshot } from "./types";

export type Operation = Doc<"workOrderOperations">;
export type Order = Doc<"workOrders">;
export type Log = Doc<"reportLogs">;
export const has = (d: Snapshot, ...roles: string[]) =>
  d.me.roles.some((x) => x === "admin" || roles.includes(x));
export const byId = <T extends { _id: string }>(a: T[], id?: string) =>
  a.find((x) => x._id === id);
export const person = (
  tr: ReturnType<typeof useI18n>["t"],
  d: Snapshot,
  id: string,
) =>
  d.members.find((x) => x.id === id)?.name ??
  (id === d.me.id ? d.me.name : tr("未绑定"));
export const ops = (d: Snapshot, id: string) =>
  d.workOrderOperations
    .filter((x) => x.workOrderId === id)
    .sort((a, b) => a.seq - b.seq);
export const day = (t = Date.now()) =>
  new Date(t + 8 * 3600000).toISOString().slice(0, 10);
export const date = (t?: number) =>
  t
    ? new Date(t + 8 * 3600000).toISOString().slice(0, 16).replace("T", " ")
    : "—";
export const time = (v: string) =>
  v ? Date.parse(v + (v.includes("T") ? "" : "T00:00") + "+08:00") : undefined;
export const late = (o: Order) =>
  !!o.planEnd &&
  o.planEnd < Date.now() &&
  ["notStarted", "running"].includes(o.status);
export const pct = (done: string, plan: string) =>
  Number(plan) > 0 ? Math.floor((Number(done) / Number(plan)) * 100) : 0;
export const labels: Record<string, string> = {
  notStarted: "未开始",
  running: "执行中",
  finished: "已结束",
  cancelled: "已取消",
  locked: "未解锁",
  ready: "待开工",
  done: "已完成",
  paused: "已暂停",
  pending: "待审批",
  approved: "已审批",
  rejected: "已驳回",
  posted: "已过账",
  reversed: "已冲销",
  draft: "草稿",
  purchaseIn: "采购入库",
  finishedIn: "完工入库",
  returnIn: "退料入库",
  otherIn: "其他入库",
  pickOut: "领料出库",
  backflushOut: "报工扣料",
  salesOut: "销售出库",
  supplementOut: "补料出库",
  otherOut: "其他出库",
  outsourceSend: "委外发料",
  outsourceReceive: "委外收货",
};
export function Status({ value }: { value: string }) {
  const { t: tr } = useI18n();

  return (
    <Badge
      className={
        "badge " +
        (["done", "finished", "approved", "posted"].includes(value)
          ? "green"
          : value === "running"
            ? "blue"
            : ["rejected", "reversed"].includes(value)
              ? "red"
              : ["ready", "pending", "paused"].includes(value)
                ? "orange"
                : "")
      }
    >
      {tr(labels[value] ?? value)}
    </Badge>
  );
}
export function Ring({ rate, big = false }: { rate: number; big?: boolean }) {
  const color = big
    ? rate >= 85
      ? "#ef5d55"
      : rate >= 50
        ? "var(--mes-orange)"
        : "var(--action)"
    : rate >= 100
      ? "#00b283"
      : "var(--mes-orange)";
  return (
    <span
      className={"ring-meter" + (big ? " large" : "")}
      style={{
        background:
          "conic-gradient(" +
          color +
          " " +
          Math.max(0, Math.min(rate, 100)) +
          "%,#e8edf2 0)",
      }}
    >
      <span
        style={{
          color: big
            ? "#14273d"
            : rate
              ? rate >= 100
                ? "#00815f"
                : "var(--mes-orange-ink)"
              : "#8d99ab",
        }}
      >
        {!big && rate >= 100 ? <Check size={16} strokeWidth={3} /> : rate + "%"}
      </span>
    </span>
  );
}
export function Empty() {
  const { t: tr } = useI18n();

  return (
    <div className="no-data">
      <Inbox />
      {tr("暂无符合条件的记录")}
    </div>
  );
}
export { Modal };
export function Find({
  value,
  set,
  hint = "搜索工单号、产品名称或编号",
}: {
  value: string;
  set: (s: string) => void;
  hint?: string;
}) {
  const { t: tr } = useI18n();

  return (
    <div className="find">
      <Search size={16} />
      <Input
        type="search"
        aria-label={tr(hint)}
        value={value}
        placeholder={tr(hint)}
        onChange={(e) => set(e.target.value)}
      />
    </div>
  );
}
export function PagePanel({
  title,
  actions,
  children,
  className,
  mobile = false,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  mobile?: boolean;
}) {
  if (mobile)
    return <div className={`stack ${className ?? ""}`}>{children}</div>;
  return (
    <>
      <PageHeader title={title} actions={actions} />
      <Panel className={`stack ${className ?? ""}`}>{children}</Panel>
    </>
  );
}

type Metric = [label: string, value: ReactNode, icon?: LucideIcon];
function MetricCard({ metric: [label, value, Icon] }: { metric: Metric }) {
  return (
    <div>
      <span>
        {Icon && <Icon aria-hidden size={16} />}
        {label}
      </span>
      <strong>{value}</strong>
    </div>
  );
}
export function Stats({
  pairs,
  plain = false,
}: {
  pairs: Metric[];
  plain?: boolean;
}) {
  const Tray = plain ? "div" : MetricTray;
  return (
    <Tray className="metrics">
      {pairs.map((metric, index) => (
        <MetricCard key={index} metric={metric} />
      ))}
    </Tray>
  );
}
export function csv(title: string, rows: (string | number)[][]) {
  const text = rows
    .map((row) =>
      row
        .map((x) => {
          const s = String(x);
          return (
            '"' +
            (/^[\s]*[=+@-]/.test(s) && !/^-[0-9.]+$/.test(s) ? "'" : "") +
            s.replaceAll('"', '""') +
            '"'
          );
        })
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }),
  );
  a.download = title + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export type Col<T> = [
  string,
  (r: T) => ReactNode,
  ((r: T) => string | number)?,
];
export function Table<T extends { _id: string }>({
  rows,
  cols,
  title,
  actions,
  select,
  chosen = [],
}: {
  rows: T[];
  cols: Col<T>[];
  title: string;
  actions?: ReactNode;
  select?: (ids: string[]) => void;
  chosen?: string[];
}) {
  const { t: tr } = useI18n();

  const key = "mes.columns." + title;
  const [hidden, hide] = useState<string[]>(() => {
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(stored) &&
          stored.every((x) => typeof x === "string") &&
          cols.some((c) => !stored.includes(c[0]))
          ? stored
          : [];
      } catch {
        return [];
      }
    }),
    [page, paginate] = useState(0),
    [size, limit] = useState(10),
    [show, toggle] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(hidden));
    } catch {
      /* Limited storage keeps the current selection in memory. */
    }
  }, [key, hidden]);
  const visible = cols.filter((c) => !hidden.includes(c[0])),
    end = Math.max(0, Math.ceil(rows.length / size) - 1),
    pos = Math.min(page, end),
    slice = rows.slice(pos * size, (pos + 1) * size);
  const output = visible.filter((c) => c[0] !== "操作");
  return (
    <div className="data-grid">
      <Toolbar className="tools">
        {actions}
        <Button
          variant="outline"
          onClick={() =>
            csv(tr(title), [
              output.map((c) => tr(c[0])),
              ...rows.map((r) =>
                output.map(([, render, raw]) => {
                  if (raw) return raw(r);
                  const v = render(r);
                  return typeof v === "number" || typeof v === "string"
                    ? v
                    : "";
                }),
              ),
            ])
          }
        >
          <Download />
          {tr("导出")}
        </Button>
        <Button variant="outline" onClick={() => toggle(true)}>
          <Columns3 />
          {tr("字段配置")}
        </Button>
      </Toolbar>
      {show && (
        <Modal title={tr("字段配置")} close={() => toggle(false)}>
          <div className="fields">
            {cols.map(([k]) => (
              <Label key={k} className="inline-check">
                <Checkbox
                  checked={!hidden.includes(k)}
                  disabled={visible.length === 1 && visible[0][0] === k}
                  onCheckedChange={(next) =>
                    hide(
                      next === true
                        ? hidden.filter((v) => v !== k)
                        : [...hidden, k],
                    )
                  }
                />
                {tr(k)}
              </Label>
            ))}
          </div>
        </Modal>
      )}
      <DataTable>
        <TableHeader>
          <TableRow>
            {select && (
              <TableHead>
                <Checkbox
                  aria-label={tr("全选当前页")}
                  checked={
                    !!slice.length && slice.every((r) => chosen.includes(r._id))
                  }
                  onCheckedChange={(next) =>
                    select(
                      next === true
                        ? [...new Set([...chosen, ...slice.map((r) => r._id)])]
                        : chosen.filter(
                            (id) => !slice.some((r) => r._id === id),
                          ),
                    )
                  }
                />
              </TableHead>
            )}
            {visible.map(([k]) => (
              <TableHead key={k}>{tr(k)}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {slice.map((row) => (
            <TableRow key={row._id}>
              {select && (
                <TableCell>
                  <Checkbox
                    aria-label={tr("选择") + tr(title)}
                    checked={chosen.includes(row._id)}
                    onCheckedChange={(next) =>
                      select(
                        next === true
                          ? [...chosen, row._id]
                          : chosen.filter((id) => id !== row._id),
                      )
                    }
                  />
                </TableCell>
              )}
              {visible.map(([k, render]) => (
                <TableCell key={k}>{render(row) ?? "—"}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </DataTable>
      {!rows.length && <Empty />}
      <div className="toolbar pager">
        {tr("共 {count} 条", { count: rows.length })}
        <SelectField
          aria-label={tr("每页条数")}
          value={size}
          onValueChange={(next) => {
            limit(+next);
            paginate(0);
          }}
        >
          {[10, 20, 50, 100].map((i) => (
            <Choice value={i} key={i}>
              {i} {tr("条 / 页")}
            </Choice>
          ))}
        </SelectField>
        <Button
          variant="outline"
          aria-label={tr("上一页")}
          disabled={!pos}
          onClick={() => paginate(pos - 1)}
        >
          <ChevronLeft />
        </Button>
        {pos + 1} / {end + 1}
        <Button
          variant="outline"
          aria-label={tr("下一页")}
          disabled={pos === end}
          onClick={() => paginate(pos + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
