import { useMemo, useState } from "react";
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

const statusLabel: Record<string, string> = {
  submitted: "待确认",
  confirmed: "已确认",
  shipped: "已发货",
  received: "已收货",
  cancelled: "已取消",
};

const statusVariant: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  submitted: "secondary",
  confirmed: "default",
  shipped: "default",
  received: "outline",
  cancelled: "destructive",
};

export function ChannelOrders({ session }: { session: ActiveSession }) {
  const { t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const orders = useQuery(api.channelOrders.list, {
    status: statusFilter === "all" ? undefined : (statusFilter as any),
  });
  const opts = useQuery(api.inventory.options, {});
  const events = useQuery(api.events.list, {});

  const submitOrder = useMutation(api.channelOrders.submit);
  const confirmOrder = useMutation(api.channelOrders.confirm);
  const shipOrder = useMutation(api.channelOrders.ship);
  const receiveOrder = useMutation(api.channelOrders.receive);
  const cancelOrder = useMutation(api.channelOrders.cancel);
  const action = useAction();

  const canWrite = session.permissions.includes("orders.write");
  const canFulfill = session.permissions.includes("orders.fulfill");
  const canReceive = session.permissions.includes("orders.receive");

  const filtered = useMemo(() => {
    if (!orders) return [];
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o: any) =>
        o.no.toLowerCase().includes(q) ||
        o.storeName.toLowerCase().includes(q) ||
        o.lines.some((l: any) =>
          (l.productName + l.skuCode).toLowerCase().includes(q),
        ),
    );
  }, [orders, search]);

  const selected = orders?.find((o: any) => o._id === selectedId) ?? null;

  // Create form state
  const stores = (opts?.parties ?? []).filter((p: any) => p.kind === "store");
  const distributors = (opts?.parties ?? []).filter(
    (p: any) => p.kind === "distributor",
  );
  const activeEvents = (events ?? []).filter((e: any) => e.inWindow);

  const [storeId, setStoreId] = useState("");
  const [distributorId, setDistributorId] = useState("");
  const [eventId, setEventId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<{ skuId: string; qty: string }[]>([
    { skuId: "", qty: "10" },
  ]);

  function openCreate() {
    const defaultStore =
      session.partyKind === "store" && session.partyId
        ? session.partyId
        : stores[0]?._id ?? "";
    const defaultDist = distributors[0]?._id ?? "";
    const defaultSku = opts?.skus?.[0]?._id ?? "";
    setStoreId(defaultStore);
    setDistributorId(defaultDist);
    setEventId("");
    setNote("");
    setLines([{ skuId: defaultSku, qty: opts?.skus?.[0]?.minOrderQty ?? "10" }]);
    action.clearBanner();
    setCreateOpen(true);
  }

  const chosenEvent = activeEvents.find((e: any) => e._id === eventId);
  const selectableSkus = chosenEvent
    ? chosenEvent.items.map((i: any) => ({
        _id: i.skuId,
        code: i.skuCode,
        productName: i.productName,
        spec: i.skuSpec,
        price: i.eventPrice,
        remainingQty: i.remainingQty,
      }))
    : (opts?.skus ?? []).map((s: any) => ({
        _id: s._id,
        code: s.code,
        productName: s.productName,
        spec: s.spec,
        price: s.wholesalePrice,
        remainingQty: null,
      }));

  const draftTotal = lines.reduce((acc, line) => {
    const s = selectableSkus.find((x: any) => x._id === line.skuId);
    const qty = Number(line.qty) || 0;
    const price = Number(s?.price ?? 0);
    return acc + qty * price;
  }, 0);

  // Fulfill / Receive warehouse selectors
  const [shipLocId, setShipLocId] = useState("");
  const [recvLocId, setRecvLocId] = useState("");

  const distLocations = (opts?.locations ?? []).filter(
    (l: any) => selected && l.partyId === selected.distributorId,
  );
  const storeLocations = (opts?.locations ?? []).filter(
    (l: any) => selected && l.partyId === selected.storeId,
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("渠道订货")}
        description={t("门店向上游经销商自助下单，经销商确认预留、发货出库，门店核验入库")}
        actions={
          canWrite && (
            <Button type="button" onClick={openCreate}>
              <Plus className="size-4" />
              {t("新建订货单")}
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
        <Toolbar className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {["all", "submitted", "confirmed", "shipped", "received", "cancelled"].map(
              (st) => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={statusFilter === st ? "default" : "ghost"}
                  onClick={() => setStatusFilter(st)}
                >
                  {t(st === "all" ? "全部" : statusLabel[st])}
                </Button>
              ),
            )}
          </div>
          <div className="flex items-center gap-3">
            <Input
              className="w-56"
              placeholder={t("搜索单号、门店或商品…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {t("共 {count} 条记录", { count: String(filtered.length) })}
            </span>
          </div>
        </Toolbar>

        {!orders ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {t("暂无记录")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("单号")}</TableHead>
                  <TableHead>{t("下游门店")}</TableHead>
                  <TableHead>{t("商品明细")}</TableHead>
                  <TableHead>{t("状态")}</TableHead>
                  <TableHead className="text-right">{t("金额")}</TableHead>
                  <TableHead>{t("时间")}</TableHead>
                  <TableHead className="text-right">{t("操作")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((o: any) => (
                  <TableRow
                    key={o._id}
                    className="cursor-pointer hover:bg-muted/40"
                    onClick={() => {
                      setSelectedId(o._id);
                      const dl = (opts?.locations ?? []).find(
                        (l: any) => l.partyId === o.distributorId,
                      );
                      const sl = (opts?.locations ?? []).find(
                        (l: any) => l.partyId === o.storeId,
                      );
                      setShipLocId(dl?._id ?? "");
                      setRecvLocId(sl?._id ?? "");
                    }}
                  >
                    <TableCell className="font-mono text-xs font-medium">
                      <div>{o.no}</div>
                      {o.eventTitle && (
                        <Badge variant="outline" className="mt-1 text-[10px]">
                          {o.eventTitle}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{o.storeName}</div>
                      <div className="text-xs text-muted-foreground">
                        {o.distributorName}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {o.lines
                        .map((l: any) => `${l.productName} × ${l.qty}`)
                        .join("，")}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant[o.status] ?? "outline"}>
                        {t(statusLabel[o.status] ?? o.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {fmtMoney(o.totalAmount)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {fmtDateTime(o.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button type="button" size="sm" variant="outline">
                        {t("查看详情")}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      {/* Create Order Sheet */}
      <Sheet open={createOpen} onOpenChange={setCreateOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{t("新建订货单")}</SheetTitle>
          </SheetHeader>
          <form
            className="mt-5 space-y-4 px-4 pb-6"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await action.run(
                "create-co",
                (requestId) =>
                  submitOrder({
                    requestId,
                    storeId: storeId as Id<"parties">,
                    distributorId: distributorId as Id<"parties">,
                    eventId: eventId ? (eventId as Id<"orderingEvents">) : undefined,
                    note,
                    lines: lines
                      .filter((l) => l.skuId && Number(l.qty) > 0)
                      .map((l) => ({
                        skuId: l.skuId as Id<"skus">,
                        qty: l.qty,
                      })),
                  }),
                t("订货单已提交"),
              );
              if (res?.ok) setCreateOpen(false);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("下游门店")}</label>
                <NativeSelect
                  value={storeId}
                  onChange={(e) => setStoreId(e.target.value)}
                  disabled={session.partyKind === "store"}
                  required
                >
                  {stores.map((s: any) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t("上游经销商")}</label>
                <NativeSelect
                  value={distributorId}
                  onChange={(e) => setDistributorId(e.target.value)}
                  required
                >
                  {distributors.map((d: any) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            {activeEvents.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium">
                  {t("关联订货活动（可选，自动享受活动价）")}
                </label>
                <NativeSelect
                  value={eventId}
                  onChange={(e) => {
                    const nextEv = e.target.value;
                    setEventId(nextEv);
                    const ev = activeEvents.find((x: any) => x._id === nextEv);
                    if (ev && ev.items[0]) {
                      setLines([{ skuId: ev.items[0].skuId, qty: "10" }]);
                    }
                  }}
                >
                  <option value="">{t("不参与活动（按常规批发价）")}</option>
                  {activeEvents.map((ev: any) => (
                    <option key={ev._id} value={ev._id}>
                      {ev.title} ({ev.code})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">{t("订货明细")}</label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLines([
                      ...lines,
                      { skuId: selectableSkus[0]?._id ?? "", qty: "10" },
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
                    {selectableSkus.map((s: any) => (
                      <option key={s._id} value={s._id}>
                        {s.productName} · {s.spec} (¥{s.price}
                        {s.remainingQty !== null ? ` · 余 ${s.remainingQty}` : ""})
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

            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t("备注")}</label>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("如：周末促销补货")}
              />
            </div>

            <div className="flex items-center justify-between border-t pt-3">
              <span className="text-sm text-muted-foreground">{t("预估合计")}</span>
              <span className="text-lg font-semibold tabular-nums">
                {fmtMoney(draftTotal)}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                {t("取消")}
              </Button>
              <Button
                type="submit"
                disabled={action.busy}
                aria-busy={action.busy}
              >
                {action.busy ? t("提交中…") : t("确认提交")}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      {/* Order Detail & Workflow Sheet */}
      <Sheet
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2">
                  <span className="font-mono">{selected.no}</span>
                  <Badge variant={statusVariant[selected.status] ?? "outline"}>
                    {t(statusLabel[selected.status] ?? selected.status)}
                  </Badge>
                </SheetTitle>
              </SheetHeader>

              <div className="mt-4 space-y-4 px-4 pb-6 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-3.5 text-xs">
                  <div>
                    <div className="text-muted-foreground">{t("下游门店")}</div>
                    <div className="mt-0.5 font-medium">{selected.storeName}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">{t("上游经销商")}</div>
                    <div className="mt-0.5 font-medium">
                      {selected.distributorName}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">{t("下单时间")}</div>
                    <div className="mt-0.5">{fmtDateTime(selected.createdAt)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">{t("订单总额")}</div>
                    <div className="mt-0.5 font-semibold tabular-nums">
                      {fmtMoney(selected.totalAmount)}
                    </div>
                  </div>
                  {selected.eventTitle && (
                    <div className="col-span-2">
                      <div className="text-muted-foreground">{t("关联活动")}</div>
                      <div className="mt-0.5 font-medium">{selected.eventTitle}</div>
                    </div>
                  )}
                  {selected.note && (
                    <div className="col-span-2">
                      <div className="text-muted-foreground">{t("备注")}</div>
                      <div className="mt-0.5">{selected.note}</div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("商品")}</TableHead>
                        <TableHead className="text-right">{t("数量")}</TableHead>
                        <TableHead className="text-right">{t("单价")}</TableHead>
                        <TableHead className="text-right">{t("小计")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selected.lines.map((line: any) => (
                        <TableRow key={line._id}>
                          <TableCell>
                            <div className="font-medium">{line.productName}</div>
                            <div className="text-xs text-muted-foreground">
                              {line.skuCode} · {line.skuSpec}
                            </div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {line.qty} {line.unit}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtMoney(line.unitPrice)}
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            {fmtMoney(line.lineTotal)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Status Actions */}
                {selected.status === "submitted" && canFulfill && (
                  <div className="space-y-3 rounded-lg border p-3.5">
                    <div className="text-xs font-medium">
                      {t("选择发货库位并确认预留库存")}
                    </div>
                    <NativeSelect
                      value={shipLocId}
                      onChange={(e) => setShipLocId(e.target.value)}
                    >
                      {distLocations.map((l: any) => (
                        <option key={l._id} value={l._id}>
                          {l.name} ({l.code})
                        </option>
                      ))}
                    </NativeSelect>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        disabled={action.busy || !shipLocId}
                        aria-busy={action.busyKey === "confirm"}
                        onClick={() => {
                          const loc = distLocations.find(
                            (l: any) => l._id === shipLocId,
                          );
                          if (!loc) return;
                          void action.run(
                            "confirm",
                            (requestId) =>
                              confirmOrder({
                                requestId,
                                orderId: selected._id,
                                warehouseId: loc.warehouseId,
                                locationId: loc._id,
                                expectedVersion: selected.version,
                              }),
                            t("已确认订货单并预留库存"),
                          );
                        }}
                      >
                        {t("确认并预留")}
                      </Button>
                      {canWrite && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={action.busy}
                          onClick={() =>
                            void action.run(
                              "cancel",
                              (requestId) =>
                                cancelOrder({
                                  requestId,
                                  orderId: selected._id,
                                  expectedVersion: selected.version,
                                }),
                              t("订货单已取消"),
                            )
                          }
                        >
                          {t("取消订货单")}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {selected.status === "confirmed" && canFulfill && (
                  <div className="flex gap-2 rounded-lg border p-3.5">
                    <Button
                      type="button"
                      disabled={action.busy}
                      aria-busy={action.busyKey === "ship"}
                      onClick={() =>
                        void action.run(
                          "ship",
                          (requestId) =>
                            shipOrder({
                              requestId,
                              orderId: selected._id,
                              expectedVersion: selected.version,
                            }),
                          t("已发货出库并写入库存流水"),
                        )
                      }
                    >
                      {t("确认发货")}
                    </Button>
                    {canWrite && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() =>
                          void action.run(
                            "cancel",
                            (requestId) =>
                              cancelOrder({
                                requestId,
                                orderId: selected._id,
                                expectedVersion: selected.version,
                              }),
                            t("已取消并释放预留库存"),
                          )
                        }
                      >
                        {t("取消订货单")}
                      </Button>
                    )}
                  </div>
                )}

                {selected.status === "shipped" && canReceive && (
                  <div className="space-y-3 rounded-lg border p-3.5">
                    <div className="text-xs font-medium">
                      {t("选择门店收货库位并确认入库")}
                    </div>
                    <NativeSelect
                      value={recvLocId}
                      onChange={(e) => setRecvLocId(e.target.value)}
                    >
                      {storeLocations.map((l: any) => (
                        <option key={l._id} value={l._id}>
                          {l.name} ({l.code})
                        </option>
                      ))}
                    </NativeSelect>
                    <Button
                      type="button"
                      disabled={action.busy || !recvLocId}
                      aria-busy={action.busyKey === "receive"}
                      onClick={() => {
                        const loc = storeLocations.find(
                          (l: any) => l._id === recvLocId,
                        );
                        if (!loc) return;
                        void action.run(
                          "receive",
                          (requestId) =>
                            receiveOrder({
                              requestId,
                              orderId: selected._id,
                              warehouseId: loc.warehouseId,
                              locationId: loc._id,
                              expectedVersion: selected.version,
                            }),
                          t("门店已确认收货入库"),
                        );
                      }}
                    >
                      {t("确认收货")}
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
