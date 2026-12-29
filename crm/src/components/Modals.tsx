import { AsyncForm, SubmitButton } from "./feedback.js";
import { useI18n } from "../i18n.js";
import { Input } from "./ui/input.js";
import { NativeSelect } from "./ui/native-select.js";
import { Checkbox } from "./ui/checkbox.js";
import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import { errorMessage } from "../lib/format.js";
import { Button, Modal } from "./ui.js";

export function CreateLeadModal({
  open,
  defaultType,
  onClose,
  onNotify,
}: {
  open: boolean;
  defaultType: "lead" | "opportunity";
  onClose: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const { t } = useI18n();
  const createLead = useMutation(api.leads.create);
  const customers = useQuery(api.customers.list, open ? {} : "skip");

  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [expectedAmount, setExpectedAmount] = useState("");
  const [source, setSource] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [toPool, setToPool] = useState(false);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={defaultType === "lead" ? t("新建线索") : t("新建商机")}
    >
      <AsyncForm
        loading={!customers}
        className="space-y-3 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await createLead({
              type: defaultType,
              name,
              customerId: customerId ? (customerId as Id<"customers">) : undefined,
              companyName: companyName || undefined,
              contactName: contactName || undefined,
              contactPhone: contactPhone || undefined,
              expectedAmount: Number(expectedAmount),
              source: source || undefined,
              ownerMemberId: toPool ? null : undefined,
              tags: tagsRaw
                .split(/[,，]/)
                .map((t) => t.trim())
                .filter(Boolean),
            });
            setName("");
            setCompanyName("");
            setContactName("");
            setContactPhone("");
            setCustomerId("");
            setTagsRaw("");
            setToPool(false);
            onNotify("success", defaultType === "lead" ? "线索已创建" : "商机已创建");
            onClose();
          } catch (err) {
            onNotify("error", errorMessage(err));
          }
        }}
      >
        <div>
          <label className="block text-xs font-medium text-stone-700">{t("标题 *")}</label>
          <Input
            className="mt-1"
            placeholder={t("例：XX公司年度数字化采购项目")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-stone-700">
              {t("预计金额（元，留空按 0 计）")}
            </label>
            <Input
              type="number"
              min={0}
              className="mt-1"
              value={expectedAmount}
              onChange={(e) => setExpectedAmount(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("来源")}</label>
            <Input className="mt-1" value={source} onChange={(e) => setSource(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-700">
            {t("关联已有客户（可选）")}
          </label>
          <NativeSelect
            className="mt-1"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
          >
            <option value="">{t("暂不关联，手动填写公司/联系人")}</option>
            {(customers ?? []).map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("公司名称")}</label>
            <Input
              className="mt-1"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("联系人")}</label>
            <Input
              className="mt-1"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("联系电话")}</label>
            <Input
              className="mt-1"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700">
              {t("标签（逗号分隔）")}
            </label>
            <Input
              className="mt-1"
              placeholder={t("重点项目, 华东")}
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs text-stone-600">
          <Checkbox checked={toPool} onCheckedChange={(checked) => setToPool(checked === true)} />
          {t("放入公海（不指定负责人）")}
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("取消")}
          </Button>
          <SubmitButton>{t("确认创建")}</SubmitButton>
        </div>
      </AsyncForm>
    </Modal>
  );
}

