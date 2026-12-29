import { Loading, AsyncForm, SubmitButton, AsyncButton } from "../components/feedback.js";
import { useI18n } from "../i18n.js";
import { PageHeader, Panel, Toolbar } from "../components/workspace-layout.js";
import { NativeSelect } from "../components/ui/native-select.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table.js";
import React, { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Hand, UserCheck } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState, SearchField, Modal } from "../components/ui.js";
import { errorMessage, formatMoney } from "../lib/format.js";

export function PoolPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const { t, locale } = useI18n();
  const [q, setQ] = useState("");
  const [assignLeadId, setAssignLeadId] = useState<Id<"leads"> | null>(null);
  const [toMemberId, setToMemberId] = useState("");

  const canRead = Boolean(session.permissions["crm.pool.read"]?.allowed);
  const canClaim = Boolean(session.permissions["crm.lead.claim"]?.allowed);
  const canAssign = Boolean(session.permissions["crm.lead.assign"]?.allowed);

  const items = useQuery(api.pool.list, canRead ? { q: q.trim() || undefined } : "skip");
  const members = useQuery(
    api.settings.listOrgPicker,
    canAssign && assignLeadId ? { forPoolAssignment: true } : "skip",
  );
  const claim = useMutation(api.pool.claim);
  const assign = useMutation(api.pool.assign);

  if (!canRead) return <DeniedState />;

  const list = items ?? [];
  return (
    <>
      <PageHeader
        title={t("公海池")}
        description={t("领取尚未分配的线索与商机，或由主管分配给团队成员")}
      />
      <Panel>
        <Toolbar>
          <SearchField placeholder={t("搜索公海记录…")} value={q} onChange={setQ} />
        </Toolbar>

        {items === undefined ? (
          <Loading />
        ) : list.length === 0 ? (
          <EmptyState title={t("公海暂无待领取记录")} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("名称")}</TableHead>
                <TableHead>{t("类型")}</TableHead>
                <TableHead>{t("公司 / 联系人")}</TableHead>
                <TableHead>{t("来源")}</TableHead>
                <TableHead className="text-right">{t("预计金额")}</TableHead>
                <TableHead className="text-right">{t("操作")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((item) => (
                <TableRow key={item._id}>
                  <TableCell className="font-medium text-stone-900">{item.name}</TableCell>
                  <TableCell>
                    <Badge>{item.type === "lead" ? t("线索") : t("商机")}</Badge>
                  </TableCell>
                  <TableCell className="text-stone-600">
                    {[item.companyName, item.contactName].filter(Boolean).join(" · ") || "-"}
                  </TableCell>
                  <TableCell className="text-stone-500">{item.source || "-"}</TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(locale, item.expectedAmount)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex gap-1.5">
                      {canClaim && (
                        <AsyncButton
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
                          {t("领取")}
                        </AsyncButton>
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
                          {t("分配")}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Modal
        open={Boolean(assignLeadId)}
        onClose={() => setAssignLeadId(null)}
        title={t("分配公海记录")}
      >
        <AsyncForm
          loading={!members}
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
          <NativeSelect
            size="sm"
            value={toMemberId}
            onChange={(e) => setToMemberId(e.target.value)}
            required
          >
            <option value="">{t("请选择接收成员…")}</option>
            {(members ?? []).map((m) => (
              <option key={m.memberId} value={m.memberId}>
                {t("{name}（{department}）", { name: m.name, department: m.departmentName })}
              </option>
            ))}
          </NativeSelect>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAssignLeadId(null)}>
              {t("取消")}
            </Button>
            <SubmitButton>{t("确认分配")}</SubmitButton>
          </div>
        </AsyncForm>
      </Modal>
    </>
  );
}
