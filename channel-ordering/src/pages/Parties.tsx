import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Plus } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { PageHeader, Panel, Toolbar } from "../components/workspace-layout.js";
import { LoadingRows } from "../components/LoadingRows.js";
import { Button } from "../components/ui/button.js";
import { Badge } from "../components/ui/badge.js";
import { Input } from "../components/ui/input.js";
import { NativeSelect } from "../components/ui/native-select.js";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "../components/ui/sheet.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table.js";
import { useI18n } from "../i18n.js";
import { useAction } from "../lib/request.js";

const kindLabel: Record<string, string> = {
  supplier: "供应商",
  distributor: "经销商",
  store: "门店",
};

const zoneLabel: Record<string, string> = {
  storage: "储存",
  picking: "分拣",
  display: "展示",
};

export function Parties({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const parties = useQuery(api.parties.list, {});
  const createParty = useMutation(api.parties.createParty);
  const action = useAction();

  const canWrite = session.permissions.includes("parties.write");
  const [open, setOpen] = useState(false);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"supplier" | "distributor" | "store">("store");
  const [region, setRegion] = useState("");
  const [contact, setContact] = useState("");

  const distributors = (parties ?? []).filter((p: any) => p.kind === "distributor");

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("经营主体")}
        description={t("管理供应商、经销商与下游门店档案及其仓库、作业区（储存 / 分拣 / 展示）")}
        actions={
          canWrite && (
            <Button
              type="button"
              onClick={() => {
                setCode("");
                setName("");
                setRegion("");
                setContact("");
                setOpen(true);
              }}
            >
              <Plus className="size-4" />
              {t("新增经营主体")}
            </Button>
          )
        }
      />

      {action.banner && (
        <div
          role="status"
          className={
            action.banner.kind === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
              : "rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
          }
        >
          {action.banner.text}
        </div>
      )}

      <Panel className="overflow-hidden p-0">
        <Toolbar className="flex items-center justify-between border-b px-4 py-3">
          <span className="text-xs text-muted-foreground">
            {t("共 {count} 条记录", { count: String(parties?.length ?? 0) })}
          </span>
        </Toolbar>

        {!parties ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("编码")}</TableHead>
                  <TableHead>{t("主体名称")}</TableHead>
                  <TableHead>{t("角色类型")}</TableHead>
                  <TableHead>{t("片区与联系人")}</TableHead>
                  <TableHead>{t("仓库与作业区")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parties.map((p: any) => (
                  <TableRow key={p._id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {p.code}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{p.name}</div>
                      {p.parentName && (
                        <div className="text-xs text-muted-foreground">
                          上游：{p.parentName}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={p.kind === "distributor" ? "default" : "secondary"}
                      >
                        {t(kindLabel[p.kind] ?? p.kind)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div>{p.region}</div>
                      <div className="text-muted-foreground">{p.contact}</div>
                    </TableCell>
                    <TableCell className="space-y-1 text-xs">
                      {p.warehouses.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        p.warehouses.map((w: any) => (
                          <div key={w._id} className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{w.name}</span>
                            {w.locations.map((l: any) => (
                              <Badge key={l._id} variant="outline" className="text-[10px]">
                                {l.name} ({t(zoneLabel[l.zone] ?? l.zone)})
                              </Badge>
                            ))}
                          </div>
                        ))
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{t("新增经营主体")}</SheetTitle>
          </SheetHeader>
          <form
            className="mt-5 space-y-3.5 px-4 pb-6"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await action.run(
                "create-party",
                (requestId) =>
                  createParty({
                    requestId,
                    code,
                    name,
                    kind,
                    parentId:
                      kind === "store" && distributors[0]
                        ? distributors[0]._id
                        : undefined,
                    region,
                    contact,
                  }),
                t("经营主体已创建并初始化默认仓库与作业区"),
              );
              if (res?.ok) setOpen(false);
            }}
          >
            <div className="space-y-1">
              <label className="text-xs font-medium">{t("角色类型")}</label>
              <NativeSelect
                value={kind}
                onChange={(e) => setKind(e.target.value as any)}
              >
                <option value="store">{t("门店")}</option>
                <option value="supplier">{t("供应商")}</option>
                <option value="distributor">{t("经销商")}</option>
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">{t("编码")}</label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="STR-WEST"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">{t("名称")}</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="西溪生活馆"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">{t("所属片区")}</label>
              <Input
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="城西片区"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">{t("联系人与电话")}</label>
              <Input
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="张明 / 138-0000-0309"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                {t("取消")}
              </Button>
              <Button type="submit" disabled={action.busy}>
                {t("确认提交")}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
