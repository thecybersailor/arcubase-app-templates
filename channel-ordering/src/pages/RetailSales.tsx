import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { CheckCircle2, Plus, Trash2 } from "lucide-react";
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

const payLabels: Record<string, string> = {
  external_qr: "外部扫码",
  cash: "现金",
  card: "刷卡",
  transfer: "转账",
};

export function RetailSales({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const sales = useQuery(api.retailSales.list, {});
  const opts = useQuery(api.inventory.options, {});
  const recordSale = useMutation(api.retailSales.record);
  const action = useAction();

  const canWrite = session.permissions.includes("retail.write");
  const [open, setOpen] = useState(false);

  const stores = (opts?.parties ?? []).filter((p: any) => p.kind === "store");
  const [storeId, setStoreId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [customerName, setCustomerName] = useState("到店顾客");
  const [paymentMethod, setPaymentMethod] = useState<
    "external_qr" | "cash" | "card" | "transfer"
  >("external_qr");
  const [paymentRef, setPaymentRef] = useState("");
  const [lines, setLines] = useState<{ skuId: string; qty: string }[]>([
    { skuId: "", qty: "1" },
  ]);

  const storeLocations = (opts?.locations ?? []).filter(
    (l: any) => l.partyId === storeId,
  );

  function openNew() {
    const sId =
      session.partyKind === "store" && session.partyId
        ? session.partyId
        : stores[0]?._id ?? "";
    const loc = (opts?.locations ?? []).find((l: any) => l.partyId === sId);
    setStoreId(sId);
    setLocationId(loc?._id ?? "");
    setCustomerName("到店顾客");
    setPaymentMethod("external_qr");
    setPaymentRef("");
    setLines([{ skuId: opts?.skus?.[0]?._id ?? "", qty: "1" }]);
    action.clearBanner();
    setOpen(true);
  }

  const draftTotal = lines.reduce((acc, line) => {
    const sku = opts?.skus?.find((s: any) => s._id === line.skuId);
    return acc + (Number(line.qty) || 0) * Number(sku?.retailPrice ?? 0);
  }, 0);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("门店零售")}
        description={t("门店面向消费者记录零售成交并实时扣减门店库存；收款由员工核对外部到账结果后登记")}
        actions={
          canWrite && (
            <Button type="button" onClick={openNew}>
              <Plus className="size-4" />
              {t("记录零售收银")}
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
            {t("共 {count} 条记录", { count: String(sales?.length ?? 0) })}
          </span>
        </Toolbar>

        {!sales ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : sales.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {t("暂无记录")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("单号")}</TableHead>
                  <TableHead>{t("门店 / 出库位")}</TableHead>
                  <TableHead>{t("顾客与商品")}</TableHead>
                  <TableHead>{t("外部收款核对")}</TableHead>
                  <TableHead className="text-right">{t("金额")}</TableHead>
                  <TableHead>{t("时间")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.map((sale: any) => (
                  <TableRow key={sale._id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {sale.no}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{sale.storeName}</div>
                      <div className="text-xs text-muted-foreground">
                        {sale.warehouseName} · {sale.locationName}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs font-medium">{sale.customerName}</div>
                      <div className="text-xs text-muted-foreground">
                        {sale.lines
                          .map((l: any) => `${l.productName} × ${l.qty}`)
                          .join("，")}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline">
                          {t(payLabels[sale.paymentMethod] ?? sale.paymentMethod)}
                        </Badge>
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                          <CheckCircle2 className="size-3.5" />
                          {t("员工核对已收款")}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {sale.paymentRef}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {fmtMoney(sale.totalAmount)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {fmtDateTime(sale.createdAt)}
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
            <SheetTitle>{t("记录零售收银")}</SheetTitle>
          </SheetHeader>
          <form
            className="mt-5 space-y-4 px-4 pb-6"
            onSubmit={async (e) => {
              e.preventDefault();
              const loc = storeLocations.find((l: any) => l._id === locationId);
              if (!loc) return;
              const res = await action.run(
                "record-retail",
                (requestId) =>
                  recordSale({
                    requestId,
                    storeId: storeId as Id<"parties">,
                    warehouseId: loc.warehouseId,
                    locationId: loc._id,
                    customerName,
                    paymentMethod,
                    paymentRef: paymentRef || "员工核对已收款",
                    lines: lines
                      .filter((l) => l.skuId && Number(l.qty) > 0)
                      .map((l) => ({
                        skuId: l.skuId as Id<"skus">,
                        qty: l.qty,
                      })),
                  }),
                t("零售单已入账并扣减门店库存"),
              );
              if (res?.ok) setOpen(false);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("门店")}</label>
                <NativeSelect
                  value={storeId}
                  disabled={session.partyKind === "store"}
                  onChange={(e) => {
                    const nextStore = e.target.value;
                    setStoreId(nextStore);
                    const loc = (opts?.locations ?? []).find(
                      (l: any) => l.partyId === nextStore,
                    );
                    setLocationId(loc?._id ?? "");
                  }}
                >
                  {stores.map((s: any) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("出库库位")}</label>
                <NativeSelect
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                >
                  {storeLocations.map((l: any) => (
                    <option key={l._id} value={l._id}>
                      {l.name} ({l.code})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("顾客标识")}</label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">
                  {t("外部收款方式（员工人工核对）")}
                </label>
                <NativeSelect
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                >
                  <option value="external_qr">{t("外部扫码")}</option>
                  <option value="cash">{t("现金")}</option>
                  <option value="card">{t("刷卡")}</option>
                  <option value="transfer">{t("转账")}</option>
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t("收款凭证 / 备注")}</label>
              <Input
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder={t("如：前台扫码实收 #8820")}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">{t("商品明细")}</label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLines([
                      ...lines,
                      { skuId: opts?.skus?.[0]?._id ?? "", qty: "1" },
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
                        {s.productName} · {s.spec} (零售 ¥{s.retailPrice})
                      </option>
                    ))}
                  </NativeSelect>
                  <Input
                    type="number"
                    min="1"
                    className="w-24"
                    value={line.qty}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, qty: e.target.value };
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

            <div className="flex items-center justify-between border-t pt-3">
              <span className="text-sm text-muted-foreground">{t("实收合计")}</span>
              <span className="text-lg font-semibold tabular-nums">
                {fmtMoney(draftTotal)}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                {t("取消")}
              </Button>
              <Button type="submit" disabled={action.busy}>
                {action.busy ? t("提交中…") : t("确认核对已收款并出库")}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
