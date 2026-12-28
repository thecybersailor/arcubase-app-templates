import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Check, Undo2, X } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState, Modal } from "../components/ui.js";
import { errorMessage } from "../lib/format.js";

const PROC_STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: "审批中", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  completed: { label: "已通过", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected: { label: "已拒绝", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  returned: { label: "已退回/撤回", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  closed: { label: "已关闭", cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

export function ApprovalsPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const canRead = Boolean(session.permissions["crm.approval.read"]?.allowed);
  const canDecide = Boolean(session.permissions["crm.approval.decide"]?.allowed);

  const inbox = useQuery(api.transfers.listInbox, canRead ? {} : "skip");
  const decide = useMutation(api.transfers.decide);
  const retract = useMutation(api.transfers.retract);

  const [rejectTarget, setRejectTarget] = useState<{
    processId: string;
    taskId: string;
  } | null>(null);
  const [rejectComment, setRejectComment] = useState("");

  if (!canRead) return <DeniedState />;

  const pending = inbox?.pendingForMe ?? [];
  const mine = inbox?.myRequests ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">转移审批</h1>
        <p className="text-xs text-slate-500">
          基于 @arcubase-packages/workflow 与直属主管汇报线（organization.getManager）驱动
        </p>
      </div>

      {canDecide && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-800">待我审批（{pending.length}）</h2>
          {pending.length === 0 ? (
            <EmptyState title="暂无待您审批的转移申请" />
          ) : (
            pending.map((item) => (
              <div
                key={item.processId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge>{item.data.targetType === "lead" ? "销售记录" : "客户"}</Badge>
                    <span className="font-semibold text-slate-900">{item.data.targetName}</span>
                  </div>
                  <p className="text-slate-600">
                    发起人：{item.data.requesterName} · 转移方向：{item.data.fromMemberName} →{" "}
                    <span className="font-medium text-indigo-600">{item.data.toMemberName}</span>
                    {item.data.cascadeOpenLeads ? "（含连带进行中商机）" : ""}
                  </p>
                  <p className="text-slate-500">原因：{item.data.reason}</p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRejectTarget({ processId: item.processId, taskId: item.taskId });
                      setRejectComment("");
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                    拒绝
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={async () => {
                      try {
                        await decide({
                          processId: item.processId,
                          taskId: item.taskId,
                          decision: "approve",
                          comment: "同意转移",
                        });
                        onNotify("success", "审批已通过并完成负责人变更");
                      } catch (err) {
                        onNotify("error", errorMessage(err));
                      }
                    }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    同意转移
                  </Button>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-800">我发起的申请（{mine.length}）</h2>
        {mine.length === 0 ? (
          <EmptyState title="暂无由您发起的转移审批" />
        ) : (
          mine.map((item) => (
            <div
              key={item.processId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge className={PROC_STATUS[item.status]?.cls}>
                    {PROC_STATUS[item.status]?.label ?? item.status}
                  </Badge>
                  <span className="font-semibold text-slate-900">{item.data.targetName}</span>
                </div>
                <p className="text-slate-600">
                  {item.data.fromMemberName} → {item.data.toMemberName} · 原因：{item.data.reason}
                </p>
              </div>
              {item.status === "active" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    try {
                      await retract({ processId: item.processId });
                      onNotify("success", "已撤回转移申请");
                    } catch (err) {
                      onNotify("error", errorMessage(err));
                    }
                  }}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  撤回申请
                </Button>
              )}
            </div>
          ))
        )}
      </section>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="拒绝转移审批"
      >
        <form
          className="space-y-3 text-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectTarget) return;
            try {
              await decide({
                processId: rejectTarget.processId,
                taskId: rejectTarget.taskId,
                decision: "reject",
                comment: rejectComment,
              });
              setRejectTarget(null);
              onNotify("success", "已拒绝该转移申请");
            } catch (err) {
              onNotify("error", errorMessage(err));
            }
          }}
        >
          <textarea
            rows={3}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            placeholder="请填写拒绝意见（必填）…"
            value={rejectComment}
            onChange={(e) => setRejectComment(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRejectTarget(null)}>
              取消
            </Button>
            <Button type="submit" variant="danger">
              确认拒绝
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
