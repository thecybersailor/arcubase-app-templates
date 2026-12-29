import { Loading, AsyncForm, SubmitButton, AsyncButton } from "./feedback.js";
import { useI18n } from "../i18n.js";
import { Input } from "./ui/input.js";
import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { ArrowRightLeft, Plus, Send, Trash2, User } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import { STATUS_META, errorMessage, formatDateTime, formatMoney } from "../lib/format.js";
import type { ActiveSession } from "./AuthGate.js";
import { Badge, Button, Sheet } from "./ui.js";

export function CustomerDrawer({
  customerId,
  session,
  onClose,
  onNotify,
  onOpenLead,
  onOpenTransfer,
}: {
  customerId: Id<"customers"> | null;
  session: ActiveSession;
  onClose: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
  onOpenLead: (leadId: Id<"leads">) => void;
  onOpenTransfer: (target: {
    targetType: "customer";
    targetId: string;
    targetName: string;
    fromMemberId: string;
    mode: "request" | "direct";
  }) => void;
}) {
  const { t, locale } = useI18n();
  const detail = useQuery(api.customers.get, customerId ? { customerId } : "skip");
  const ownerMemberId = detail?.ownerMemberId;
  const addContact = useMutation(api.customers.addContact);
  const removeContact = useMutation(api.customers.removeContact);
  const removeCustomer = useMutation(api.customers.remove);
  const addNote = useMutation(api.notes.add);

  const [showContactForm, setShowContactForm] = useState(false);
  const [cName, setCName] = useState("");
  const [cTitle, setCTitle] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [noteText, setNoteText] = useState("");

  const canWrite = Boolean(session.permissions["crm.customer.write"]?.allowed);
  const canDelete = Boolean(session.permissions["crm.customer.delete"]?.allowed);
  const canDirect = Boolean(session.permissions["crm.customer.transfer.direct"]?.allowed);
  const canRequest = Boolean(session.permissions["crm.customer.transfer.request"]?.allowed);

  return (
    <Sheet
      open={Boolean(customerId)}
      onClose={onClose}
      title={detail?.name ?? t("加载中…")}
      subtitle={detail ? t("客户 · 负责人：{owner}", { owner: detail.ownerName }) : undefined}
    >
      {!detail ? (
        <Loading variant="form" />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            {detail.industry && <Badge>{detail.industry}</Badge>}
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
            {ownerMemberId && !detail.pendingTransferProcessId && canDirect && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onOpenTransfer({
                    targetType: "customer",
                    targetId: detail._id,
                    targetName: detail.name,
                    fromMemberId: ownerMemberId,
                    mode: "direct",
                  })
                }
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {t("直接转移客户")}
              </Button>
            )}
            {ownerMemberId && !detail.pendingTransferProcessId && !canDirect && canRequest && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onOpenTransfer({
                    targetType: "customer",
                    targetId: detail._id,
                    targetName: detail.name,
                    fromMemberId: ownerMemberId,
                    mode: "request",
                  })
                }
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {t("发起客户转移审批")}
              </Button>
            )}
            {canDelete && (
              <AsyncButton
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50"
                onClick={async () => {
                  try {
                    await removeCustomer({ customerId: detail._id });
                    onNotify("success", "已删除客户");
                    onClose();
                  } catch (err) {
                    onNotify("error", errorMessage(err));
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("删除客户")}
              </AsyncButton>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 p-4 text-xs">
            <div>
              <span className="text-stone-400">{t("电话")}</span>
              <p className="mt-0.5 text-stone-800">{detail.phone || "-"}</p>
            </div>
            <div>
              <span className="text-stone-400">{t("网站")}</span>
              <p className="mt-0.5 text-stone-800">{detail.website || "-"}</p>
            </div>
            <div className="col-span-2">
              <span className="text-stone-400">{t("地址")}</span>
              <p className="mt-0.5 text-stone-800">{detail.address || "-"}</p>
            </div>
          </div>

          {/* Contacts */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-stone-900">
                {t("联系人（{count}）", { count: detail.contacts.length })}
              </h3>
              {canWrite && (
                <Button variant="outline" size="sm" onClick={() => setShowContactForm((v) => !v)}>
                  <Plus className="h-3.5 w-3.5" />
                  {t("新增联系人")}
                </Button>
              )}
            </div>

            {showContactForm && (
              <AsyncForm
                className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await addContact({
                      customerId: detail._id,
                      name: cName,
                      title: cTitle || undefined,
                      phone: cPhone || undefined,
                      email: cEmail || undefined,
                    });
                    setCName("");
                    setCTitle("");
                    setCPhone("");
                    setCEmail("");
                    setShowContactForm(false);
                    onNotify("success", "已添加联系人");
                  } catch (err) {
                    onNotify("error", errorMessage(err));
                  }
                }}
              >
                <Input
                  placeholder={t("姓名*")}
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  required
                />
                <Input
                  placeholder={t("职位")}
                  value={cTitle}
                  onChange={(e) => setCTitle(e.target.value)}
                />
                <Input
                  placeholder={t("手机号")}
                  value={cPhone}
                  onChange={(e) => setCPhone(e.target.value)}
                />
                <Input
                  placeholder={t("邮箱")}
                  value={cEmail}
                  onChange={(e) => setCEmail(e.target.value)}
                />
                <div className="col-span-2 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowContactForm(false)}
                  >
                    {t("取消")}
                  </Button>
                  <SubmitButton size="sm">{t("保存")}</SubmitButton>
                </div>
              </AsyncForm>
            )}

            <div className="space-y-2">
              {detail.contacts.map((c) => (
                <div
                  key={c._id}
                  className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <User className="h-4 w-4 text-stone-400" />
                    <div>
                      <span className="font-medium text-stone-800">{c.name}</span>
                      {c.title && <span className="ml-1.5 text-stone-500">{c.title}</span>}
                      {c.isPrimary && (
                        <Badge className="ml-1.5 bg-violet-50 text-violet-700 border-violet-200">
                          {t("主联系人")}
                        </Badge>
                      )}
                      <p className="text-stone-400">
                        {[c.phone, c.email].filter(Boolean).join(" · ") || t("无联系方式")}
                      </p>
                    </div>
                  </div>
                  {canWrite && (
                    <AsyncButton
                      plain
                      type="button"
                      className="text-stone-400 hover:text-rose-600 cursor-pointer"
                      onClick={async () => {
                        try {
                          await removeContact({ contactId: c._id });
                          onNotify("success", "已删除联系人");
                        } catch (err) {
                          onNotify("error", errorMessage(err));
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </AsyncButton>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Linked Opportunities */}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-stone-900">
              {t("关联销售记录（{count}）", { count: detail.linkedLeads.length })}
            </h3>
            <div className="space-y-2">
              {detail.linkedLeads.length === 0 ? (
                <p className="text-xs text-stone-400">{t("暂无可见的关联线索或商机")}</p>
              ) : (
                detail.linkedLeads.map((l) => (
                  <button
                    key={l._id}
                    type="button"
                    onClick={() => onOpenLead(l._id)}
                    className="flex w-full items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-left text-xs hover:border-violet-300 cursor-pointer"
                  >
                    <div>
                      <p className="font-medium text-stone-800">{l.name}</p>
                      <p className="text-stone-400">
                        {t("负责人：")}
                        {l.ownerMemberId ? l.ownerName : t("公海")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-stone-900">
                        {formatMoney(locale, l.expectedAmount)}
                      </span>
                      <Badge className={STATUS_META[l.status]?.cls}>
                        {t(STATUS_META[l.status]?.label ?? l.status)}
                      </Badge>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Notes */}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-stone-900">{t("客户时间线")}</h3>
            <AsyncForm
              className="mb-3 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!noteText.trim()) return;
                try {
                  await addNote({
                    targetType: "customer",
                    targetId: detail._id,
                    body: noteText,
                  });
                  setNoteText("");
                  onNotify("success", "已添加备注");
                } catch (err) {
                  onNotify("error", errorMessage(err));
                }
              }}
            >
              <Input
                className="flex-1"
                placeholder={t("添加客户跟进备注…")}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <SubmitButton size="sm">
                <Send className="h-3.5 w-3.5" />
                {t("发布")}
              </SubmitButton>
            </AsyncForm>
            <div className="space-y-2">
              {detail.notes.map((n) => (
                <div
                  key={n._id}
                  className="rounded-lg border border-stone-200 bg-stone-50/50 px-3 py-2 text-xs"
                >
                  <div className="flex justify-between text-[11px] text-stone-400">
                    <span className="font-medium text-stone-600">{n.authorNameSnapshot}</span>
                    <span>{formatDateTime(locale, n.createdAt)}</span>
                  </div>
                  <p className="mt-1">{n.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Sheet>
  );
}
