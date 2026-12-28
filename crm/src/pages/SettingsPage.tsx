import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState } from "../components/ui.js";
import { errorMessage, formatDateTime } from "../lib/format.js";

export function SettingsPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const canConfig = Boolean(session.permissions["crm.config.manage"]?.allowed);
  const canOrg = Boolean(session.permissions["crm.org.read"]?.allowed);
  const canRole = Boolean(session.permissions["crm.role.manage"]?.allowed);

  const settings = useQuery(api.settings.get, {});
  const orgTree = useQuery(api.settings.getOrgTree, canOrg ? {} : "skip");
  const roles = useQuery(api.settings.listRoles, canRole ? {} : "skip");
  const auditLogs = useQuery(api.settings.listAuditLogs, canRole ? {} : "skip");

  const updateUseLeads = useMutation(api.settings.updateUseLeads);
  const upsertLostReason = useMutation(api.settings.upsertLostReason);
  const toggleLostReason = useMutation(api.settings.toggleLostReason);
  const assignRole = useMutation(api.settings.assignRole);
  const revokeRole = useMutation(api.settings.revokeRole);

  const [newReason, setNewReason] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");

  if (!canConfig && !canOrg && !canRole) return <DeniedState />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">系统设置与组织权限</h1>
        <p className="text-xs text-slate-500">
          配置销售管道、丢单原因、线索开关，只读查看组织架构并分配 CRM 角色
        </p>
      </div>

      {canConfig && settings && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">线索功能开关</h2>
              <p className="text-xs text-slate-500">关闭后将隐藏线索入口并禁止新建线索，直接从商机开始跟进</p>
            </div>
            <Button
              variant={settings.useLeads ? "primary" : "outline"}
              size="sm"
              onClick={async () => {
                try {
                  await updateUseLeads({ useLeads: !settings.useLeads });
                  onNotify("success", settings.useLeads ? "已关闭线索功能" : "已开启线索功能");
                } catch (err) {
                  onNotify("error", errorMessage(err));
                }
              }}
            >
              {settings.useLeads ? "已开启（点击关闭）" : "已关闭（点击开启）"}
            </Button>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold text-slate-700">销售阶段</h3>
            <div className="flex flex-wrap gap-2">
              {settings.stages.map((s) => (
                <Badge key={s._id}>
                  {s.name} ({s.defaultProbability}%){s.isWon ? " · 赢单" : ""}
                </Badge>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold text-slate-700">丢单原因</h3>
            <div className="mb-3 flex flex-wrap gap-2">
              {settings.lostReasons.map((r) => (
                <button
                  key={r._id}
                  type="button"
                  onClick={async () => {
                    try {
                      await toggleLostReason({ lostReasonId: r._id, active: !r.active });
                      onNotify("success", `已${r.active ? "停用" : "启用"}「${r.name}」`);
                    } catch (err) {
                      onNotify("error", errorMessage(err));
                    }
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                    r.active
                      ? "border-slate-200 bg-white text-slate-800"
                      : "border-slate-100 bg-slate-100 text-slate-400 line-through"
                  }`}
                >
                  {r.name}
                </button>
              ))}
            </div>
            <form
              className="flex max-w-sm gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newReason.trim()) return;
                try {
                  await upsertLostReason({ name: newReason });
                  setNewReason("");
                  onNotify("success", "已新增丢单原因");
                } catch (err) {
                  onNotify("error", errorMessage(err));
                }
              }}
            >
              <input
                className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                placeholder="新增丢单原因…"
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
              />
              <Button type="submit" variant="outline" size="sm">
                添加
              </Button>
            </form>
          </div>
        </section>
      )}

      {canOrg && orgTree && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">组织架构（只读视图）</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-medium text-slate-500">部门列表</h3>
              <div className="space-y-1.5 text-xs">
                {orgTree.departments.map((d) => (
                  <div key={d._id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span className="font-medium text-slate-800">{d.name}</span>
                    <span className="text-slate-500">负责人：{d.leaderName ?? "-"}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-xs font-medium text-slate-500">成员列表</h3>
              <div className="space-y-1.5 text-xs">
                {orgTree.members.map((m) => (
                  <div key={m._id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span className="font-medium text-slate-800">
                      {m.name} {m.status === "departed" ? "（已离职）" : ""}
                    </span>
                    <span className="text-slate-500">主管：{m.managerName ?? "-"}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {canRole && roles && orgTree && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">角色分配</h2>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedMemberId || !selectedRoleId) return;
              try {
                await assignRole({
                  memberId: selectedMemberId,
                  roleId: selectedRoleId,
                });
                onNotify("success", "角色分配成功");
              } catch (err) {
                onNotify("error", errorMessage(err));
              }
            }}
          >
            <select
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              required
            >
              <option value="">选择在职成员…</option>
              {orgTree.members
                .filter((m) => m.status === "active")
                .map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name}
                  </option>
                ))}
            </select>
            <select
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
              value={selectedRoleId}
              onChange={(e) => setSelectedRoleId(e.target.value)}
              required
            >
              <option value="">选择角色…</option>
              {roles.map((r) => (
                <option key={r._id} value={r._id}>
                  {r.name} ({r.key})
                </option>
              ))}
            </select>
            <Button type="submit" variant="primary" size="sm">
              授予角色
            </Button>
          </form>

          <div className="space-y-3">
            {roles.map((r) => (
              <div key={r._id} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    {r.name} <span className="font-mono text-slate-400">({r.key})</span>
                  </span>
                  <span className="text-slate-500">{r.permissions.length} 项权限</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {r.members.map((m) => (
                    <span
                      key={m.memberId}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5"
                    >
                      {m.name}
                      <button
                        type="button"
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="撤销角色"
                        onClick={async () => {
                          try {
                            await revokeRole({
                              memberId: m.memberId,
                              roleId: r._id,
                            });
                            onNotify("success", `已撤销 ${m.name} 的「${r.name}」角色`);
                          } catch (err) {
                            onNotify("error", errorMessage(err));
                          }
                        }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {canRole && auditLogs && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">审计日志</h2>
          <div className="space-y-1.5 text-xs">
            {auditLogs.slice(0, 20).map((log) => (
              <div key={log._id} className="flex items-center justify-between rounded bg-slate-50 px-3 py-1.5">
                <span>
                  <span className="font-medium text-slate-800">{log.actorNameSnapshot}</span> ·{" "}
                  <span className="font-mono text-indigo-600">{log.action}</span> ·{" "}
                  {log.afterSummary || log.beforeSummary || log.targetId}
                </span>
                <span className="text-slate-400">{formatDateTime(log.createdAt)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
