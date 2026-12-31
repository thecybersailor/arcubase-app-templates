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
import { fmtDateTime, fmtMoney, useAction } from "../lib/request.js";

export function Purchases({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const purchases = useQuery(api.purchases.list, {});
  const opts = useQuery(api.inventory.options, {});
  const createPo = useMutation(api.purchases.create);
  const receivePo = useMutation(api.purchases.receive);
  const action = useAction();

  const canWrite = session.permissions.includes("purchases.write");
  const [open, setOpen] = useState(false);

  const suppliers = (opts?.parties ?? []).filter((p: any) => p.kind === "supplier");
  const distParties = (opts?.parties ?? []).filter(
    (p: any) => p.kind === "distributor",
  );
  const distLocations = (opts?.locations ?? []).filter((l: any) =>
    distParties.some((d: any) => d._id === l.partyId),
  );

  const [supplierId, setSupplierId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<
    { skuId: string; qty: string; unitCost: string }[]
  >([{ skuId: "", qty: "50", unitCost: "25" }]);

  function openNew() {
    setSupplierId(suppliers[0]?._id ?? "");
    setLocationId(distLocations[0]?._id ?? "");
    setNote("");
    setLines([
      {
        skuId: opts?.skus?.[0]?._id ?? "",
        qty: "50",
        unitCost: "28",
      },
    ]);
    action.clearBanner();
    setOpen(true);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("上游采购")}
        description={t("经销商向厂家或供应商采购进货并验收入库，同事务写入库存余额与流水")}
        actions={
          canWrite && (
            <Button type="button" onClick={openNew}>
              <Plus className="size-4" />
              {t("新建上游采购")}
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
            {t("共 {count} 条记录", { count: String(purchases?.length ?? 0) })}
          </span>
        </Toolbar>

        {!purchases ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("单号")}</TableHead>
                  <TableHead>{t("供应商")}</TableHead>
                  <TableHead>{t("入库仓库 / 库位")}</TableHead>
                  <TableHead>{t("商品明细")}</TableHead>
                  <TableHead>{t("状态")}</TableHead>
                  <TableHead className="text-right">{t("金额")}</TableHead>
                  <TableHead>{t("时间")}</TableHead>
                  <TableHead className="text-right">{t("操作")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {purchases.map((po: any) => (
                  <TableRow key={po._id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {po.no}
                    </TableCell>
                    <TableCell className="font-medium">{po.supplierName}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {po.warehouseName} · {po.locationName}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {po.lines
                        .map((l: any) => `${l.productName} × ${l.qty}`)
                        .join("，")}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={po.status === "received" ? "outline" : "secondary"}
                      >
                        {t(po.status === "received" ? "已入库" : "草稿")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {fmtMoney(po.totalAmount)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {fmtDateTime(po.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      {po.status === "draft" && canWrite && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={action.busy}
                          onClick={() =>
                            void action.run(
                              "recv-" + po._id,
                              (requestId) =>
                                receivePo({
                                  requestId,
                                  purchaseId: po._id,
                                  expectedVersion: po.version,
                                }),
                              t("采购单已入库"),
                            )
                          }
                        >
                          {t("确认入库")}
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
            <SheetTitle>{t("新建上游采购")}</SheetTitle>
          </SheetHeader>
          <form
            className="mt-5 space-y-4 px-4 pb-6"
            onSubmit={async (e) => {
              e.preventDefault();
              const loc = distLocations.find((l: any) => l._id === locationId);
              if (!loc) return;
              const res = await action.run(
                "create-po",
                (requestId) =>
                  createPo({
                    requestId,
                    supplierId: supplierId as Id<"parties">,
                    warehouseId: loc.warehouseId,
                    locationId: loc._id,
                    note,
                    receiveNow: true,
                    lines: lines
                      .filter((l) => l.skuId && Number(l.qty) > 0)
                      .map((l) => ({
                        skuId: l.skuId as Id<"skus">,
                        qty: l.qty,
                        unitCost: l.unitCost,
                      })),
                  }),
                t("上游采购已入库"),
              );
              if (res?.ok) setOpen(false);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("供应商")}</label>
                <NativeSelect
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                >
                  {suppliers.map((s: any) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("入库库位")}</label>
                <NativeSelect
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                >
                  {distLocations.map((l: any) => (
                    <option key={l._id} value={l._id}>
                      {l.name} ({l.code})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">{t("采购明细")}</label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLines([
                      ...lines,
                      {
                        skuId: opts?.skus?.[0]?._id ?? "",
                        qty: "50",
                        unitCost: "28",
                      },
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
                  className="grid grid-cols-12 items-center gap-2 rounded-lg border p-2.5"
                >
                  <NativeSelect
                    className="col-span-6"
                    value={line.skuId}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, skuId: e.target.value };
                      setLines(next);
                    }}
                  >
                    {(opts?.skus ?? []).map((s: any) => (
                      <option key={s._id} value={s._id}>
                        {s.productName} · {s.spec}
                      </option>
                    ))}
                  </NativeSelect>
                  <Input
                    className="col-span-3"
                    type="number"
                    min="1"
                    placeholder={t("数量")}
                    value={line.qty}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, qty: e.target.value };
                      setLines(next);
                    }}
                  />
                  <Input
                    className="col-span-2"
                    placeholder={t("成本")}
                    value={line.unitCost}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, unitCost: e.target.value };
                      setLines(next);
                    }}
                  />
                  {lines.length > 1 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="col-span-1"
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
              <Input value={note} onChange={(e) => setNote(e.target.value)} />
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
                {action.busy ? t("提交中…") : t("确认入库")}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
