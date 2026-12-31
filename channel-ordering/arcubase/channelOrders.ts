import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import {
  identify,
  isStoreScoped,
  requirePartyAccess,
} from "./lib/authz.js";
import { writeEndpoint } from "./lib/core.js";
import { add, cmp, decimal, mul, sub } from "./lib/decimal.js";
import { check } from "./lib/errors.js";
import { postLedger, releaseReserve, reserveStock } from "./lib/ledger.js";
import { nextNo } from "./lib/sequences.js";

export const list = query({
  args: {
    status: v.optional(
      v.union(
        v.literal("submitted"),
        v.literal("confirmed"),
        v.literal("shipped"),
        v.literal("received"),
        v.literal("cancelled"),
      ),
    ),
  },
  returns: v.any(),
  handler: async (ctx, { status }) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("orders.read")) return null;

    const orders = isStoreScoped(actor)
      ? await ctx.db
          .query("channelOrders")
          .withIndex("by_store_time", (q) => q.eq("storeId", actor.partyId!))
          .order("desc")
          .take(150)
      : status
        ? await ctx.db
            .query("channelOrders")
            .withIndex("by_status_time", (q) => q.eq("status", status))
            .order("desc")
            .take(150)
        : await ctx.db
            .query("channelOrders")
            .withIndex("by_time")
            .order("desc")
            .take(150);

    const filtered = status ? orders.filter((o) => o.status === status) : orders;

    const [parties, warehouses, locations, events, skus, products] =
      await Promise.all([
        ctx.db.query("parties").collect(),
        ctx.db.query("warehouses").collect(),
        ctx.db.query("locations").collect(),
        ctx.db.query("orderingEvents").collect(),
        ctx.db.query("skus").collect(),
        ctx.db.query("products").collect(),
      ]);

    const partyMap = new Map(parties.map((p) => [p._id, p]));
    const whMap = new Map(warehouses.map((w) => [w._id, w]));
    const locMap = new Map(locations.map((l) => [l._id, l]));
    const eventMap = new Map(events.map((e) => [e._id, e]));
    const skuMap = new Map(skus.map((s) => [s._id, s]));
    const prodMap = new Map(products.map((p) => [p._id, p]));

    return Promise.all(
      filtered.map(async (order) => {
        const lines = await ctx.db
          .query("channelOrderLines")
          .withIndex("by_order_pos", (q) => q.eq("orderId", order._id))
          .collect();
        return {
          ...order,
          storeName: partyMap.get(order.storeId)?.name ?? "",
          distributorName: partyMap.get(order.distributorId)?.name ?? "",
          eventTitle: order.eventId
            ? eventMap.get(order.eventId)?.title ?? null
            : null,
          shipWarehouseName: order.shipWarehouseId
            ? whMap.get(order.shipWarehouseId)?.name ?? null
            : null,
          shipLocationName: order.shipLocationId
            ? locMap.get(order.shipLocationId)?.name ?? null
            : null,
          receiveWarehouseName: order.receiveWarehouseId
            ? whMap.get(order.receiveWarehouseId)?.name ?? null
            : null,
          receiveLocationName: order.receiveLocationId
            ? locMap.get(order.receiveLocationId)?.name ?? null
            : null,
          lines: lines.map((line) => {
            const sku = skuMap.get(line.skuId);
            const prod = sku ? prodMap.get(sku.productId) : undefined;
            return {
              ...line,
              skuCode: sku?.code ?? "",
              skuSpec: sku?.spec ?? "",
              productName: prod?.name ?? "",
              unit: prod?.unit ?? "件",
            };
          }),
        };
      }),
    );
  },
});

