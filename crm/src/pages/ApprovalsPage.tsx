import {
  Loading,
  AsyncForm,
  SubmitButton,
  AsyncButton,
  ActionGroup,
} from "../components/feedback.js";
import { useI18n } from "../i18n.js";
import { PageHeader, Panel } from "../components/workspace-layout.js";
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
  returned: { label: "已退回/撤回", cls: "bg-stone-100 text-stone-600 border-stone-200" },
  closed: { label: "已关闭", cls: "bg-stone-100 text-stone-600 border-stone-200" },
};

export function ApprovalsPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const { t } = useI18n();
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
  if (inbox === undefined) return <Loading />;

  const pending = inbox?.pendingForMe ?? [];
  const mine = inbox?.myRequests ?? [];

  return (
    <>
      <PageHeader title={t("转移审批")} description={t("查看客户和销售记录的转移申请及审批进度")} />

      {canDecide && (
        <Panel className="divide-y">
          <h2 className="px-4 py-3 text-sm font-semibold text-stone-800">
            {t("待我审批（{count}）", { count: pending.length })}
          </h2>
          {pending.length === 0 ? (
            <EmptyState title={t("暂无待您审批的转移申请")} />
          ) : (
            pending.map((item) => (
              <div
                key={item.processId}
                className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge>{item.data.targetType === "lead" ? t("销售记录") : t("客户")}</Badge>
                    <span className="font-semibold text-stone-900">{item.data.targetName}</span>
                  </div>
                  <p className="text-stone-600">
                    {t("发起人：")}
                    {item.data.requesterName} {t("· 转移方向：")}
                    {item.data.fromMemberName} →{" "}
                    <span className="font-medium text-ring">{item.data.toMemberName}</span>
                    {item.data.cascadeOpenLeads
                      ? t("（连带转移原负责人名下未关闭的线索和商机，跳过转移审批中的记录）")
                      : ""}
                  </p>
                  <p className="text-stone-500">
                    {t("原因：")}
                    {item.data.reason}
                  </p>
                </div>
                <ActionGroup className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRejectTarget({ processId: item.processId, taskId: item.taskId });
                      setRejectComment("");
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                    {t("拒绝")}
                  </Button>
                  <AsyncButton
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
                    {t("同意转移")}
                  </AsyncButton>
                </ActionGroup>
              </div>
            ))
          )}
        </Panel>
      )}

      <Panel className="divide-y">
        <h2 className="px-4 py-3 text-sm font-semibold text-stone-800">
          {t("我发起的申请（{count}）", { count: mine.length })}
        </h2>
        {mine.length === 0 ? (
          <EmptyState title={t("暂无由您发起的转移审批")} />
        ) : (
          mine.map((item) => (
            <div
              key={item.processId}
              className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge className={PROC_STATUS[item.status]?.cls}>
                    {t(PROC_STATUS[item.status]?.label ?? item.status)}
                  </Badge>
                  <span className="font-semibold text-stone-900">{item.data.targetName}</span>
                </div>
                <p className="text-stone-600">
                  {item.data.fromMemberName} → {item.data.toMemberName} {t("· 原因：")}
                  {item.data.reason}
                </p>
              </div>
              {item.status === "active" && (
                <AsyncButton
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
                  {t("撤回申请")}
                </AsyncButton>
              )}
            </div>
          ))
        )}
      </Panel>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={t("拒绝转移审批")}
      >
        <AsyncForm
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
            className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm"
            placeholder={t("请填写拒绝意见（必填）…")}
            value={rejectComment}
            onChange={(e) => setRejectComment(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRejectTarget(null)}>
              {t("取消")}
            </Button>
            <SubmitButton variant="destructive">{t("确认拒绝")}</SubmitButton>
          </div>
        </AsyncForm>
      </Modal>
    </>
  );
}
