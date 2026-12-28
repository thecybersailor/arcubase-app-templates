import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { CheckCircle2 } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState, Modal } from "../components/ui.js";
import { ACTIVITY_TYPE_LABELS, errorMessage } from "../lib/format.js";

export function ActivitiesPage({
  session,
  onOpenLead,
  onOpenCustomer,
  onNotify,
}: {
  session: ActiveSession;
  onOpenLead: (id: Id<"leads">) => void;
  onOpenCustomer: (id: Id<"customers">) => void;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const [onlyPending, setOnlyPending] = useState(true);
  const [completingId, setCompletingId] = useState<Id<"activities"> | null>(null);
  const [feedback, setFeedback] = useState("");

  const canRead = Boolean(session.permissions["crm.activity.read"]?.allowed);
  const activities = useQuery(api.activities.list, canRead ? { onlyPending } : "skip");
  const complete = useMutation(api.activities.complete);

  if (!canRead) return <DeniedState />;
  const list = activities ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">我的待办</h1>
          <p className="text-xs text-slate-500">完成跟进后将自动写入关联对象的时间线</p>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={onlyPending}
            onChange={(e) => setOnlyPending(e.target.checked)}
          />
          仅看未完成
        </label>
      </div>

      {list.length === 0 ? (
        <EmptyState title="暂无跟进活动" />
      ) : (
        <div className="space-y-2">
          {list.map((a) => (
            <div
              key={a._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs"
            >
              <div>
                <div className="flex items-center gap-2">
                  <Badge>{ACTIVITY_TYPE_LABELS[a.type] ?? a.type}</Badge>
                  <span className="font-semibold text-slate-900">{a.summary}</span>
                </div>
                <p className="mt-1 text-slate-500">
                  关联：
                  <button
                    type="button"
                    className="font-medium text-indigo-600 hover:underline cursor-pointer"
                    onClick={() =>
                      a.targetType === "lead"
                        ? onOpenLead(a.targetId as Id<"leads">)
                        : onOpenCustomer(a.targetId as Id<"customers">)
                    }
                  >
                    {a.targetName}
                  </button>
                  {" · "}截止 {a.dueDate} · 执行人 {a.assigneeName}
                </p>
              </div>
              {a.doneAt ? (
                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">已完成</Badge>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setCompletingId(a._id);
                    setFeedback("");
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  完成跟进
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(completingId)}
        onClose={() => setCompletingId(null)}
        title="完成跟进活动"
      >
        <form
          className="space-y-3 text-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!completingId) return;
            try {
              await complete({ activityId: completingId, feedback: feedback || undefined });
              setCompletingId(null);
              onNotify("success", "已完成并自动写入时间线");
            } catch (err) {
              onNotify("error", errorMessage(err));
            }
          }}
        >
          <textarea
            rows={3}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            placeholder="记录跟进结果与下一步计划（可选）…"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCompletingId(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary">
              确认完成
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
