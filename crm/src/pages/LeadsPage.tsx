import { Loading } from "../components/feedback.js";
import { useI18n } from "../i18n.js";
import { PageHeader, Panel, Toolbar } from "../components/workspace-layout.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table.js";
import React, { useState } from "react";
import { useQuery } from "arcubase/react";
import { ArrowRight, Plus } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState, SearchField } from "../components/ui.js";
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
  const { t, locale } = useI18n();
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
    <>
      <PageHeader
        title={t("线索")}
        description={t("管理待甄别线索，支持一键转化为商机")}
        actions={
          canCreate &&
          session.useLeads && (
            <Button size="sm" onClick={onOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              {t("新建线索")}
            </Button>
          )
        }
      />
      <Panel>
        <Toolbar>
          <SearchField placeholder={t("搜索线索…")} value={q} onChange={setQ} />
        </Toolbar>

        {leads === undefined ? (
          <Loading />
        ) : items.length === 0 ? (
          <EmptyState
            title={t("暂无线索记录")}
            description={t("新建线索或从公海领取后将展示在这里")}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("线索标题")}</TableHead>
                <TableHead>{t("公司 / 联系人")}</TableHead>
                <TableHead>{t("来源")}</TableHead>
                <TableHead className="text-right">{t("预计金额")}</TableHead>
                <TableHead>{t("状态")}</TableHead>
                <TableHead>{t("负责人")}</TableHead>
                <TableHead className="text-right">{t("操作")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item._id}>
                  <TableCell
                    onClick={() => onOpenLead(item._id)}
                    className="cursor-pointer font-medium text-ring hover:underline"
                  >
                    {item.name}
                  </TableCell>
                  <TableCell className="text-stone-600">
                    {[item.companyName, item.contactName].filter(Boolean).join(" · ") || "-"}
                  </TableCell>
                  <TableCell className="text-stone-500">{item.source || "-"}</TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(locale, item.expectedAmount)}
                  </TableCell>
                  <TableCell>
                    <Badge className={STATUS_META[item.status]?.cls}>
                      {t(STATUS_META[item.status]?.label ?? item.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-stone-600">{item.ownerName}</TableCell>
                  <TableCell className="text-right">
                    {item.status === "open" && canConvert && (
                      <Button variant="outline" size="sm" onClick={() => onOpenConvert(item._id)}>
                        {t("转为商机")}
                        <ArrowRight className="h-3 w-3" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}
