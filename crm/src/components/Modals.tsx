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
  const createLead = useMutation(api.leads.create);
  const customers = useQuery(api.customers.list, open ? {} : "skip");

  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [expectedAmount, setExpectedAmount] = useState("100000");
  const [source, setSource] = useState("官网留资");
  const [tagsRaw, setTagsRaw] = useState("");
  const [toPool, setToPool] = useState(false);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={defaultType === "lead" ? "新建线索" : "新建商机"}
    >
      <form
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
              expectedAmount: Number(expectedAmount) || 0,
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
          <label className="block text-xs font-medium text-slate-700">标题 *</label>
          <input
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            placeholder="例：XX公司年度数字化采购项目"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">预计金额（元）</label>
            <input
              type="number"
              min={0}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={expectedAmount}
              onChange={(e) => setExpectedAmount(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">来源</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">关联已有客户（可选）</label>
          <select
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
          >
            <option value="">暂不关联，手动填写公司/联系人</option>
            {(customers ?? []).map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">公司名称</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">联系人</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">联系电话</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">标签（逗号分隔）</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              placeholder="重点项目, 华东"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={toPool}
            onChange={(e) => setToPool(e.target.checked)}
          />
          放入公海（不指定负责人）
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" variant="primary">
            确认创建
          </Button>
        </div>
      </form>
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
  const convert = useMutation(api.leads.convert);
  const customers = useQuery(api.customers.list, leadId ? {} : "skip");
  const [mode, setMode] = useState<"create" | "link" | "none">("create");
  const [customerId, setCustomerId] = useState("");
  const [newCustomerName, setNewCustomerName] = useState("");

  return (
    <Modal open={Boolean(leadId)} onClose={onClose} title="线索转为商机">
      <form
        className="space-y-3 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!leadId) return;
          try {
            await convert({
              leadId,
              customerMode: mode,
              customerId: mode === "link" && customerId ? (customerId as Id<"customers">) : undefined,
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
              ["create", "自动新建客户并关联"],
              ["link", "关联已有客户"],
              ["none", "暂不关联客户"],
            ] as const
          ).map(([val, label]) => (
            <label key={val} className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === val}
                onChange={() => setMode(val)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {mode === "create" && (
          <input
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            placeholder="新客户名称（留空则沿用线索公司名）"
            value={newCustomerName}
            onChange={(e) => setNewCustomerName(e.target.value)}
          />
        )}
        {mode === "link" && (
          <select
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            required
          >
            <option value="">请选择客户…</option>
            {(customers ?? []).map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" variant="primary">
            确认转化
          </Button>
        </div>
      </form>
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
  const settings = useQuery(api.settings.get, leadId ? {} : "skip");
  const markLost = useMutation(api.leads.markLost);
  const [reasonId, setReasonId] = useState("");
  const [feedback, setFeedback] = useState("");

  const activeReasons = (settings?.lostReasons ?? []).filter((r) => r.active);

  return (
    <Modal open={Boolean(leadId)} onClose={onClose} title="标记丢单">
      <form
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
          <label className="block text-xs font-medium text-slate-700">丢单原因 *</label>
          <select
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            value={reasonId}
            onChange={(e) => setReasonId(e.target.value)}
            required
          >
            <option value="">请选择丢单原因…</option>
            {activeReasons.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">补充说明</label>
          <textarea
            rows={3}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            placeholder="可选，记录竞品或复盘原因…"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" variant="danger">
            确认丢单
          </Button>
        </div>
      </form>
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
      title={target?.mode === "direct" ? "直接转移负责人" : "发起转移审批"}
    >
      {target && (
        <form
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
          <p className="text-xs text-slate-500">
            转移对象：<span className="font-medium text-slate-800">{target.targetName}</span>
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700">接收负责人 *</label>
            <select
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              value={toMemberId}
              onChange={(e) => setToMemberId(e.target.value)}
              required
            >
              <option value="">请选择在职成员…</option>
              {candidates.map((m) => (
                <option key={m.memberId} value={m.memberId}>
                  {m.name}（{m.departmentName}）
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">转移原因 *</label>
            <textarea
              rows={3}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              placeholder="说明区域调整或交接背景…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          </div>
          {target.targetType === "customer" && (
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={cascade}
                onChange={(e) => setCascade(e.target.checked)}
              />
              连带转移该客户下当前负责人名下所有进行中商机
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" variant="primary">
              {target.mode === "direct" ? "确认转移" : "提交审批"}
            </Button>
          </div>
        </form>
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
  const createCustomer = useMutation(api.customers.create);
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [phone, setPhone] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");

  return (
    <Modal open={open} onClose={onClose} title="新建客户">
      <form
        className="space-y-3 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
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
          <label className="block text-xs font-medium text-slate-700">客户名称 *</label>
          <input
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">所属行业</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">公司电话</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">主联系人姓名</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">主联系人电话</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">标签（逗号分隔）</label>
          <input
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            placeholder="KA大客户, 制造业"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" variant="primary">
            确认创建
          </Button>
        </div>
      </form>
    </Modal>
  );
}
