import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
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
import { fmtDateTime, useAction } from "../lib/request.js";

export function Counts({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const counts = useQuery(api.counts.list, {});
  const opts = useQuery(api.inventory.options, {});
  const createCount = useMutation(api.counts.create);
  const postCount = useMutation(api.counts.post);
  const action = useAction();

  const canWrite = session.permissions.includes("counts.write");
  const [open, setOpen] = useState(false);

  const parties = (opts?.parties ?? []).filter((p: any) => p.kind !== "supplier");
  const [partyId, setPartyId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<{ skuId: string; countedQty: string }[]>([
    { skuId: "", countedQty: "0" },
  ]);

  const partyLocations = (opts?.locations ?? []).filter(
    (l: any) => l.partyId === partyId,
  );

  function openNew() {
    const pId =
      session.partyKind === "store" && session.partyId
        ? session.partyId
        : parties[0]?._id ?? "";
    const loc = (opts?.locations ?? []).find((l: any) => l.partyId === pId);
    setPartyId(pId);
    setLocationId(loc?._id ?? "");
    setNote("");
    setLines([{ skuId: opts?.skus?.[0]?._id ?? "", countedQty: "20" }]);
    action.clearBanner();
    setOpen(true);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("库存盘点")}
        description={t("录入实盘数量并核对账面差异，过账后同事务调整库存余额并记录盘点流水")}
        actions={
          canWrite && (
            <Button type="button" onClick={openNew}>
              <Plus className="size-4" />
              {t("新建盘点单")}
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
            {t("共 {count} 条记录", { count: String(counts?.length ?? 0) })}
          </span>
        </Toolbar>

        {!counts ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : counts.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {t("暂无记录")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("单号")}</TableHead>
                  <TableHead>{t("主体 / 库位")}</TableHead>
                  <TableHead>{t("盘点差异明细")}</TableHead>
                  <TableHead>{t("状态")}</TableHead>
                  <TableHead>{t("时间")}</TableHead>
                  <TableHead className="text-right">{t("操作")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {counts.map((c: any) => (
                  <TableRow key={c._id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {c.no}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{c.partyName}</div>
                      <div className="text-xs text-muted-foreground">
                        {c.warehouseName} · {c.locationName}
                      </div>
                    </TableCell>
                    <TableCell className="space-y-1 text-xs">
                      {c.lines.map((l: any) => (
                        <div key={l._id} className="flex items-center gap-2">
                          <span className="font-medium">{l.productName}</span>
                          <span className="text-muted-foreground">
                            账面 {l.bookQty} → 实盘 {l.countedQty}
                          </span>
                          <Badge
                            variant={
                              Number(l.diffQty) === 0
                                ? "outline"
                                : Number(l.diffQty) > 0
                                  ? "secondary"
                                  : "destructive"
                            }
                          >
                            {Number(l.diffQty) > 0 ? "+" : ""}
                            {l.diffQty}
                          </Badge>
                        </div>
                      ))}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={c.status === "posted" ? "outline" : "secondary"}
                      >
                        {t(c.status === "posted" ? "已过账" : "草稿")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {fmtDateTime(c.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      {c.status === "draft" && canWrite && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={action.busy}
                          onClick={() =>
                            void action.run(
                              "post-" + c._id,
                              (requestId) =>
                                postCount({
                                  requestId,
                                  countId: c._id,
                                  expectedVersion: c.version,
                                }),
                              t("盘点差异已过账调账"),
                            )
                          }
                        >
                          {t("过账调账")}
                        </Button>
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
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{t("新建盘点单")}</SheetTitle>
          </SheetHeader>
          <form
            className="mt-5 space-y-4 px-4 pb-6"
            onSubmit={async (e) => {
              e.preventDefault();
              const loc = partyLocations.find((l: any) => l._id === locationId);
              if (!loc) return;
              const res = await action.run(
                "create-sc",
                (requestId) =>
                  createCount({
                    requestId,
                    partyId: partyId as Id<"parties">,
                    warehouseId: loc.warehouseId,
                    locationId: loc._id,
                    note,
                    postNow: true,
                    lines: lines
                      .filter((l) => l.skuId)
                      .map((l) => ({
                        skuId: l.skuId as Id<"skus">,
                        countedQty: l.countedQty,
                      })),
                  }),
                t("盘点单已过账并更新库存"),
              );
              if (res?.ok) setOpen(false);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("经营主体")}</label>
                <NativeSelect
                  value={partyId}
                  disabled={session.partyKind === "store"}
                  onChange={(e) => {
                    const nextP = e.target.value;
                    setPartyId(nextP);
                    const loc = (opts?.locations ?? []).find(
                      (l: any) => l.partyId === nextP,
                    );
                    setLocationId(loc?._id ?? "");
                  }}
                >
                  {parties.map((p: any) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("盘点库位")}</label>
                <NativeSelect
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                >
                  {partyLocations.map((l: any) => (
                    <option key={l._id} value={l._id}>
                      {l.name} ({l.code})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">{t("实盘明细")}</label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLines([
                      ...lines,
                      { skuId: opts?.skus?.[0]?._id ?? "", countedQty: "0" },
                    ])
                  }
                >
                  <Plus className="size-3.5" />
                  {t("添加一行")}
                </Button>
              </div>
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 rounded-lg border p-2.5"
                >
                  <NativeSelect
                    className="flex-1"
                    value={line.skuId}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, skuId: e.target.value };
                      setLines(next);
                    }}
                  >
                    {(opts?.skus ?? []).map((s: any) => (
                      <option key={s._id} value={s._id}>
                        {s.productName} · {s.spec} ({s.code})
                      </option>
                    ))}
                  </NativeSelect>
                  <Input
                    type="number"
                    min="0"
                    className="w-28"
                    placeholder={t("实盘数")}
                    value={line.countedQty}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, countedQty: e.target.value };
                      setLines(next);
                    }}
                  />
                  {lines.length > 1 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() =>
                        setLines(lines.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t("备注")}</label>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("如：月末抽盘")}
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
                {action.busy ? t("提交中…") : t("过账调账")}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
