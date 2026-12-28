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
import { Kanban, List, Plus } from "lucide-react";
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
import { STATUS_META, errorMessage, formatMoney } from "../lib/format.js";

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

  const activeStages = (settings?.stages ?? []).filter((s) => s.active);
  const items = opps ?? [];

  const toolbar = (
    <Toolbar>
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
        className="ml-auto inline-flex rounded-full bg-muted p-0.5"
        role="group"
        aria-label={t("商机视图")}
      >
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("看板视图")}
          aria-pressed={view === "board"}
          className="size-7 text-muted-foreground aria-pressed:bg-white aria-pressed:text-foreground aria-pressed:shadow-xs"
          onClick={() => setView("board")}
        >
          <Kanban />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("列表视图")}
          aria-pressed={view === "list"}
          className="size-7 text-muted-foreground aria-pressed:bg-white aria-pressed:text-foreground aria-pressed:shadow-xs"
          onClick={() => setView("list")}
        >
          <List />
        </Button>
      </div>
    </Toolbar>
  );
  return (
    <>
      <PageHeader
        title={t("销售管道")}
        description={t("共 {count} 条商机 · 合计 {total}", {
          count: items.length,
          total: formatMoney(
            locale,
            items.reduce((s, i) => s + i.expectedAmount, 0),
          ),
        })}
        actions={
          canCreate && (
            <Button size="sm" onClick={onOpenCreate}>
              <Plus className="size-3.5" />
              {t("新建商机")}
            </Button>
          )
        }
      />

      {view === "board" ? (
        <>
          {toolbar}
          <div className="flex min-h-[calc(100dvh-16rem)] gap-3 overflow-x-auto pb-3">
            {activeStages.map((stage) => {
              const colItems = items.filter((i) => i.stageId === stage._id);
              const colSum = colItems.reduce((s, i) => s + i.expectedAmount, 0);
              return (
                <div
                  key={stage._id}
                  onDragOver={(e) => {
                    if (canWrite && dragLead) e.preventDefault();
                  }}
                  onDrop={async () => {
                    if (!dragLead || !canWrite) return;
                    const current = dragLead;
                    setDragLead(null);
                    if (current.stageId === stage._id) return;
                    try {
                      await moveStage({
                        leadId: current.id,
                        expectedStageId: current.stageId,
                        toStageId: stage._id,
                      });
                      onNotify("success", (t) => t("已推进至「{stage}」", { stage: stage.name }));
                    } catch (err) {
                      onNotify("error", errorMessage(err));
                    }
                  }}
                  className="flex min-w-64 xl:min-w-48 flex-1 flex-col rounded-xl bg-muted p-2"
                >
                  <div className="flex items-center justify-between gap-2 px-2 py-2">
                    <h2 className="flex min-w-0 items-center gap-2 font-semibold">
                      <span
                        className={`size-2 shrink-0 rounded-full ${stage.isWon ? "bg-emerald-500" : "bg-ring"}`}
                      />
                      <span className="truncate">{stage.name}</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {colItems.length}
                      </span>
                    </h2>
                    <Badge className="bg-white" title={t("默认成交概率")}>
                      {stage.defaultProbability}%
                    </Badge>
                  </div>
                  <p className="mb-3 px-2 text-xs text-muted-foreground">
                    {formatMoney(locale, colSum)}
                  </p>
                  <div className="space-y-2">
                    {colItems.map((item) => (
                      <button
                        type="button"
                        key={item._id}
                        draggable={canWrite && item.status === "open" && Boolean(item.stageId)}
                        onDragStart={() => {
                          if (item.stageId) setDragLead({ id: item._id, stageId: item.stageId });
                        }}
                        onDragEnd={() => setDragLead(null)}
                        onClick={() => onOpenLead(item._id)}
                        className="block w-full rounded-xl border bg-white p-3.5 text-left shadow-xs transition hover:border-ring/50"
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 font-semibold wrap-anywhere">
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
                          <span className="font-semibold">
                            {formatMoney(locale, item.expectedAmount)}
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
            })}
          </div>
        </>
      ) : (
        <Panel>
          {toolbar}
          {items.length === 0 ? (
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
