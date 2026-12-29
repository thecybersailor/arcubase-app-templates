import { Loading, AsyncForm, SubmitButton, AsyncButton } from "../components/feedback.js";
import { useI18n } from "../i18n.js";
import { PageHeader, Panel } from "../components/workspace-layout.js";
import { Input } from "../components/ui/input.js";
import { NativeSelect } from "../components/ui/native-select.js";
import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { type ToastText, Badge, Button, DeniedState } from "../components/ui.js";
import { errorMessage, formatDateTime, roleLabel } from "../lib/format.js";

export function SettingsPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const { t, locale } = useI18n();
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
    <>
      <PageHeader
        title={t("系统设置与组织权限")}
        description={t("按权限查看销售阶段和组织架构，管理丢单原因、线索开关和 CRM 角色分配")}
      />

      {canConfig && !settings && <Loading variant="form" />}
      {canConfig && settings && (
        <Panel className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">{t("线索功能开关")}</h2>
              <p className="text-xs text-stone-500">
                {t("关闭后将隐藏线索入口并禁止新建线索，直接从商机开始跟进")}
              </p>
            </div>
            <AsyncButton
              variant={settings.useLeads ? "default" : "outline"}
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
              {settings.useLeads ? t("已开启（点击关闭）") : t("已关闭（点击开启）")}
            </AsyncButton>
          </div>

          <div className="border-t border-stone-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold text-stone-700">
              {t("销售阶段与默认赢单概率（只读）")}
            </h3>
            <div className="flex flex-wrap gap-2">
              {settings.stages.map((s) => (
                <Badge key={s._id}>
                  {s.name} ({s.defaultProbability}%){s.isWon ? t(" · 赢单") : ""}
                </Badge>
              ))}
            </div>
          </div>

          <div className="border-t border-stone-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold text-stone-700">{t("丢单原因")}</h3>
            <div className="mb-3 flex flex-wrap gap-2">
              {settings.lostReasons.map((r) => (
                <AsyncButton
                  plain
                  key={r._id}
                  type="button"
                  onClick={async () => {
                    try {
                      await toggleLostReason({ lostReasonId: r._id, active: !r.active });
                      onNotify("success", (t) =>
                        r.active
                          ? t("已停用「{name}」", { name: r.name })
                          : t("已启用「{name}」", { name: r.name }),
                      );
                    } catch (err) {
                      onNotify("error", errorMessage(err));
                    }
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                    r.active
                      ? "border-stone-200 bg-white text-stone-800"
                      : "border-stone-100 bg-stone-100 text-stone-400 line-through"
                  }`}
                >
                  {r.name}
                </AsyncButton>
              ))}
            </div>
            <AsyncForm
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
              <Input
                className="flex-1"
                placeholder={t("新增丢单原因…")}
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
              />
              <SubmitButton variant="outline" size="sm">
                {t("添加")}
              </SubmitButton>
            </AsyncForm>
          </div>
        </Panel>
      )}

      {canOrg && !orgTree && <Loading variant="rows" />}
      {canOrg && orgTree && (
        <Panel className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-stone-900">{t("组织架构（只读视图）")}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-medium text-stone-500">{t("部门列表")}</h3>
              <div className="space-y-1.5 text-xs">
                {orgTree.departments.map((d) => (
                  <div
                    key={d._id}
                    className="flex justify-between rounded-lg bg-stone-50 px-3 py-2"
                  >
                    <span className="font-medium text-stone-800">{d.name}</span>
                    <span className="text-stone-500">
                      {t("负责人：")}
                      {d.leaderName ?? "-"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-xs font-medium text-stone-500">{t("成员列表")}</h3>
              <div className="space-y-1.5 text-xs">
                {orgTree.members.map((m) => (
                  <div
                    key={m._id}
                    className="flex justify-between rounded-lg bg-stone-50 px-3 py-2"
                  >
                    <span className="font-medium text-stone-800">
                      {m.name} {m.status === "departed" ? t("（已离职）") : ""}
                    </span>
                    <span className="text-stone-500">
                      {t("主管：")}
                      {m.managerName ?? "-"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      )}

      {canRole && canOrg && !roles && <Loading variant="form" />}
      {canRole && roles && orgTree && (
        <Panel className="space-y-4 p-5">
          <h2 className="text-sm font-semibold text-stone-900">{t("角色分配")}</h2>
          <AsyncForm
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
            <NativeSelect
              size="sm"
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              required
            >
              <option value="">{t("选择在职成员…")}</option>
              {orgTree.members
                .filter((m) => m.status === "active")
                .map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name}
                  </option>
                ))}
            </NativeSelect>
            <NativeSelect
              size="sm"
              value={selectedRoleId}
              onChange={(e) => setSelectedRoleId(e.target.value)}
              required
            >
              <option value="">{t("选择角色…")}</option>
              {roles.map((r) => (
                <option key={r._id} value={r._id}>
                  {roleLabel(r, t)} ({r.key})
                </option>
              ))}
            </NativeSelect>
            <SubmitButton size="sm">{t("授予角色")}</SubmitButton>
          </AsyncForm>

          <div className="space-y-3">
            {roles.map((r) => (
              <div
                key={r._id}
                className="rounded-lg border border-stone-100 bg-stone-50 p-3 text-xs"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-stone-900">
                    {roleLabel(r, t)} <span className="font-mono text-stone-400">({r.key})</span>
                  </span>
                  <span className="text-stone-500">
                    {t("{count} 项权限", { count: r.permissions.length })}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {r.members.map((m) => (
                    <span
                      key={m.memberId}
                      className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5"
                    >
                      {m.name}
                      <AsyncButton
                        plain
                        type="button"
                        className="text-stone-400 hover:text-rose-600 cursor-pointer"
                        title={t("撤销角色")}
                        onClick={async () => {
                          try {
                            await revokeRole({
                              memberId: m.memberId,
                              roleId: r._id,
                            });
                            onNotify("success", (t) =>
                              t("已撤销 {name} 的「{role}」角色", {
                                name: m.name,
                                role: roleLabel(r, t),
                              }),
                            );
                          } catch (err) {
                            onNotify("error", errorMessage(err));
                          }
                        }}
                      >
                        ×
                      </AsyncButton>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {canRole && !auditLogs && <Loading variant="rows" />}
      {canRole && auditLogs && (
        <Panel className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-stone-900">{t("审计日志")}</h2>
          <div className="space-y-1.5 text-xs">
            {auditLogs.slice(0, 20).map((log) => (
              <div
                key={log._id}
                className="flex items-center justify-between rounded bg-stone-50 px-3 py-1.5"
              >
                <span>
                  <span className="font-medium text-stone-800">{log.actorNameSnapshot}</span> ·{" "}
                  <span className="font-mono text-ring">{log.action}</span> ·{" "}
                  {log.afterSummary || log.beforeSummary || log.targetId}
                </span>
                <span className="text-stone-400">{formatDateTime(locale, log.createdAt)}</span>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}
