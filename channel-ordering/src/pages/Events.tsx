import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { CalendarClock, Plus, Sparkles, Trash2 } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { PageHeader, Panel } from "../components/workspace-layout.js";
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
import { fmtDate, fmtMoney, useAction } from "../lib/request.js";

const statusMap: Record<string, string> = {
  draft: "草稿",
  active: "进行中",
  ended: "已结束",
};

export function Events({
  session,
  onNavigate,
}: {
  session: ActiveSession;
  onNavigate: (href: string) => void;
}) {
  const { t } = useI18n();
  const events = useQuery(api.events.list, {});
  const opts = useQuery(api.inventory.options, {});
  const createEvent = useMutation(api.events.create);
  const setStatus = useMutation(api.events.setStatus);
  const submitOrder = useMutation(api.channelOrders.submit);
  const action = useAction();

  const canWrite = session.permissions.includes("events.write");
  const canOrder = session.permissions.includes("orders.write");

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [daysOpen, setDaysOpen] = useState("7");
  const [items, setItems] = useState<
    { skuId: string; eventPrice: string; limitQty: string }[]
  >([{ skuId: "", eventPrice: "30", limitQty: "50" }]);

  // Quick order from event
  const [orderEvent, setOrderEvent] = useState<any | null>(null);
  const [orderStoreId, setOrderStoreId] = useState("");
  const [orderSkuId, setOrderSkuId] = useState("");
  const [orderQty, setOrderQty] = useState("10");

  const distributors = (opts?.parties ?? []).filter(
    (p: any) => p.kind === "distributor",
  );
  const stores = (opts?.parties ?? []).filter((p: any) => p.kind === "store");

  function openCreate() {
    const firstSku = opts?.skus?.[0];
    setTitle("");
    setDescription("");
    setDaysOpen("7");
    setItems([
      {
        skuId: firstSku?._id ?? "",
        eventPrice: firstSku?.wholesalePrice ?? "30",
        limitQty: "50",
      },
    ]);
    action.clearBanner();
    setCreateOpen(true);
  }

  function openQuickOrder(ev: any) {
    const defaultStore =
      session.partyKind === "store" && session.partyId
        ? session.partyId
        : stores[0]?._id ?? "";
    setOrderEvent(ev);
    setOrderStoreId(defaultStore);
    setOrderSkuId(ev.items[0]?.skuId ?? "");
    setOrderQty("10");
    action.clearBanner();
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("订货活动")}
        description={t("设定活动时间窗、专属订货价与可选限量额度，门店下单时自动扣减活动配额")}
        actions={
          canWrite && (
            <Button type="button" onClick={openCreate}>
              <Plus className="size-4" />
              {t("新建订货活动")}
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

      {!events ? (
        <Panel>
          <LoadingRows detail />
        </Panel>
      ) : events.length === 0 ? (
        <Panel className="p-10 text-center text-sm text-muted-foreground">
          {t("暂无记录")}
        </Panel>
      ) : (
        <div className="space-y-4">
          {events.map((ev: any) => (
            <Panel key={ev._id} className="overflow-hidden p-0">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-primary" />
                    <h2 className="text-base font-semibold">{ev.title}</h2>
                    <Badge
                      variant={ev.status === "active" ? "default" : "secondary"}
                    >
                      {t(statusMap[ev.status] ?? ev.status)}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground">
                      {ev.code}
                    </span>
                  </div>
                  {ev.description && (
                    <p className="text-xs text-muted-foreground">
                      {ev.description}
                    </p>
                  )}
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CalendarClock className="size-3.5" />
                    {fmtDate(ev.startsAt)} — {fmtDate(ev.endsAt)} ·{" "}
                    {ev.distributorName}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {ev.inWindow && canOrder && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openQuickOrder(ev)}
                    >
                      {t("按活动订货")}
                    </Button>
                  )}
                  {canWrite && ev.status === "active" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={action.busy}
                      onClick={() =>
                        void action.run(
                          "end-" + ev._id,
                          (requestId) =>
                            setStatus({
                              requestId,
                              eventId: ev._id,
                              status: "ended",
                              expectedVersion: ev.version,
                            }),
                          t("活动已结束"),
                        )
                      }
                    >
                      {t("结束活动")}
                    </Button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("活动商品")}</TableHead>
                      <TableHead className="text-right">{t("常规批发价")}</TableHead>
                      <TableHead className="text-right">{t("活动专享价")}</TableHead>
                      <TableHead className="text-right">{t("已订 / 限量")}</TableHead>
                      <TableHead className="text-right">{t("剩余可订")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ev.items.map((item: any) => (
                      <TableRow key={item._id}>
                        <TableCell>
                          <div className="font-medium">{item.productName}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.skuCode} · {item.skuSpec}
                          </div>
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground line-through tabular-nums">
                          {fmtMoney(item.regularPrice)}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-primary tabular-nums">
                          {fmtMoney(item.eventPrice)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item.reservedQty} /{" "}
                          {item.limitQty === null ? t("不限量") : item.limitQty}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item.remainingQty === null ? (
                            <Badge variant="outline">{t("不限量")}</Badge>
                          ) : (
                            <Badge
                              variant={
                                Number(item.remainingQty) > 0
                                  ? "secondary"
                                  : "destructive"
                              }
                            >
                              {item.remainingQty} {item.unit}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Panel>
          ))}
        </div>
      )}

      {/* Create Event Sheet */}
      <Sheet open={createOpen} onOpenChange={setCreateOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{t("新建订货活动")}</SheetTitle>
          </SheetHeader>
          <form
            className="mt-5 space-y-4 px-4 pb-6"
            onSubmit={async (e) => {
              e.preventDefault();
              const now = Date.now();
              const duration = Math.max(1, Number(daysOpen) || 7) * 86400_000;
              const res = await action.run(
                "create-ev",
                (requestId) =>
                  createEvent({
                    requestId,
                    title,
                    description,
                    distributorId: distributors[0]._id,
                    startsAt: now - 60_000,
                    endsAt: now + duration,
                    activateNow: true,
                    items: items
                      .filter((i) => i.skuId)
                      .map((i) => ({
                        skuId: i.skuId as Id<"skus">,
                        eventPrice: i.eventPrice,
                        limitQty: i.limitQty.trim() === "" ? null : i.limitQty,
                      })),
                  }),
                t("订货活动已发布"),
              );
              if (res?.ok) setCreateOpen(false);
            }}
          >
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t("活动标题")}</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("如：夏季清凉专场订货会")}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t("活动说明")}</label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("说明适用片区与限量规则")}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t("持续天数")}</label>
              <Input
                type="number"
                min="1"
                value={daysOpen}
                onChange={(e) => setDaysOpen(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">{t("活动商品与限量")}</label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setItems([
                      ...items,
                      {
                        skuId: opts?.skus?.[0]?._id ?? "",
                        eventPrice: "30",
                        limitQty: "",
                      },
                    ])
                  }
                >
                  <Plus className="size-3.5" />
                  {t("添加一行")}
                </Button>
              </div>
              {items.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-center gap-2 rounded-lg border p-2.5"
                >
                  <NativeSelect
                    className="col-span-6"
                    value={item.skuId}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, skuId: e.target.value };
                      setItems(next);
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
                    placeholder={t("活动价")}
                    value={item.eventPrice}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, eventPrice: e.target.value };
                      setItems(next);
                    }}
                  />
                  <Input
                    className="col-span-2"
                    placeholder={t("限量")}
                    value={item.limitQty}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, limitQty: e.target.value };
                      setItems(next);
                    }}
                  />
                  {items.length > 1 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="col-span-1"
                      onClick={() =>
                        setItems(items.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                {t("取消")}
              </Button>
              <Button type="submit" disabled={action.busy}>
                {action.busy ? t("提交中…") : t("确认提交")}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      {/* Quick Order from Event Sheet */}
      <Sheet
        open={orderEvent !== null}
        onOpenChange={(open) => {
          if (!open) setOrderEvent(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {orderEvent && (
            <>
              <SheetHeader>
                <SheetTitle>{t("按活动订货")} · {orderEvent.title}</SheetTitle>
              </SheetHeader>
              <form
                className="mt-5 space-y-4 px-4 pb-6"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await action.run(
                    "ev-order",
                    (requestId) =>
                      submitOrder({
                        requestId,
                        storeId: orderStoreId as Id<"parties">,
                        distributorId: orderEvent.distributorId,
                        eventId: orderEvent._id,
                        note: `活动订货：${orderEvent.title}`,
                        lines: [
                          {
                            skuId: orderSkuId as Id<"skus">,
                            qty: orderQty,
                          },
                        ],
                      }),
                    t("活动订货单已提交并锁定活动配额"),
                  );
                  if (res?.ok) {
                    setOrderEvent(null);
                    onNavigate("/channel-orders");
                  }
                }}
              >
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">{t("下游门店")}</label>
                  <NativeSelect
                    value={orderStoreId}
                    onChange={(e) => setOrderStoreId(e.target.value)}
                    disabled={session.partyKind === "store"}
                  >
                    {stores.map((s: any) => (
                      <option key={s._id} value={s._id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">{t("活动商品")}</label>
                  <NativeSelect
                    value={orderSkuId}
                    onChange={(e) => setOrderSkuId(e.target.value)}
                  >
                    {orderEvent.items.map((item: any) => (
                      <option key={item.skuId} value={item.skuId}>
                        {item.productName} · {item.skuSpec} (¥{item.eventPrice}
                        {item.remainingQty !== null
                          ? ` · 余 ${item.remainingQty}`
                          : ""}
                        )
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">{t("订货数量")}</label>
                  <Input
                    type="number"
                    min="1"
                    value={orderQty}
                    onChange={(e) => setOrderQty(e.target.value)}
                    required
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setOrderEvent(null)}
                  >
                    {t("取消")}
                  </Button>
                  <Button type="submit" disabled={action.busy}>
                    {action.busy ? t("提交中…") : t("确认提交")}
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
