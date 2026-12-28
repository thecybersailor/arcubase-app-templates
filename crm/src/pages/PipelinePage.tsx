import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Kanban, List, Plus, Search } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState } from "../components/ui.js";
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
  onNotify: (type: "success" | "error", text: string) => void;
}) {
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">销售管道</h1>
          <p className="text-xs text-slate-500">
            共 {items.length} 条商机 · 合计 {formatMoney(items.reduce((s, i) => s + i.expectedAmount, 0))}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              className="rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs"
              placeholder="搜索商机/客户…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="open">进行中</option>
            <option value="won">已赢单</option>
            <option value="lost">已丢单</option>
            <option value="">全部状态</option>
          </select>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setView("board")}
              className={`rounded-md px-2 py-1 text-xs cursor-pointer ${view === "board" ? "bg-slate-900 text-white" : "text-slate-600"}`}
            >
              <Kanban className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              className={`rounded-md px-2 py-1 text-xs cursor-pointer ${view === "list" ? "bg-slate-900 text-white" : "text-slate-600"}`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
          {canCreate && (
            <Button variant="primary" size="sm" onClick={onOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              新建商机
            </Button>
          )}
        </div>
      </div>

      {view === "board" ? (
        <div className="flex gap-3 overflow-x-auto pb-4">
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
                    onNotify("success", `已推进至「${stage.name}」`);
                  } catch (err) {
                    onNotify("error", errorMessage(err));
                  }
                }}
                className="flex w-72 shrink-0 flex-col rounded-xl border border-slate-200 bg-slate-100/70 p-3"
              >
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-xs font-semibold text-slate-800">{stage.name}</h2>
                    <p className="text-[11px] text-slate-500">
                      {colItems.length} 条 · {formatMoney(colSum)}
                    </p>
                  </div>
                  <Badge>{stage.defaultProbability}%</Badge>
                </div>
                <div className="space-y-2.5">
                  {colItems.map((item) => (
                    <div
                      key={item._id}
                      draggable={canWrite && item.status === "open" && Boolean(item.stageId)}
                      onDragStart={() => {
                        if (item.stageId) setDragLead({ id: item._id, stageId: item.stageId });
                      }}
                      onClick={() => onOpenLead(item._id)}
                      className="cursor-pointer rounded-lg border border-slate-200 bg-white p-3 shadow-xs transition hover:border-indigo-300"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900 line-clamp-2">
                          {item.name}
                        </p>
                        {item.pendingTransferProcessId && (
                          <Badge className="shrink-0 bg-amber-50 text-amber-700 border-amber-200">
                            转移中
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {item.customerName || item.companyName || "未关联客户"}
                      </p>
                      <div className="mt-2.5 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">
                          {formatMoney(item.expectedAmount)}
                        </span>
                        <span className="text-[11px] text-slate-500">{item.ownerName}</span>
                      </div>
                      {item.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {item.tags.map((t) => (
                            <span
                              key={t}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {colItems.length === 0 && (
                    <div className="rounded-lg border border-dashed border-slate-300/80 py-6 text-center text-[11px] text-slate-400">
                      拖拽商机至此阶段
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="暂无符合条件的商机" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5">商机名称</th>
                <th className="px-4 py-2.5">客户</th>
                <th className="px-4 py-2.5">阶段</th>
                <th className="px-4 py-2.5">状态</th>
                <th className="px-4 py-2.5 text-right">预计金额</th>
                <th className="px-4 py-2.5">负责人</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr
                  key={item._id}
                  onClick={() => onOpenLead(item._id)}
                  className="cursor-pointer hover:bg-slate-50"
                >
                  <td className="px-4 py-2.5 font-medium text-slate-900">{item.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {item.customerName || item.companyName || "-"}
                  </td>
                  <td className="px-4 py-2.5">{item.stageName || "-"}</td>
                  <td className="px-4 py-2.5">
                    <Badge className={STATUS_META[item.status]?.cls}>
                      {STATUS_META[item.status]?.label}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold">
                    {formatMoney(item.expectedAmount)}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{item.ownerName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