export const submit = writeEndpoint(
  "channelOrders.submit",
  "orders.write",
  {
    storeId: v.id("parties"),
    distributorId: v.id("parties"),
    eventId: v.optional(v.id("orderingEvents")),
    note: v.optional(v.string()),
    lines: v.array(
      v.object({
        skuId: v.id("skus"),
        qty: v.string(),
      }),
    ),
  },
  async (ctx, args, actor) => {
    requirePartyAccess(actor, args.storeId);
    const store = await ctx.db.get("parties", args.storeId);
    check(store && store.kind === "store", "请选择有效的下游门店");
    const dist = await ctx.db.get("parties", args.distributorId);
    check(dist && dist.kind === "distributor", "请选择有效的上游经销商");
    check(args.lines.length > 0, "请至少添加一行订货商品");

    const now = Date.now();
    let event = null;
    if (args.eventId) {
      event = await ctx.db.get("orderingEvents", args.eventId);
      check(event, "订货活动不存在");
      check(event.status === "active", "该订货活动未处于进行中状态", "EVENT_CLOSED");
      check(
        now >= event.startsAt && now <= event.endsAt,
        "当前不在订货活动时间窗口内",
        "EVENT_OUT_OF_WINDOW",
      );
      check(
        event.distributorId === args.distributorId,
        "订货活动与所选经销商不匹配",
      );
    }

    let totalAmount = "0";
    const prepared: {
      skuId: typeof args.lines[number]["skuId"];
      qty: string;
      unitPrice: string;
      lineTotal: string;
    }[] = [];

    for (const line of args.lines) {
      const sku = await ctx.db.get("skus", line.skuId);
      check(sku && sku.active, "商品 SKU 不可用");
      const qty = decimal(line.qty);
      check(cmp(qty, "0") > 0, "订货数量必须大于 0");
      check(
        cmp(qty, sku.minOrderQty) >= 0,
        `SKU ${sku.code} 起订量为 ${sku.minOrderQty}`,
        "BELOW_MOQ",
      );

      let unitPrice = sku.wholesalePrice;
      if (event) {
        const eventItem = await ctx.db
          .query("orderingEventItems")
          .withIndex("by_event_sku", (q) =>
            q.eq("eventId", event!._id).eq("skuId", sku._id),
          )
          .unique();
        check(eventItem, `SKU ${sku.code} 不在本次订货活动清单内`, "NOT_IN_EVENT");
        if (eventItem.limitQty !== null) {
          const nextReserved = add(eventItem.reservedQty, qty);
          check(
            cmp(nextReserved, eventItem.limitQty) <= 0,
            `SKU ${sku.code} 活动剩余可订量不足（剩余 ${sub(eventItem.limitQty, eventItem.reservedQty)}）`,
            "EVENT_QUOTA_EXCEEDED",
          );
          await ctx.db.patch("orderingEventItems", eventItem._id, { reservedQty: nextReserved });
        } else {
          await ctx.db.patch("orderingEventItems", eventItem._id, {
            reservedQty: add(eventItem.reservedQty, qty),
          });
        }
        unitPrice = eventItem.eventPrice;
      }

      const lineTotal = mul(qty, unitPrice);
      totalAmount = add(totalAmount, lineTotal);
      prepared.push({ skuId: sku._id, qty, unitPrice, lineTotal });
    }

    const no = await nextNo(ctx, "CO");
    const orderId = await ctx.db.insert("channelOrders", {
      no,
      storeId: store._id,
      distributorId: dist._id,
      eventId: event?._id,
      status: "submitted",
      totalAmount,
      note: args.note?.trim() ?? "",
      version: 1,
      createdBy: actor.memberId,
      createdAt: now,
    });

    for (let i = 0; i < prepared.length; i++) {
      const line = prepared[i];
      await ctx.db.insert("channelOrderLines", {
        orderId,
        position: i + 1,
        skuId: line.skuId,
        qty: line.qty,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      });
    }

    return { orderId, no, status: "submitted", totalAmount };
  },
);

