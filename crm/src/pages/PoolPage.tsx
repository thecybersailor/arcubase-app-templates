import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Hand, Search, UserCheck } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState, Modal } from "../components/ui.js";
import { errorMessage, formatMoney } from "../lib/format.js";

export function PoolPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const [q, setQ] = useState("");
  const [assignLeadId, setAssignLeadId] = useState<Id<"leads"> | null>(null);
  const [toMemberId, setToMemberId] = useState("");

  const canRead = Boolean(session.permissions["crm.pool.read"]?.allowed);
  const canClaim = Boolean(session.permissions["crm.lead.claim"]?.allowed);
  const canAssign = Boolean(session.permissions["crm.lead.assign"]?.allowed);

  const items = useQuery(api.pool.list, canRead ? { q: q.trim() || undefined } : "skip");
  const members = useQuery(api.settings.listOrgPicker, canAssign && assignLeadId ? {} : "skip");
  const claim = useMutation(api.pool.claim);
  const assign = useMutation(api.pool.assign);

  if (!canRead) return <DeniedState />;

  const list = items ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">公海池</h1>
          <p className="text-xs text-slate-500">未分配负责人的线索与商机，支持原子领取或主管分配</p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            className="rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs"
            placeholder="搜索公海记录…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      {list.length === 0 ? (
        <EmptyState title="公海暂无待领取记录" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5">名称</th>
                <th className="px-4 py-2.5">类型</th>
                <th className="px-4 py-2.5">公司 / 联系人</th>
                <th className="px-4 py-2.5">来源</th>
                <th className="px-4 py-2.5 text-right">预计金额</th>
                <th className="px-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((item) => (
                <tr key={item._id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{item.name}</td>
                  <td className="px-4 py-2.5">
                    <Badge>{item.type === "lead" ? "线索" : "商机"}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {[item.companyName, item.contactName].filter(Boolean).join(" · ") || "-"}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{item.source || "-"}</td>
                  <td className="px-4 py-2.5 text-right font-semibold">
                    {formatMoney(item.expectedAmount)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      {canClaim && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={async () => {
                            try {
                              await claim({ leadId: item._id });
                              onNotify("success", "已成功领取到本人名下");
                            } catch (err) {
                              onNotify("error", errorMessage(err));
                            }
                          }}
                        >
                          <Hand className="h-3.5 w-3.5" />
                          领取
                        </Button>
                      )}
                      {canAssign && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setAssignLeadId(item._id);
                            setToMemberId("");
                          }}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          分配
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(assignLeadId)}
        onClose={() => setAssignLeadId(null)}
        title="分配公海记录"
      >
        <form
          className="space-y-3 text-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!assignLeadId || !toMemberId) return;
            try {
              await assign({
                leadId: assignLeadId,
                toMemberId: toMemberId,
              });
              setAssignLeadId(null);
              onNotify("success", "已分配给指定成员");
            } catch (err) {
              onNotify("error", errorMessage(err));
            }
          }}
        >
          <select
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            value={toMemberId}
            onChange={(e) => setToMemberId(e.target.value)}
            required
          >
            <option value="">请选择接收成员…</option>
            {(members ?? []).map((m) => (
              <option key={m.memberId} value={m.memberId}>
                {m.name}（{m.departmentName}）
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAssignLeadId(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary">
              确认分配
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
