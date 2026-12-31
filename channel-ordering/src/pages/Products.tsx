import { useMemo, useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { Plus } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { PageHeader, Panel, Toolbar } from "../components/workspace-layout.js";
import { LoadingRows } from "../components/LoadingRows.js";
import { Button } from "../components/ui/button.js";
import { Badge } from "../components/ui/badge.js";
import { Input } from "../components/ui/input.js";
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
import { fmtMoney, useAction } from "../lib/request.js";

export function Products({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const products = useQuery(api.products.list, {});
  const createProduct = useMutation(api.products.createProduct);
  const updatePrices = useMutation(api.products.updatePrices);
  const action = useAction();

  const canWrite = session.permissions.includes("products.write");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editSku, setEditSku] = useState<any | null>(null);

  const [name, setName] = useState("");
  const [category, setCategory] = useState("水杯器皿");
  const [unit, setUnit] = useState("件");
  const [skuCode, setSkuCode] = useState("");
  const [spec, setSpec] = useState("");
  const [wholesalePrice, setWholesalePrice] = useState("30");
  const [retailPrice, setRetailPrice] = useState("59");
  const [minOrderQty, setMinOrderQty] = useState("10");

  const flatRows = useMemo(() => {
    if (!products) return [];
    const list: any[] = [];
    for (const p of products) {
      for (const s of p.skus) {
        list.push({ ...s, productName: p.name, category: p.category, unit: p.unit });
      }
    }
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) =>
      (r.productName + r.code + r.spec + r.category).toLowerCase().includes(q),
    );
  }, [products, search]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("商品与价格")}
        description={t("维护商品规格、面向下游门店的批发价、起订量与建议零售价")}
        actions={
          canWrite && (
            <Button
              type="button"
              onClick={() => {
                setName("");
                setSkuCode("");
                setSpec("");
                setCreateOpen(true);
              }}
            >
              <Plus className="size-4" />
              {t("新建商品")}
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
        <Toolbar className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <Input
            className="w-60"
            placeholder={t("搜索商品或 SKU…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-xs text-muted-foreground">
            {t("共 {count} 条记录", { count: String(flatRows.length) })}
          </span>
        </Toolbar>

        {!products ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>{t("商品名称")}</TableHead>
                  <TableHead>{t("分类")}</TableHead>
                  <TableHead>{t("规格 / 单位")}</TableHead>
                  <TableHead className="text-right">{t("渠道批发价")}</TableHead>
                  <TableHead className="text-right">{t("建议零售价")}</TableHead>
                  <TableHead className="text-right">{t("起订量")}</TableHead>
                  {canWrite && <TableHead className="text-right">{t("操作")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {flatRows.map((row) => (
                  <TableRow key={row._id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {row.code}
                    </TableCell>
                    <TableCell className="font-medium">{row.productName}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{row.category}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {row.spec} / {row.unit}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {fmtMoney(row.wholesalePrice)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fmtMoney(row.retailPrice)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.minOrderQty} {row.unit}
                    </TableCell>
                    {canWrite && (
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditSku(row);
                            setWholesalePrice(row.wholesalePrice);
                            setRetailPrice(row.retailPrice);
                            setMinOrderQty(row.minOrderQty);
                          }}
                        >
                          {t("调整价格")}
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <Sheet open={createOpen} onOpenChange={setCreateOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{t("新建商品")}</SheetTitle>
          </SheetHeader>
          <form
            className="mt-5 space-y-3.5 px-4 pb-6"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await action.run(
                "create-prod",
                (requestId) =>
                  createProduct({
                    requestId,
                    name,
                    category,
                    unit,
                    skuCode,
                    spec,
                    wholesalePrice,
                    retailPrice,
                    minOrderQty,
                  }),
                t("商品已创建"),
              );
              if (res?.ok) setCreateOpen(false);
            }}
          >
            <div className="space-y-1">
              <label className="text-xs font-medium">{t("商品名称")}</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">{t("分类")}</label>
                <Input value={category} onChange={(e) => setCategory(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">{t("单位")}</label>
                <Input value={unit} onChange={(e) => setUnit(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">{t("SKU 编码")}</label>
                <Input value={skuCode} onChange={(e) => setSkuCode(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">{t("规格")}</label>
                <Input value={spec} onChange={(e) => setSpec(e.target.value)} required />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">{t("批发价")}</label>
                <Input value={wholesalePrice} onChange={(e) => setWholesalePrice(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">{t("零售价")}</label>
                <Input value={retailPrice} onChange={(e) => setRetailPrice(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">{t("起订量")}</label>
                <Input value={minOrderQty} onChange={(e) => setMinOrderQty(e.target.value)} required />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                {t("取消")}
              </Button>
              <Button type="submit" disabled={action.busy}>
                {t("确认提交")}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      <Sheet
        open={editSku !== null}
        onOpenChange={(open) => {
          if (!open) setEditSku(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {editSku && (
            <>
              <SheetHeader>
                <SheetTitle>
                  {t("调整价格")} · {editSku.code}
                </SheetTitle>
              </SheetHeader>
              <form
                className="mt-5 space-y-4 px-4 pb-6"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await action.run(
                    "edit-price",
                    (requestId) =>
                      updatePrices({
                        requestId,
                        skuId: editSku._id,
                        wholesalePrice,
                        retailPrice,
                        minOrderQty,
                      }),
                    t("价格已更新"),
                  );
                  if (res?.ok) setEditSku(null);
                }}
              >
                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("渠道批发价")}</label>
                  <Input
                    value={wholesalePrice}
                    onChange={(e) => setWholesalePrice(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("建议零售价")}</label>
                  <Input
                    value={retailPrice}
                    onChange={(e) => setRetailPrice(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("起订量")}</label>
                  <Input
                    value={minOrderQty}
                    onChange={(e) => setMinOrderQty(e.target.value)}
                    required
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditSku(null)}
                  >
                    {t("取消")}
                  </Button>
                  <Button type="submit" disabled={action.busy}>
                    {t("保存设置")}
                  </Button>
                </div>
              </form>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