export const confirm = writeEndpoint(
  "channelOrders.confirm",
  "orders.fulfill",
  {
    orderId: v.id("channelOrders"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    expectedVersion: v.float64(),
  },
  async (ctx, args) => {
    const order = await ctx.db.get("channelOrders", args.orderId);
    check(order, "订货单不存在");
    check(order.version === args.expectedVersion, "订货单已更新，请刷新后重试", "CONFLICT");
    check(order.status === "submitted", "仅待确认的订货单可以确认", "INVALID_STATE");

    const wh = await ctx.db.get("warehouses", args.warehouseId);
    check(wh && wh.partyId === order.distributorId, "发货仓库不属于该经销商");
    const loc = await ctx.db.get("locations", args.locationId);
    check(loc && loc.warehouseId === wh._id, "发货库位与仓库不匹配");

    const lines = await ctx.db
      .query("channelOrderLines")
      .withIndex("by_order_pos", (q) => q.eq("orderId", order._id))
      .collect();

    for (const line of lines) {
      await reserveStock(ctx, {
        partyId: order.distributorId,
        warehouseId: wh._id,
        locationId: loc._id,
        skuId: line.skuId,
        qty: line.qty,
      });
    }

    await ctx.db.patch("channelOrders", order._id, {
      status: "confirmed",
      shipWarehouseId: wh._id,
      shipLocationId: loc._id,
      confirmedAt: Date.now(),
      version: order.version + 1,
    });

    return { orderId: order._id, no: order.no, status: "confirmed" };
  },
);

export const ship = writeEndpoint(
  "channelOrders.ship",
  "orders.fulfill",
  {
    orderId: v.id("channelOrders"),
    expectedVersion: v.float64(),
  },
  async (ctx, args, actor) => {
    const order = await ctx.db.get("channelOrders", args.orderId);
    check(order, "订货单不存在");
    check(order.version === args.expectedVersion, "订货单已更新，请刷新后重试", "CONFLICT");
    check(order.status === "confirmed", "仅已确认的订货单可以发货", "INVALID_STATE");
    check(order.shipWarehouseId && order.shipLocationId, "缺少发货仓库与库位");

    const store = await ctx.db.get("parties", order.storeId);
    const lines = await ctx.db
      .query("channelOrderLines")
      .withIndex("by_order_pos", (q) => q.eq("orderId", order._id))
      .collect();

    for (const line of lines) {
      await postLedger(ctx, {
        partyId: order.distributorId,
        warehouseId: order.shipWarehouseId,
        locationId: order.shipLocationId,
        skuId: line.skuId,
        changeType: "channel_ship",
        qtyDelta: `-${line.qty}`,
        releaseReservedQty: line.qty,
        refType: "channel_order",
        refNo: order.no,
        note: `渠道发货至 ${store?.name ?? ""}`,
        actorId: actor.memberId,
      });
    }

    await ctx.db.patch("channelOrders", order._id, {
      status: "shipped",
      shippedAt: Date.now(),
      version: order.version + 1,
    });

    return { orderId: order._id, no: order.no, status: "shipped" };
  },
);

export const receive = writeEndpoint(
  "channelOrders.receive",
  "orders.receive",
  {
    orderId: v.id("channelOrders"),
    warehouseId: v.id("warehouses"),
    locationId: v.id("locations"),
    expectedVersion: v.float64(),
  },
  async (ctx, args, actor) => {
    const order = await ctx.db.get("channelOrders", args.orderId);
    check(order, "订货单不存在");
    requirePartyAccess(actor, order.storeId);
    check(order.version === args.expectedVersion, "订货单已更新，请刷新后重试", "CONFLICT");
    check(order.status === "shipped", "仅已发货的订货单可以确认收货", "INVALID_STATE");

    const wh = await ctx.db.get("warehouses", args.warehouseId);
    check(wh && wh.partyId === order.storeId, "收货仓库不属于该门店");
    const loc = await ctx.db.get("locations", args.locationId);
    check(loc && loc.warehouseId === wh._id, "收货库位与仓库不匹配");

    const dist = await ctx.db.get("parties", order.distributorId);
    const lines = await ctx.db
      .query("channelOrderLines")
      .withIndex("by_order_pos", (q) => q.eq("orderId", order._id))
      .collect();

    for (const line of lines) {
      await postLedger(ctx, {
        partyId: order.storeId,
        warehouseId: wh._id,
        locationId: loc._id,
        skuId: line.skuId,
        changeType: "channel_receive",
        qtyDelta: line.qty,
        refType: "channel_order",
        refNo: order.no,
        note: `门店收货（上游：${dist?.name ?? ""}）`,
        actorId: actor.memberId,
      });
    }

    await ctx.db.patch("channelOrders", order._id, {
      status: "received",
      receiveWarehouseId: wh._id,
      receiveLocationId: loc._id,
      receivedAt: Date.now(),
      version: order.version + 1,
    });

    return { orderId: order._id, no: order.no, status: "received" };
  },
);

export const cancel = writeEndpoint(
  "channelOrders.cancel",
  "orders.write",
  {
    orderId: v.id("channelOrders"),
    expectedVersion: v.float64(),
  },
  async (ctx, args, actor) => {
    const order = await ctx.db.get("channelOrders", args.orderId);
    check(order, "订货单不存在");
    requirePartyAccess(actor, order.storeId);
    check(order.version === args.expectedVersion, "订货单已更新，请刷新后重试", "CONFLICT");
    check(
      order.status === "submitted" || order.status === "confirmed",
      "已发货或已收货的订货单不可取消",
      "INVALID_STATE",
    );

    const lines = await ctx.db
      .query("channelOrderLines")
      .withIndex("by_order_pos", (q) => q.eq("orderId", order._id))
      .collect();

    if (order.status === "confirmed" && order.shipLocationId) {
      for (const line of lines) {
        await releaseReserve(ctx, order.shipLocationId, line.skuId, line.qty);
      }
    }

    if (order.eventId) {
      for (const line of lines) {
        const evItem = await ctx.db
          .query("orderingEventItems")
          .withIndex("by_event_sku", (q) =>
            q.eq("eventId", order.eventId!).eq("skuId", line.skuId),
          )
          .unique();
        if (evItem) {
          const nextReserved =
            cmp(evItem.reservedQty, line.qty) >= 0
              ? sub(evItem.reservedQty, line.qty)
              : "0";
          await ctx.db.patch("orderingEventItems", evItem._id, { reservedQty: nextReserved });
        }
      }
    }

    await ctx.db.patch("channelOrders", order._id, {
      status: "cancelled",
      version: order.version + 1,
    });

    return { orderId: order._id, no: order.no, status: "cancelled" };
  },
);
