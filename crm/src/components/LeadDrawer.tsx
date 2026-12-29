import { Loading, AsyncForm, SubmitButton, AsyncButton, ActionGroup } from "./feedback.js";
import { useI18n } from "../i18n.js";
import { Input } from "./ui/input.js";
import { NativeSelect } from "./ui/native-select.js";
import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import {
  ArrowRightLeft,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  History,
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
      {!detail || !settings ? (
        <Loading variant="form" />
      ) : (
        <div className="space-y-4 [overflow-wrap:anywhere]">
          <section className="space-y-4 rounded-[12px] border bg-white p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge className={STATUS_META[detail.status]?.cls}>
                {t(STATUS_META[detail.status]?.label ?? detail.status)}
              </Badge>
              {detail.stageName && (
                <Badge className="max-w-full whitespace-normal">{detail.stageName}</Badge>
              )}
              {detail.pendingTransferProcessId && (
                <Badge className="bg-amber-50 text-amber-700 border-amber-200">
                  {t("转移审批中")}
                </Badge>
              )}
              {detail.tags.map((tag) => (
                <Badge
                  key={tag}
                  variant="outline"
                  className="max-w-full whitespace-normal text-muted-foreground"
                >
                  #{tag}
                </Badge>
              ))}
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
              <div>
                <p className="text-xs text-muted-foreground">{t("预计金额")}</p>
                <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
                  {formatMoney(locale, detail.expectedAmount)}
                </p>
              </div>
              <div className="border-l pl-3 sm:min-w-40 sm:pl-5">
                <p className="text-xs text-muted-foreground">{t("成交概率")}</p>
                <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
                  {detail.probability}%
                </p>
              </div>
            </div>

            <div className="grid gap-3 rounded-lg bg-muted/60 p-3 text-xs min-[420px]:grid-cols-2">
              <div>
                <span className="text-muted-foreground">{t("关联客户")}</span>
                <p className="mt-1 text-[13px] leading-5 text-foreground">
                  {detail.customer ? (
                    <button
                      type="button"
                      className="text-left font-medium text-ring hover:underline"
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
                <span className="text-muted-foreground">{t("预计成交日")}</span>
                <p className="mt-1 text-[13px] leading-5 text-foreground">
                  {formatDate(locale, detail.expectedCloseDate)}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">{t("联系人")}</span>
                <p className="mt-1 text-[13px] leading-5 text-foreground">
                  {detail.contactName || "-"}{" "}
                  {detail.contactPhone ? `· ${detail.contactPhone}` : ""}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">{t("来源")}</span>
                <p className="mt-1 text-[13px] leading-5 text-foreground">{detail.source || "-"}</p>
              </div>
              {detail.lostReasonName && (
                <div className="col-span-full rounded-lg bg-rose-50 px-3 py-2 text-rose-700">
                  {t("丢单原因：")}
                  {detail.lostReasonName}
                  {detail.lostFeedback ? ` — ${detail.lostFeedback}` : ""}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2 border-t pt-3 empty:hidden">
              {detail.type === "lead" && detail.status === "open" && canConvert && (
                <Button size="sm" onClick={() => onOpenConvert(detail._id)}>
                  {t("转为商机")}
                </Button>
              )}
              {detail.type === "opportunity" && detail.status === "open" && canWrite && (
                <AsyncButton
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
                </AsyncButton>
              )}
              {detail.status !== "lost" && canWrite && (
                <Button variant="outline" size="sm" onClick={() => onOpenLost(detail._id)}>
                  <XCircle className="h-3.5 w-3.5" />
                  {t("标记丢单")}
                </Button>
              )}
              {detail.status !== "open" && canWrite && (
                <AsyncButton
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
                </AsyncButton>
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
                <AsyncButton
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
                </AsyncButton>
              )}
            </div>
          </section>

          {/* Stage Selector for Open Opportunities */}
          {detail.type === "opportunity" &&
            detail.status === "open" &&
            canWrite &&
            settings &&
            detail.stageId && (
              <div className="rounded-[12px] border bg-white p-4">
                <p className="mb-3 text-sm font-semibold">{t("推进商机阶段")}</p>
                <ActionGroup className="flex flex-wrap gap-1.5">
                  {settings.stages
                    .filter((s) => s.active)
                    .map((s) => (
                      <AsyncButton
                        plain
                        key={s._id}
                        type="button"
                        aria-pressed={s._id === detail.stageId}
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
                        className={`inline-flex min-h-9 max-w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          s._id === detail.stageId
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-white text-secondary-foreground hover:bg-muted"
                        }`}
                      >
                        {s._id === detail.stageId && <Check className="size-3.5 shrink-0" />}
                        <span>{s.name}</span>
                      </AsyncButton>
                    ))}
                </ActionGroup>
              </div>
            )}

          {/* Activities */}
          <section className="rounded-[12px] border bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <CalendarClock className="size-4 text-sky-600" />
                {t("跟进活动")}
              </h3>
              <Button
                variant={showActForm ? "secondary" : "outline"}
                size="sm"
                aria-expanded={showActForm}
                onClick={() => setShowActForm((v) => !v)}
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                {t("安排跟进")}
              </Button>
            </div>

            {showActForm && (
              <AsyncForm
                className="mb-3 space-y-2 rounded-lg bg-muted/60 p-3"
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
                <div className="grid gap-2 min-[420px]:grid-cols-2">
                  <NativeSelect
                    className="bg-white"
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
                    className="bg-white"
                    value={actDue}
                    onChange={(e) => setActDue(e.target.value)}
                    required
                  />
                </div>
                <Input
                  className="bg-white"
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
                  <SubmitButton size="sm">{t("保存")}</SubmitButton>
                </div>
              </AsyncForm>
            )}

            <div className="divide-y">
              {detail.activities.length === 0 ? (
                <p className="rounded-lg bg-muted/60 py-5 text-center text-xs text-muted-foreground">
                  {t("暂无跟进活动")}
                </p>
              ) : (
                detail.activities.map((a) => (
                  <div
                    key={a._id}
                    className="flex items-center justify-between gap-3 py-3 text-xs first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium leading-5">
                        <Badge className="mr-1.5">
                          {t(ACTIVITY_TYPE_LABELS[a.type] ?? a.type)}
                        </Badge>
                        {a.summary}
                      </p>
                      <p className="mt-1 text-muted-foreground">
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
                      <AsyncButton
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
                      </AsyncButton>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Notes Timeline */}
          <section className="rounded-[12px] border bg-white p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <History className="size-4 text-violet-600" />
              {t("跟进时间线")}
            </h3>
            <AsyncForm
              className="flex items-center gap-2"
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
              <SubmitButton size="sm">
                <Send className="h-3.5 w-3.5" />
                {t("发布")}
              </SubmitButton>
            </AsyncForm>

            <div className="mt-4 ml-1.5 space-y-4 border-l pl-4 empty:hidden">
              {detail.notes.map((n) => (
                <div
                  key={n._id}
                  className={`relative text-xs leading-5 before:absolute before:top-1.5 before:-left-5 before:size-2 before:rounded-full before:ring-4 before:ring-white ${
                    n.kind === "system"
                      ? "text-muted-foreground before:bg-stone-300"
                      : "text-foreground before:bg-violet-500"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
                    <span className="font-medium text-stone-600">{n.authorNameSnapshot}</span>
                    <span>{formatDateTime(locale, n.createdAt)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{n.body}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </Sheet>
  );
}
