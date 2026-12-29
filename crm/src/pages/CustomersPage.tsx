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
import { Plus } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Badge, Button, DeniedState, EmptyState, SearchField } from "../components/ui.js";

export function CustomersPage({
  session,
  onOpenCustomer,
  onOpenCreate,
}: {
  session: ActiveSession;
  onOpenCustomer: (id: Id<"customers">) => void;
  onOpenCreate: () => void;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const canRead = Boolean(session.permissions["crm.customer.read"]?.allowed);
  const canCreate = Boolean(session.permissions["crm.customer.create"]?.allowed);

  const customers = useQuery(api.customers.list, canRead ? { q: q.trim() || undefined } : "skip");

  if (!canRead) return <DeniedState />;
  const list = customers ?? [];

  return (
    <>
      <PageHeader
        title={t("客户")}
        description={t("管理客户档案、联系人、标签及关联线索和商机")}
        actions={
          canCreate && (
            <Button size="sm" onClick={onOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              {t("新建客户")}
            </Button>
          )
        }
      />
      <Panel>
        <Toolbar>
          <SearchField placeholder={t("搜索客户名称/行业…")} value={q} onChange={setQ} />
        </Toolbar>

        {customers === undefined ? (
          <Loading />
        ) : list.length === 0 ? (
          <EmptyState title={t("暂无客户记录")} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("客户名称")}</TableHead>
                <TableHead>{t("行业")}</TableHead>
                <TableHead>{t("主联系人")}</TableHead>
                <TableHead>{t("标签")}</TableHead>
                <TableHead className="text-right">{t("可见的未关闭线索与商机")}</TableHead>
                <TableHead>{t("负责人")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((c) => (
                <TableRow
                  key={c._id}
                  onClick={() => onOpenCustomer(c._id)}
                  className="cursor-pointer hover:bg-stone-50"
                >
                  <TableCell className="font-medium text-ring hover:underline">
                    {c.name}
                    {c.pendingTransferProcessId && (
                      <Badge className="ml-2 bg-amber-50 text-amber-700 border-amber-200">
                        {t("转移中")}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-stone-600">{c.industry || "-"}</TableCell>
                  <TableCell className="text-stone-600">
                    {c.primaryContactName || "-"}
                    {c.primaryContactPhone ? ` · ${c.primaryContactPhone}` : ""}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {c.tags.map((t) => (
                        <Badge key={t}>#{t}</Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-semibold">{c.openLeadsCount}</TableCell>
                  <TableCell className="text-stone-600">{c.ownerName}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}