export function ConvertLeadModal({
  leadId,
  onClose,
  onNotify,
}: {
  leadId: Id<"leads"> | null;
  onClose: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const { t } = useI18n();
  const convert = useMutation(api.leads.convert);
  const customers = useQuery(api.customers.list, leadId ? {} : "skip");
  const [mode, setMode] = useState<"create" | "link" | "none">("create");
  const [customerId, setCustomerId] = useState("");
  const [newCustomerName, setNewCustomerName] = useState("");

  return (
    <Modal open={Boolean(leadId)} onClose={onClose} title={t("线索转为商机")}>
      <AsyncForm
        loading={!customers}
        className="space-y-3 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!leadId) return;
          try {
            await convert({
              leadId,
              customerMode: mode,
              customerId:
                mode === "link" && customerId ? (customerId as Id<"customers">) : undefined,
              newCustomerName: mode === "create" && newCustomerName ? newCustomerName : undefined,
            });
            onNotify("success", "线索已成功转化为商机");
            onClose();
          } catch (err) {
            onNotify("error", errorMessage(err));
          }
        }}
      >
        <div className="space-y-2 text-xs">
          {(
            [
              ["create", t("自动新建客户并关联")],
              ["link", t("关联已有客户")],
              ["none", t("保持现有客户关联，未关联则留空")],
            ] as const
          ).map(([val, label]) => (
            <label key={val} className="flex items-center gap-2">
              <input type="radio" checked={mode === val} onChange={() => setMode(val)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {mode === "create" && (
          <Input
            placeholder={t("新客户名称（留空则沿用线索公司名）")}
            value={newCustomerName}
            onChange={(e) => setNewCustomerName(e.target.value)}
          />
        )}
        {mode === "link" && (
          <NativeSelect
            size="sm"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            required
          >
            <option value="">{t("请选择客户…")}</option>
            {(customers ?? []).map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("取消")}
          </Button>
          <SubmitButton>{t("确认转化")}</SubmitButton>
        </div>
      </AsyncForm>
    </Modal>
  );
}

export function MarkLostModal({
  leadId,
  onClose,
  onNotify,
}: {
  leadId: Id<"leads"> | null;
  onClose: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const { t } = useI18n();
  const settings = useQuery(api.settings.get, leadId ? {} : "skip");
  const markLost = useMutation(api.leads.markLost);
  const [reasonId, setReasonId] = useState("");
  const [feedback, setFeedback] = useState("");

  const activeReasons = (settings?.lostReasons ?? []).filter((r) => r.active);

  return (
    <Modal open={Boolean(leadId)} onClose={onClose} title={t("标记丢单")}>
      <AsyncForm
        loading={!settings}
        className="space-y-3 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!leadId || !reasonId) return;
          try {
            await markLost({
              leadId,
              lostReasonId: reasonId as Id<"lostReasons">,
              feedback: feedback || undefined,
            });
            setReasonId("");
            setFeedback("");
            onNotify("success", "已标记丢单");
            onClose();
          } catch (err) {
            onNotify("error", errorMessage(err));
          }
        }}
      >
        <div>
          <label className="block text-xs font-medium text-stone-700">{t("丢单原因 *")}</label>
          <NativeSelect
            className="mt-1"
            value={reasonId}
            onChange={(e) => setReasonId(e.target.value)}
            required
          >
            <option value="">{t("请选择丢单原因…")}</option>
            {activeReasons.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-700">{t("补充说明")}</label>
          <textarea
            rows={3}
            className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm"
            placeholder={t("可选，记录竞品或复盘原因…")}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("取消")}
          </Button>
          <SubmitButton variant="destructive">{t("确认丢单")}</SubmitButton>
        </div>
      </AsyncForm>
    </Modal>
  );
}

export function TransferModal({
  target,
  onClose,
  onNotify,
}: {
  target: {
    targetType: "lead" | "customer";
    targetId: string;
    targetName: string;
    fromMemberId: string;
    mode: "request" | "direct";
  } | null;
  onClose: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const { t } = useI18n();
  const members = useQuery(api.settings.listOrgPicker, target ? {} : "skip");
  const requestTransfer = useMutation(api.transfers.request);
  const directTransfer = useMutation(api.transfers.direct);

  const [toMemberId, setToMemberId] = useState("");
  const [reason, setReason] = useState("");
  const [cascade, setCascade] = useState(true);

  const candidates = (members ?? []).filter((m) => m.memberId !== target?.fromMemberId);

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target?.mode === "direct" ? t("直接转移负责人") : t("发起转移审批")}
    >
      {target && (
        <AsyncForm
          loading={!members}
          className="space-y-3 text-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!toMemberId) return;
            try {
              const payload = {
                targetType: target.targetType,
                targetId: target.targetId,
                fromMemberId: target.fromMemberId,
                toMemberId: toMemberId,
                reason,
                cascadeOpenLeads: target.targetType === "customer" ? cascade : false,
              };
              if (target.mode === "direct") {
                await directTransfer(payload);
                onNotify("success", "已完成负责人转移");
              } else {
                await requestTransfer(payload);
                onNotify("success", "转移审批已提交给直属主管");
              }
              setToMemberId("");
              setReason("");
              onClose();
            } catch (err) {
              onNotify("error", errorMessage(err));
            }
          }}
        >
          <p className="text-xs text-stone-500">
            {t("转移对象：")}
            <span className="font-medium text-stone-800">{target.targetName}</span>
          </p>
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("接收负责人 *")}</label>
            <NativeSelect
              className="mt-1"
              value={toMemberId}
              onChange={(e) => setToMemberId(e.target.value)}
              required
            >
              <option value="">{t("请选择在职成员…")}</option>
              {candidates.map((m) => (
                <option key={m.memberId} value={m.memberId}>
                  {t("{name}（{department}）", { name: m.name, department: m.departmentName })}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("转移原因 *")}</label>
            <textarea
              rows={3}
              className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm"
              placeholder={t("说明区域调整或交接背景…")}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          </div>
          {target.targetType === "customer" && (
            <label className="flex items-center gap-2 text-xs text-stone-600">
              <Checkbox
                checked={cascade}
                onCheckedChange={(checked) => setCascade(checked === true)}
              />
              {t(
                "同时转移原负责人名下与该客户关联的未转化线索和进行中商机，跳过已关闭或正在转移审批的记录",
              )}
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("取消")}
            </Button>
            <SubmitButton>{target.mode === "direct" ? t("确认转移") : t("提交审批")}</SubmitButton>
          </div>
        </AsyncForm>
      )}
    </Modal>
  );
}

export function CreateCustomerModal({
  open,
  onClose,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const { t } = useI18n();
  const createCustomer = useMutation(api.customers.create);
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [phone, setPhone] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");

  return (
    <Modal open={open} onClose={onClose} title={t("新建客户")}>
      <AsyncForm
        className="space-y-3 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (contactPhone.trim() && !contactName.trim()) {
              onNotify("error", "填写主联系人电话时，请同时填写主联系人姓名");
              return;
            }
            await createCustomer({
              name,
              industry: industry || undefined,
              phone: phone || undefined,
              tags: tagsRaw
                .split(/[,，]/)
                .map((t) => t.trim())
                .filter(Boolean),
              primaryContact: contactName.trim()
                ? { name: contactName.trim(), phone: contactPhone || undefined }
                : undefined,
            });
            setName("");
            setIndustry("");
            setPhone("");
            setContactName("");
            setContactPhone("");
            setTagsRaw("");
            onNotify("success", "客户已创建");
            onClose();
          } catch (err) {
            onNotify("error", errorMessage(err));
          }
        }}
      >
        <div>
          <label className="block text-xs font-medium text-stone-700">{t("客户名称 *")}</label>
          <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("所属行业")}</label>
            <Input
              className="mt-1"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("公司电话")}</label>
            <Input className="mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-stone-700">
              {t("主联系人姓名")}
              {contactPhone.trim() && " *"}
            </label>
            <Input
              required={Boolean(contactPhone.trim())}
              className="mt-1"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700">{t("主联系人电话")}</label>
            <Input
              className="mt-1"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-700">
            {t("标签（逗号分隔）")}
          </label>
          <Input
            className="mt-1"
            placeholder={t("KA大客户, 制造业")}
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("取消")}
          </Button>
          <SubmitButton>{t("确认创建")}</SubmitButton>
        </div>
      </AsyncForm>
    </Modal>
  );
}
