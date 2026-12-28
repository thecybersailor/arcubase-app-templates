import { useI18n } from "../i18n.js";
import { Input } from "./ui/input.js";
import { NativeSelect } from "./ui/native-select.js";
import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import {
  ArrowRightLeft,
  CalendarPlus,
  CheckCircle2,
  RotateCcw,
  Send,
  Trash2,
  Trophy,
  XCircle,
} from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import {
  ACTIVITY_TYPE_LABELS,
  formatDate,
  STATUS_META,
  errorMessage,
  formatDateTime,
  formatMoney,
} from "../lib/format.js";
import type { ActiveSession } from "./AuthGate.js";
import { type ToastText, Badge, Button, Sheet } from "./ui.js";

export function LeadDrawer({
  leadId,
  session,
  onClose,
  onNotify,
  onOpenConvert,
  onOpenLost,
  onOpenTransfer,
  onOpenCustomer,
}: {
  leadId: Id<"leads"> | null;
  session: ActiveSession;
  onClose: () => void;
  onNotify: (type: "success" | "error", text: ToastText) => void;
  onOpenConvert: (leadId: Id<"leads">) => void;
  onOpenLost: (leadId: Id<"leads">) => void;
  onOpenTransfer: (target: {
    targetType: "lead";
    targetId: string;
    targetName: string;
    fromMemberId: string;
    mode: "request" | "direct";
  }) => void;
  onOpenCustomer: (customerId: Id<"customers">) => void;
}) {
  const { t, locale } = useI18n();
  const detail = useQuery(api.leads.get, leadId ? { leadId } : "skip");
  const ownerMemberId = detail?.ownerMemberId;
  const settings = useQuery(api.settings.get, leadId ? {} : "skip");

  const moveStage = useMutation(api.leads.moveStage);
  const markWon = useMutation(api.leads.markWon);
  const restore = useMutation(api.leads.restore);
  const removeLead = useMutation(api.leads.remove);
  const addNote = useMutation(api.notes.add);
  const createActivity = useMutation(api.activities.create);
  const completeActivity = useMutation(api.activities.complete);

  const [noteText, setNoteText] = useState("");
  const [actSummary, setActSummary] = useState("");
  const [actType, setActType] = useState<"call" | "meeting" | "email" | "todo">("call");
  const [actDue, setActDue] = useState(() => new Date().toISOString().slice(0, 10));
  const [showActForm, setShowActForm] = useState(false);

  const canWrite = Boolean(session.permissions["crm.lead.write"]?.allowed);
  const canConvert = Boolean(session.permissions["crm.lead.convert"]?.allowed);
  const canDelete = Boolean(session.permissions["crm.lead.delete"]?.allowed);
  const canDirectTransfer = Boolean(session.permissions["crm.lead.transfer.direct"]?.allowed);
  const canRequestTransfer = Boolean(session.permissions["crm.lead.transfer.request"]?.allowed);

  return (
    <Sheet
      open={Boolean(leadId)}
      onClose={onClose}
      title={detail?.name ?? t("加载中…")}
      subtitle={
        detail
          ? t("{type} · 负责人：{owner}{status}", {
              type: detail.type === "lead" ? t("线索") : t("商机"),
              owner: detail.ownerName ?? t("公海"),
              status: detail.ownerStatus === "departed" ? t("（已离职）") : "",
            })
          : undefined
      }
    >
      {!detail ? (
        <p className="text-sm text-stone-500">{t("正在加载详情…")}</p>
      ) : (
        <div className="space-y-6">
          {/* Status & Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={STATUS_META[detail.status]?.cls}>
              {t(STATUS_META[detail.status]?.label ?? detail.status)}
            </Badge>
            {detail.stageName && <Badge>{detail.stageName}</Badge>}
            {detail.pendingTransferProcessId && (
              <Badge className="bg-amber-50 text-amber-700 border-amber-200">
                {t("转移审批中")}
              </Badge>
            )}
            {detail.tags.map((t) => (
              <Badge key={t} className="bg-violet-50 text-violet-700 border-violet-200">
                #{t}
              </Badge>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {detail.type === "lead" && detail.status === "open" && canConvert && (
              <Button size="sm" onClick={() => onOpenConvert(detail._id)}>
                {t("转为商机")}
              </Button>
            )}
            {detail.type === "opportunity" && detail.status === "open" && canWrite && (
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    await markWon({ leadId: detail._id });
                    onNotify("success", "已标记赢单");
                  } catch (err) {
                    onNotify("error", errorMessage(err));
                  }
                }}
              >
                <Trophy className="h-3.5 w-3.5" />
                {t("标记赢单")}
              </Button>
            )}
            {detail.status !== "lost" && canWrite && (
              <Button variant="outline" size="sm" onClick={() => onOpenLost(detail._id)}>
                <XCircle className="h-3.5 w-3.5" />
                {t("标记丢单")}
              </Button>
            )}
            {detail.status !== "open" && canWrite && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await restore({ leadId: detail._id });
                    onNotify("success", "已恢复为进行中");
                  } catch (err) {
                    onNotify("error", errorMessage(err));
                  }
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t("恢复进行中")}
              </Button>
            )}
            {ownerMemberId && !detail.pendingTransferProcessId && canDirectTransfer && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onOpenTransfer({
                    targetType: "lead",
                    targetId: detail._id,
                    targetName: detail.name,
                    fromMemberId: ownerMemberId,
                    mode: "direct",
                  })
                }
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {t("直接转移")}
              </Button>
            )}
            {ownerMemberId &&
              !detail.pendingTransferProcessId &&
              !canDirectTransfer &&
              canRequestTransfer && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onOpenTransfer({
                      targetType: "lead",
                      targetId: detail._id,
                      targetName: detail.name,
                      fromMemberId: ownerMemberId,
                      mode: "request",
                    })
                  }
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  {t("发起转移审批")}
                </Button>
              )}
            {canDelete && (
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                onClick={async () => {
                  try {
                    await removeLead({ leadId: detail._id });
                    onNotify("success", "已删除销售记录");
                    onClose();
                  } catch (err) {
                    onNotify("error", errorMessage(err));
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("删除")}
              </Button>
            )}
          </div>

          {/* Stage Selector for Open Opportunities */}
          {detail.type === "opportunity" &&
            detail.status === "open" &&
            canWrite &&
            settings &&
            detail.stageId && (
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                <p className="mb-2 text-xs font-medium text-stone-600">{t("推进商机阶段")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {settings.stages
                    .filter((s) => s.active)
                    .map((s) => (
                      <button
                        key={s._id}
                        type="button"
                        onClick={async () => {
                          if (!detail.stageId || s._id === detail.stageId) return;
                          try {
                            await moveStage({
                              leadId: detail._id,
                              expectedStageId: detail.stageId,
                              toStageId: s._id,
                            });
                            onNotify("success", (t) =>
                              t("已更新至阶段「{stage}」", { stage: s.name }),
                            );
                          } catch (err) {
                            onNotify("error", errorMessage(err));
                          }
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                          s._id === detail.stageId
                            ? "border-violet-600 bg-primary text-white"
                            : "border-stone-200 bg-white text-stone-700 hover:border-violet-300"
                        }`}
                      >
                        {s.name}
                      </button>
                    ))}
                </div>
              </div>
            )}

          {/* Key Info Grid */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 p-4 text-xs">
            <div>
              <span className="text-stone-400">{t("预计金额")}</span>
              <p className="mt-0.5 text-sm font-semibold text-stone-900">
                {formatMoney(locale, detail.expectedAmount)}
              </p>
            </div>
            <div>
              <span className="text-stone-400">{t("成交概率")}</span>
              <p className="mt-0.5 text-sm font-semibold text-stone-900">{detail.probability}%</p>
            </div>
            <div>
              <span className="text-stone-400">{t("关联客户")}</span>
              <p className="mt-0.5 text-stone-800">
                {detail.customer ? (
                  <button
                    type="button"
                    className="font-medium text-ring hover:underline cursor-pointer"
                    onClick={() => onOpenCustomer(detail.customer!._id)}
                  >
                    {detail.customer.name}
                  </button>
                ) : (
                  detail.companyName || "-"
                )}
              </p>
            </div>
            <div>
              <span className="text-stone-400">{t("预计成交日")}</span>
              <p className="mt-0.5 text-stone-800">
                {formatDate(locale, detail.expectedCloseDate)}
              </p>
            </div>
            <div>
              <span className="text-stone-400">{t("联系人")}</span>
              <p className="mt-0.5 text-stone-800">
                {detail.contactName || "-"} {detail.contactPhone ? `· ${detail.contactPhone}` : ""}
              </p>
            </div>
            <div>
              <span className="text-stone-400">{t("来源")}</span>
              <p className="mt-0.5 text-stone-800">{detail.source || "-"}</p>
            </div>
            {detail.lostReasonName && (
              <div className="col-span-2 rounded-lg bg-rose-50 px-3 py-2 text-rose-700">
                {t("丢单原因：")}
                {detail.lostReasonName}
                {detail.lostFeedback ? ` — ${detail.lostFeedback}` : ""}
              </div>
            )}
          </div>

          {/* Activities */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-stone-900">{t("跟进活动")}</h3>
              <Button variant="outline" size="sm" onClick={() => setShowActForm((v) => !v)}>
                <CalendarPlus className="h-3.5 w-3.5" />
                {t("安排跟进")}
              </Button>
            </div>

            {showActForm && (
              <form
                className="mb-3 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await createActivity({
                      targetType: "lead",
                      targetId: detail._id,
                      type: actType,
                      summary: actSummary,
                      dueDate: actDue,
                    });
                    setActSummary("");
                    setShowActForm(false);
                    onNotify("success", "已安排跟进活动");
                  } catch (err) {
                    onNotify("error", errorMessage(err));
                  }
                }}
              >
                <div className="flex gap-2">
                  <NativeSelect
                    size="sm"
                    value={actType}
                    onChange={(e) => setActType(e.target.value as typeof actType)}
                  >
                    <option value="call">{t("电话")}</option>
                    <option value="meeting">{t("会议")}</option>
                    <option value="email">{t("邮件")}</option>
                    <option value="todo">{t("待办")}</option>
                  </NativeSelect>
                  <Input
                    type="date"
                    value={actDue}
                    onChange={(e) => setActDue(e.target.value)}
                    required
                  />
                </div>
                <Input
                  placeholder={t("输入跟进内容摘要…")}
                  value={actSummary}
                  onChange={(e) => setActSummary(e.target.value)}
                  required
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowActForm(false)}
                  >
                    {t("取消")}
                  </Button>
                  <Button type="submit" size="sm">
                    {t("保存")}
                  </Button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              {detail.activities.length === 0 ? (
                <p className="text-xs text-stone-400">{t("暂无跟进活动")}</p>
              ) : (
                detail.activities.map((a) => (
                  <div
                    key={a._id}
                    className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-stone-800">
                        [{t(ACTIVITY_TYPE_LABELS[a.type] ?? a.type)}] {a.summary}
                      </span>
                      <p className="text-stone-400">
                        {t("截止 {date} · 执行人 {assignee}", {
                          date: formatDate(locale, a.dueDate),
                          assignee: a.assigneeName,
                        })}
                      </p>
                    </div>
                    {a.doneAt ? (
                      <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                        {t("已完成")}
                      </Badge>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          try {
                            await completeActivity({ activityId: a._id });
                            onNotify("success", "已完成跟进并写入时间线");
                          } catch (err) {
                            onNotify("error", errorMessage(err));
                          }
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t("完成")}
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Notes Timeline */}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-stone-900">{t("跟进时间线")}</h3>
            <form
              className="mb-3 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!noteText.trim()) return;
                try {
                  await addNote({
                    targetType: "lead",
                    targetId: detail._id,
                    body: noteText,
                  });
                  setNoteText("");
                  onNotify("success", "已添加跟进备注");
                } catch (err) {
                  onNotify("error", errorMessage(err));
                }
              }}
            >
              <Input
                className="flex-1"
                placeholder={t("记录沟通要点、客户反馈…")}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <Button type="submit" size="sm">
                <Send className="h-3.5 w-3.5" />
                {t("发布")}
              </Button>
            </form>

            <div className="space-y-2.5">
              {detail.notes.map((n) => (
                <div
                  key={n._id}
                  className={`rounded-lg border px-3 py-2.5 text-xs ${
                    n.kind === "system"
                      ? "border-stone-100 bg-stone-50 text-stone-600"
                      : "border-stone-200 bg-white text-stone-800"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-stone-400">
                    <span className="font-medium text-stone-600">{n.authorNameSnapshot}</span>
                    <span>{formatDateTime(locale, n.createdAt)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{n.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Sheet>
  );
}
