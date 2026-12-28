import { useMutation } from "arcubase/react";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  CornerUpLeft,
  Undo2,
  ClipboardList,
  CircleCheck,
  Clock3,
} from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import { useView } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { Badge } from "../components/ui/badge.js";
import { MetricTray } from "../components/workspace-layout.js";
import { Button } from "../components/ui/button.js";
import {
  Pick,
  Records,
  flow,
  productName,
  status,
} from "../components/Records.js";
import { PickingSheet } from "../components/PickingSheet.js";

const kinds = ["收货", "发货", "内部调拨", "客户退货", "采购退货"] as const;
const metrics = [
  ["全部作业", "", "all", ClipboardList],
  ["等待", "等待", "waiting", Clock3],
  ["就绪", "就绪", "ready", Activity],
  ["已完成", "已完成", "done", CircleCheck],
] as const;
function OpIcon({ kind }: { kind: (typeof kinds)[number] }) {
  const i = kinds.indexOf(kind),
    Icon = [ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CornerUpLeft, Undo2][
      i
    ];
  return (
    <span className={"opicon oi" + i}>
      <Icon size={17} />
    </span>
  );
}
export function Operations() {
  const {
    can,
    creating,
    id,
    filters: { q, filter, kind },
    filter: set,
  } = useWorkspace();
  const state = useView("operations", useMutation(api.operations.list), {
    q,
    kind: (kind as (typeof kinds)[number] | "欠单") || undefined,
    status: (filter as "等待" | "就绪" | "已完成") || undefined,
  });
  const stats = (
    <>
      <p className="text-xs text-muted-foreground">
        全仓作业统计 · 筛选仅影响下方列表
      </p>
      <MetricTray>
        {metrics.map(([name, value, key, Icon], i) => (
          <Button
            key={key}
            variant="outline"
            className={"metric m" + i}
            aria-pressed={filter === value}
            onClick={() => set({ filter: value })}
          >
            <span>
              <span>{name}</span>
              <b>{state.data?.stats[key] ?? "—"}</b>
            </span>
            <span className="tile">
              <Icon />
            </span>
          </Button>
        ))}
      </MetricTray>
    </>
  );
  return (
    <>
      <Records
        state={state}
        detail
        stats={stats}
        heads={[
          "作业单号",
          "作业类型",
          "来源 → 目标",
          "商品",
          "数量",
          "来源单据",
          "状态",
        ]}
        placeholder="搜索作业单号、来源单据或商品"
        make={can("operations.execute") ? "新建内部调拨" : undefined}
        all="全部状态"
        options={["等待", "就绪", "已完成"]}
        more={
          <Pick
            label="作业类型"
            v={kind}
            set={(kind) => set({ kind })}
            list={[{ value: "", label: "全部类型" }, ...kinds, "欠单"]}
          />
        }
        rowKey={(r) => r.pickingId}
        cells={(r) => {
          const line = r.lines[0];
          return [
            r.no,
            <span className="flex gap-2 items-center">
              <OpIcon kind={r.kind} />
              {r.kind}
              {r.relation === "欠单" && <Badge variant="outline">欠单</Badge>}
            </span>,
            flow(r.from, r.to),
            productName(line) +
              (r.lineCount > 1 ? " 等 " + r.lineCount + " 项" : ""),
            r.lineCount === 1
              ? (r.status === "已完成" ? line.actual : line.demand) +
                " " +
                line.unit
              : r.lineCount + " 行",
            r.sourceNo || "—",
            status(r.status),
          ];
        }}
      />
      {(creating || id) && <PickingSheet key={id} />}
    </>
  );
}
