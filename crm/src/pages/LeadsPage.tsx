import React, { useState } from "react";
import { useQuery } from "arcubase/react";
import { ArrowRight, Plus, Search } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState } from "../components/ui.js";
import { STATUS_META, formatMoney } from "../lib/format.js";

export function LeadsPage({
  session,
  onOpenLead,
  onOpenCreate,
  onOpenConvert,
}: {
  session: ActiveSession;
  onOpenLead: (id: Id<"leads">) => void;
  onOpenCreate: () => void;
  onOpenConvert: (id: Id<"leads">) => void;
}) {
  const [q, setQ] = useState("");
  const canRead = Boolean(session.permissions["crm.lead.read"]?.allowed);
  const canCreate = Boolean(session.permissions["crm.lead.create"]?.allowed);
  const canConvert = Boolean(session.permissions["crm.lead.convert"]?.allowed);

  const leads = useQuery(
    api.leads.list,
    canRead ? { type: "lead", q: q.trim() || undefined } : "skip",
  );

  if (!canRead) return <DeniedState />;

  const items = leads ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">线索</h1>
          <p className="text-xs text-slate-500">管理待甄别线索，支持一键转化为商机</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              className="rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs"
              placeholder="搜索线索…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {canCreate && session.useLeads && (
            <Button variant="primary" size="sm" onClick={onOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              新建线索
            </Button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState title="暂无线索记录" description="新建线索或从公海领取后将展示在这里" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5">线索标题</th>
                <th className="px-4 py-2.5">公司 / 联系人</th>
                <th className="px-4 py-2.5">来源</th>
                <th className="px-4 py-2.5 text-right">预计金额</th>
                <th className="px-4 py-2.5">状态</th>
                <th className="px-4 py-2.5">负责人</th>
                <th className="px-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item._id} className="hover:bg-slate-50">
                  <td
                    onClick={() => onOpenLead(item._id)}
                    className="cursor-pointer px-4 py-2.5 font-medium text-indigo-600 hover:underline"
                  >
                    {item.name}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {[item.companyName, item.contactName].filter(Boolean).join(" · ") || "-"}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{item.source || "-"}</td>
                  <td className="px-4 py-2.5 text-right font-semibold">
                    {formatMoney(item.expectedAmount)}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge className={STATUS_META[item.status]?.cls}>
                      {STATUS_META[item.status]?.label}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{item.ownerName}</td>
                  <td className="px-4 py-2.5 text-right">
                    {item.status === "open" && canConvert && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenConvert(item._id)}
                      >
                        转为商机
                        <ArrowRight className="h-3 w-3" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
