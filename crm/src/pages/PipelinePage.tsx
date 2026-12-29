import { Loading, Spinner } from "../components/feedback.js";
import { useI18n } from "../i18n.js";
import { PageHeader, Panel, Toolbar } from "../components/workspace-layout.js";
import { NativeSelect } from "../components/ui/native-select.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table.js";
import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Kanban, List, Plus, CalendarDays, Wallet, Target, ChartColumn } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import {
  type ToastText,
  Badge,
  Button,
  DeniedState,
  EmptyState,
  SearchField,
} from "../components/ui.js";
import { STATUS_META, errorMessage, formatMoney, formatDate } from "../lib/format.js";

export function PipelinePage({
  session,
  onOpenLead,
  onOpenCreate,
  onNotify,
}: {
  session: ActiveSession;
  onOpenLead: (id: Id<"leads">) => void;
  onOpenCreate: () => void;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const { t, locale } = useI18n();
  const [view, setView] = useState<"board" | "list">("board");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"open" | "won" | "lost" | "">("open");
  const [moving, setMoving] = useState(new Set<string>());
  const [dragLead, setDragLead] = useState<{ id: Id<"leads">; stageId: Id<"stages"> } | null>(null);

  const canRead = Boolean(session.permissions["crm.lead.read"]?.allowed);
  const canCreate = Boolean(session.permissions["crm.lead.create"]?.allowed);
  const canWrite = Boolean(session.permissions["crm.lead.write"]?.allowed);

  const settings = useQuery(api.settings.get, canRead ? {} : "skip");
  const opps = useQuery(
    api.leads.list,
    canRead
      ? {
          type: "opportunity",
          status: status || undefined,
          q: q.trim() || undefined,
        }
      : "skip",
  );
  const moveStage = useMutation(api.leads.moveStage);

  if (!canRead) return <DeniedState />;

  const items = opps ?? [];
  const colors = ["#4977df", "#9271db", "#ef8b39", "#16a6a3"];
  const columns = (settings?.stages ?? [])
    .map((stage, index) => {
      const colItems = items.filter((item) => item.stageId === stage._id);
      return {
        stage,
        colItems,
        colSum: colItems.reduce((sum, item) => sum + item.expectedAmount, 0),
        color: stage.isWon ? "#21a467" : colors[index % colors.length],
      };
    })
    .filter(({ stage, colItems }) => stage.active || colItems.length > 0);
  const total = items.reduce((sum, item) => sum + item.expectedAmount, 0);
  const weighted = items.reduce(
    (sum, item) => sum + Math.round((item.expectedAmount * item.probability) / 100),
    0,
  );
  const metrics = [
    {
      label: t("商机总额"),
      icon: Wallet,
      tone: "text-orange-600",
      amount: total,
      hint: t("{count} 条商机", { count: items.length }),
    },
    status === "open"
      ? {
          label: t("加权预测金额"),
          icon: Target,
          tone: "text-blue-600",
          amount: weighted,
          hint: t("按成交概率加权"),
        }
      : {
          label: t("平均商机金额"),
          icon: Target,
          tone: "text-blue-600",
          amount: items.length ? total / items.length : 0,
          hint: t("按商机数量平均"),
        },
  ];

  const toolbar = (
    <Toolbar className="max-sm:[&>div:first-child]:min-w-0 max-sm:[&>div:first-child]:flex-1">
      <SearchField placeholder={t("搜索商机/客户…")} value={q} onChange={setQ} />
      <NativeSelect
        size="sm"
        aria-label={t("商机状态")}
        className="shadow-none"
        value={status}
        onChange={(e) => setStatus(e.target.value as typeof status)}
      >
        <option value="open">{t("进行中")}</option>
        <option value="won">{t("已赢单")}</option>
        <option value="lost">{t("已丢单")}</option>
        <option value="">{t("全部状态")}</option>
      </NativeSelect>
      <div
        className="ml-auto inline-flex rounded-lg bg-muted p-0.5"
        role="group"
        aria-label={t("商机视图")}
      >
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("看板视图")}
          aria-pressed={view === "board"}
          className="h-7 w-7 rounded-md lg:w-auto lg:px-3 text-muted-foreground aria-pressed:bg-white aria-pressed:text-foreground aria-pressed:shadow-xs"
          onClick={() => setView("board")}
        >
          <Kanban />
          <span className="hidden lg:inline">{t("看板")}</span>
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("列表视图")}
          aria-pressed={view === "list"}
          className="h-7 w-7 rounded-md lg:w-auto lg:px-3 text-muted-foreground aria-pressed:bg-white aria-pressed:text-foreground aria-pressed:shadow-xs"
          onClick={() => setView("list")}
        >
          <List />
          <span className="hidden lg:inline">{t("列表")}</span>
        </Button>
      </div>
    </Toolbar>
  );
  return (
    <>
      <PageHeader
        title={t("销售管道")}
        actions={
          canCreate && (
            <Button size="sm" onClick={onOpenCreate}>
              <Plus className="size-3.5" />
              {t("新建商机")}
            </Button>
          )
        }
      />

      {!opps || !settings ? (
        <Loading variant="metrics" />
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-[1fr_1fr_1.6fr]">
          {metrics.map(({ label, icon: Icon, tone, amount, hint }) => (
            <div key={label} className="min-w-0 rounded-xl border p-3 sm:p-4">
              <div className="flex items-center gap-2 text-xs sm:text-sm">
                <Icon size={16} className={tone} />
                {label}
              </div>
              <strong className="mt-2 block text-[clamp(15px,4.8vw,22px)] font-semibold tracking-tight wrap-anywhere sm:text-[26px] xl:text-[28px]">
                {opps ? formatMoney(locale, amount) : "—"}
              </strong>
              <p className="mt-1 text-xs text-muted-foreground">{opps && hint}</p>
            </div>
          ))}
          <div className="col-span-2 hidden rounded-xl border p-4 sm:block lg:col-span-1">
            <div className="flex items-center gap-2">
              <ChartColumn size={16} className="text-teal-600" />
              {t("各阶段金额占比")}
            </div>
            <div className="mt-5 flex h-3 overflow-hidden rounded-sm bg-muted">
              {columns.map(({ stage, colSum, color }) => (
                <span
                  key={stage._id}
                  style={{
                    width: total ? (colSum / total) * 100 + "%" : 0,
                    backgroundColor: color,
                  }}
                />
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {columns
                .filter(({ colSum }) => colSum > 0)
                .map(({ stage, color, colSum }) => (
                  <span key={stage._id} className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
                    {stage.name} {Math.round((colSum / total) * 100)}%
                  </span>
                ))}
            </div>
          </div>
        </div>
      )}
      {view === "board" ? (
        <>
          {toolbar}
          <div className="flex min-h-[calc(100dvh-25rem)] gap-3 overflow-x-auto pb-3">
            {!opps || !settings ? (
              <Loading variant="board" />
            ) : (
              columns.map(({ stage, colItems, colSum, color }) => {
                return (
                  <div
                    key={stage._id}
                    onDragOver={(e) => {
                      if (stage.active && canWrite && dragLead) e.preventDefault();
                    }}
                    onDrop={async () => {
                      if (!stage.active || !dragLead || !canWrite) return;
                      const current = dragLead;
                      setDragLead(null);
                      if (current.stageId === stage._id || moving.has(current.id)) return;
                      setMoving((ids) => new Set(ids).add(current.id));
                      try {
                        await moveStage({
                          leadId: current.id,
                          expectedStageId: current.stageId,
                          toStageId: stage._id,
                        });
                        onNotify("success", (t) => t("已推进至「{stage}」", { stage: stage.name }));
                      } catch (err) {
                        onNotify("error", errorMessage(err));
                      } finally {
                        setMoving((ids) => {
                          const next = new Set(ids);
                          next.delete(current.id);
                          return next;
                        });
                      }
                    }}
                    className="flex min-w-[82%] sm:min-w-60 xl:min-w-52 flex-1 flex-col rounded-xl bg-muted p-2"
                  >
                    <div className="flex items-center justify-between gap-2 px-2 py-2">
                      <h2 className="flex min-w-0 items-center gap-2 font-semibold">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate">{stage.name}</span>
                        <span className="rounded-md border bg-white px-1.5 text-xs font-normal text-muted-foreground">
                          {colItems.length}
                        </span>
                      </h2>
                      <Badge className="bg-white" title={t("默认成交概率")}>
                        {stage.defaultProbability}%
                      </Badge>
                    </div>
                    <p className="mb-3 px-2 text-sm text-muted-foreground">
                      {formatMoney(locale, colSum)}
                    </p>
                    <div className="space-y-2">
                      {colItems.map((item) => (
                        <button
                          type="button"
                          key={item._id}
                          aria-busy={moving.has(item._id)}
                          disabled={moving.has(item._id)}
                          draggable={
                            !moving.has(item._id) &&
                            canWrite &&
                            item.status === "open" &&
                            Boolean(item.stageId)
                          }
                          onDragStart={() => {
                            if (item.stageId) setDragLead({ id: item._id, stageId: item.stageId });
                          }}
                          onDragEnd={() => setDragLead(null)}
                          onClick={() => onOpenLead(item._id)}
                          className="block w-full rounded-[10px] border bg-white p-3.5 text-left shadow-xs transition hover:border-ring/50"
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="line-clamp-2 font-medium wrap-anywhere">
                              {moving.has(item._id) && <Spinner />}
                              {item.name}
                            </span>
                            {item.pendingTransferProcessId && (
                              <Badge className="border-amber-200 bg-amber-50 text-amber-700">
                                {t("转移中")}
                              </Badge>
                            )}
                          </span>
                          <span className="mt-1 block truncate text-xs text-muted-foreground">
                            {item.customerName || item.companyName || t("未关联客户")}
                          </span>
                          <span className="mt-2 block text-xl font-semibold tracking-tight wrap-anywhere">
                            {formatMoney(locale, item.expectedAmount)}
                          </span>
                          {item.tags.length > 0 && (
                            <span className="mt-3 flex flex-wrap gap-1">
                              {item.tags.map((tag) => (
                                <Badge
                                  key={tag}
                                  className="max-w-full bg-violet-50 text-[11px] text-violet-700"
                                >
                                  {tag}
                                </Badge>
                              ))}
                            </span>
                          )}
                          <span className="mt-3 flex items-center justify-between gap-2 border-t border-stone-100 pt-3">
                            <span
                              className="flex items-center gap-1.5 text-xs text-muted-foreground"
                              title={t("预计成交日期")}
                            >
                              <CalendarDays size={14} />
                              {formatDate(locale, item.expectedCloseDate)}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              {item.ownerName}
                            </span>
                          </span>
                        </button>
                      ))}
                      {colItems.length === 0 && (
                        <div className="rounded-xl border border-dashed border-stone-300 py-6 text-center text-xs text-muted-foreground">
                          {canWrite && (status === "open" || !status)
                            ? t("拖拽商机至此阶段")
                            : t("暂无商机")}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        <Panel>
          {toolbar}
          {!opps || !settings ? (
            <Loading />
          ) : items.length === 0 ? (
            <EmptyState title={t("暂无符合条件的商机")} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("商机名称")}</TableHead>
                  <TableHead>{t("客户")}</TableHead>
                  <TableHead>{t("阶段")}</TableHead>
                  <TableHead>{t("状态")}</TableHead>
                  <TableHead className="text-right">{t("预计金额")}</TableHead>
                  <TableHead>{t("负责人")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow
                    key={item._id}
                    onClick={() => onOpenLead(item._id)}
                    className="cursor-pointer hover:bg-stone-50"
                  >
                    <TableCell className="font-medium text-stone-900">{item.name}</TableCell>
                    <TableCell className="text-stone-600">
                      {item.customerName || item.companyName || "-"}
                    </TableCell>
                    <TableCell>{item.stageName || "-"}</TableCell>
                    <TableCell>
                      <Badge className={STATUS_META[item.status]?.cls}>
                        {t(STATUS_META[item.status]?.label ?? item.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {formatMoney(locale, item.expectedAmount)}
                    </TableCell>
                    <TableCell className="text-stone-600">{item.ownerName}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      )}
    </>
  );
}
