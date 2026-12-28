import React, { useState } from "react";
import { useQuery } from "arcubase/react";
import { Plus, Search } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState } from "../components/ui.js";

export function CustomersPage({
  session,
  onOpenCustomer,
  onOpenCreate,
}: {
  session: ActiveSession;
  onOpenCustomer: (id: Id<"customers">) => void;
  onOpenCreate: () => void;
}) {
  const [q, setQ] = useState("");
  const canRead = Boolean(session.permissions["crm.customer.read"]?.allowed);
  const canCreate = Boolean(session.permissions["crm.customer.create"]?.allowed);

  const customers = useQuery(api.customers.list, canRead ? { q: q.trim() || undefined } : "skip");

  if (!canRead) return <DeniedState />;
  const list = customers ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">客户</h1>
          <p className="text-xs text-slate-500">管理客户档案、联系人、标签及关联商机</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              className="rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs"
              placeholder="搜索客户名称/行业…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {canCreate && (
            <Button variant="primary" size="sm" onClick={onOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              新建客户
            </Button>
          )}
        </div>
      </div>

      {list.length === 0 ? (
        <EmptyState title="暂无客户记录" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5">客户名称</th>
                <th className="px-4 py-2.5">行业</th>
                <th className="px-4 py-2.5">主联系人</th>
                <th className="px-4 py-2.5">标签</th>
                <th className="px-4 py-2.5 text-right">进行中商机</th>
                <th className="px-4 py-2.5">负责人</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((c) => (
                <tr
                  key={c._id}
                  onClick={() => onOpenCustomer(c._id)}
                  className="cursor-pointer hover:bg-slate-50"
                >
                  <td className="px-4 py-2.5 font-medium text-indigo-600 hover:underline">
                    {c.name}
                    {c.pendingTransferProcessId && (
                      <Badge className="ml-2 bg-amber-50 text-amber-700 border-amber-200">
                        转移中
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{c.industry || "-"}</td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {c.primaryContactName || "-"}
                    {c.primaryContactPhone ? ` · ${c.primaryContactPhone}` : ""}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {c.tags.map((t) => (
                        <Badge key={t}>#{t}</Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold">{c.openLeadsCount}</td>
                  <td className="px-4 py-2.5 text-slate-600">{c.ownerName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
