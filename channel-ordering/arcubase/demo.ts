import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { devOperator, grants, type RoleKey } from "./lib/authz.js";
import { postLedger, reserveStock } from "./lib/ledger.js";
import { nextNo } from "./lib/sequences.js";

const roleNames: Record<RoleKey, string> = {
  distributor_admin: "经销商主管",
  warehouse_staff: "仓管员",
  store_manager: "门店店长",
};

const accounts = [
  ["admin", "周明远", "distributor_admin", "DIST-HQ"],
  ["warehouse", "沈知远", "warehouse_staff", "DIST-HQ"],
  ["store_east", "林婉清", "store_manager", "STR-EAST"],
  ["store_south", "陈浩然", "store_manager", "STR-SOUTH"],
] as const;

export const seed = mutation({
  args: {
    identities: v.optional(
      v.object({
        admin: v.string(),
        warehouse: v.string(),
        store_east: v.string(),
        store_south: v.string(),
      }),
    ),
  },
  returns: v.object({ seeded: v.boolean(), reason: v.optional(v.string()) }),
  handler: async (ctx, { identities }) => {
    if (!devOperator(ctx)) {
      throw businessError("Use the local development runner.");
    }
    const organization = components.organization.api;
    const permissions = components.permissions.api;

    if (
      (await ctx.db.query("companySettings").first()) ||
      (await ctx.runQuery(organization.listMembers, {})).length
    ) {
      return { seeded: false, reason: "already_initialized" };
    }

    const now = Date.now();
    await ctx.db.insert("companySettings", {
      key: "default",
      name: "星桥渠通",
      version: 1,
      updatedAt: now,
    });

    // Create Parties
    const sup1 = await ctx.db.insert("parties", {
      code: "SUP-01",
      name: "明远日用制造厂",
      kind: "supplier",
      region: "华东工业园",
      contact: "赵建国 / 138-0000-0101",
      active: true,
      createdAt: now - 20 * 86400_000,
    });
    const sup2 = await ctx.db.insert("parties", {
      code: "SUP-02",
      name: "青禾家居科技",
      kind: "supplier",
      region: "珠三角产区",
      contact: "孙丽华 / 138-0000-0102",
      active: true,
      createdAt: now - 19 * 86400_000,
    });
    const dist = await ctx.db.insert("parties", {
      code: "DIST-HQ",
      name: "星桥渠通华东总仓",
      kind: "distributor",
      region: "华东片区",
      contact: "周明远 / 138-0000-0200",
      active: true,
      createdAt: now - 18 * 86400_000,
    });
    const strEast = await ctx.db.insert("parties", {
      code: "STR-EAST",
      name: "东城生活馆",
      kind: "store",
      parentId: dist,
      region: "城东片区",
      contact: "林婉清 / 138-0000-0301",
      active: true,
      createdAt: now - 17 * 86400_000,
    });
    const strSouth = await ctx.db.insert("parties", {
      code: "STR-SOUTH",
      name: "南湾优选店",
      kind: "store",
      parentId: dist,
      region: "城南片区",
      contact: "陈浩然 / 138-0000-0302",
      active: true,
      createdAt: now - 16 * 86400_000,
    });
    const strNorth = await ctx.db.insert("parties", {
      code: "STR-NORTH",
      name: "北苑百货店",
      kind: "store",
      parentId: dist,
      region: "城北片区",
      contact: "许嘉宁 / 138-0000-0303",
      active: true,
      createdAt: now - 15 * 86400_000,
    });

    const partyByCode = new Map([
      ["DIST-HQ", dist],
      ["STR-EAST", strEast],
      ["STR-SOUTH", strSouth],
      ["STR-NORTH", strNorth],
    ]);

    // Roles & Members
    let adminMemberId = "";
    let eastMemberId = "";
    let southMemberId = "";

    for (const [roleKey, roleName] of Object.entries(roleNames) as [RoleKey, string][]) {
      const roleId = await ctx.runMutation(permissions.createRole, {
        key: roleKey,
        name: roleName,
        initialPermissions: grants[roleKey].map((permission) => ({
          permission,
          scope: "all" as const,
        })),
      });
      for (const [login, displayName, assignedRole, partyCode] of accounts) {
        if (assignedRole !== roleKey) continue;
        const memberId = await ctx.runMutation(organization.createMember, {
          name: displayName,
          identityKey: identities?.[login] ?? `demo|${login}`,
        });
        await ctx.runMutation(permissions.assignRole, { memberId, roleId });
        const boundParty = partyByCode.get(partyCode);
        if (boundParty) {
          await ctx.db.insert("memberParties", { memberId, partyId: boundParty });
        }
        if (login === "admin") adminMemberId = memberId;
        if (login === "store_east") eastMemberId = memberId;
        if (login === "store_south") southMemberId = memberId;
      }
    }

    // Warehouses & Locations (storage / picking / display)
    const distWh = await ctx.db.insert("warehouses", {
      partyId: dist,
      code: "WH-DIST-01",
      name: "华东总仓 1 号库",
    });
    const distSto = await ctx.db.insert("locations", {
      partyId: dist,
      warehouseId: distWh,
      code: "STO-A1",
      name: "主储存区 A1",
      zone: "storage",
    });
    await ctx.db.insert("locations", {
      partyId: dist,
      warehouseId: distWh,
      code: "PCK-B1",
      name: "出库分拣区 B1",
      zone: "picking",
    });

    const eastWh = await ctx.db.insert("warehouses", {
      partyId: strEast,
      code: "WH-EAST-01",
      name: "东城店仓",
    });
    const eastDsp = await ctx.db.insert("locations", {
      partyId: strEast,
      warehouseId: eastWh,
      code: "DSP-01",
      name: "前场展示区",
      zone: "display",
    });
    await ctx.db.insert("locations", {
      partyId: strEast,
      warehouseId: eastWh,
      code: "STO-01",
      name: "后仓储存区",
      zone: "storage",
    });

    const southWh = await ctx.db.insert("warehouses", {
      partyId: strSouth,
      code: "WH-SOUTH-01",
      name: "南湾店仓",
    });
    const southDsp = await ctx.db.insert("locations", {
      partyId: strSouth,
      warehouseId: southWh,
      code: "DSP-01",
      name: "前场展示区",
      zone: "display",
    });

    const northWh = await ctx.db.insert("warehouses", {
      partyId: strNorth,
      code: "WH-NORTH-01",
      name: "北苑店仓",
    });
    await ctx.db.insert("locations", {
      partyId: strNorth,
      warehouseId: northWh,
      code: "DSP-01",
      name: "前场展示区",
      zone: "display",
    });

    // Products & SKUs
    const catalog = [
      {
        name: "真空保温杯",
        category: "水杯器皿",
        unit: "只",
        skus: [
          { code: "CUP-500-BL", spec: "500ml 雾霾蓝", wp: "36", rp: "69", moq: "10" },
          { code: "CUP-500-WH", spec: "500ml 象牙白", wp: "36", rp: "69", moq: "10" },
        ],
      },
      {
        name: "护眼折叠台灯",
        category: "家居照明",
        unit: "盏",
        skus: [
          { code: "LMP-PRO-BK", spec: "调光版 曜石黑", wp: "78", rp: "149", moq: "5" },
          { code: "LMP-PRO-SL", spec: "调光版 银灰", wp: "78", rp: "149", moq: "5" },
        ],
      },
      {
        name: "可叠加收纳箱",
        category: "收纳整理",
        unit: "个",
        skus: [
          { code: "BOX-45L-CR", spec: "45L 奶油白", wp: "24", rp: "48", moq: "20" },
          { code: "BOX-65L-CR", spec: "65L 奶油白", wp: "32", rp: "62", moq: "15" },
        ],
      },
      {
        name: "轻音桌面风扇",
        category: "季节百货",
        unit: "台",
        skus: [
          { code: "FAN-MINI-GR", spec: "充电款 浅绿", wp: "45", rp: "89", moq: "10" },
        ],
      },
      {
        name: "自动晴雨伞",
        category: "季节百货",
        unit: "把",
        skus: [
          { code: "UMB-AUTO-NV", spec: "黑胶 10 骨 藏青", wp: "28", rp: "59", moq: "12" },
        ],
      },
    ];

    const skuIds: Record<string, typeof dist extends never ? never : any> = {};
    for (const item of catalog) {
      const productId = await ctx.db.insert("products", {
        name: item.name,
        category: item.category,
        unit: item.unit,
        active: true,
        createdBy: adminMemberId,
        createdAt: now - 14 * 86400_000,
      });
      for (const s of item.skus) {
        const skuId = await ctx.db.insert("skus", {
          productId,
          code: s.code,
          spec: s.spec,
          wholesalePrice: s.wp,
          retailPrice: s.rp,
          minOrderQty: s.moq,
          active: true,
        });
        skuIds[s.code] = skuId;
      }
    }

    // 1. Upstream Supplier Purchases (received into distributor warehouse)
    const po1No = await nextNo(ctx, "PO");
    const po1Id = await ctx.db.insert("supplierPurchases", {
      no: po1No,
      supplierId: sup1,
      buyerPartyId: dist,
      warehouseId: distWh,
      locationId: distSto,
      status: "received",
      totalAmount: "21200",
      note: "春季常规补货首批入库",
      version: 1,
      createdBy: adminMemberId,
      createdAt: now - 10 * 86400_000,
      receivedAt: now - 10 * 86400_000,
    });
    const po1Lines = [
      { code: "CUP-500-BL", qty: "200", cost: "28", total: "5600" },
      { code: "CUP-500-WH", qty: "180", cost: "28", total: "5040" },
      { code: "BOX-45L-CR", qty: "240", cost: "18", total: "4320" },
      { code: "BOX-65L-CR", qty: "160", cost: "24", total: "3840" },
      { code: "UMB-AUTO-NV", qty: "120", cost: "20", total: "2400" },
    ];
    for (let i = 0; i < po1Lines.length; i++) {
      const l = po1Lines[i];
      await ctx.db.insert("supplierPurchaseLines", {
        purchaseId: po1Id,
        position: i + 1,
        skuId: skuIds[l.code],
        qty: l.qty,
        unitCost: l.cost,
        lineTotal: l.total,
      });
      await postLedger(ctx, {
        partyId: dist,
        warehouseId: distWh,
        locationId: distSto,
        skuId: skuIds[l.code],
        changeType: "supplier_in",
        qtyDelta: l.qty,
        refType: "supplier_purchase",
        refNo: po1No,
        note: "上游采购入库（明远日用制造厂）",
        actorId: adminMemberId,
      });
    }

    const po2No = await nextNo(ctx, "PO");
    const po2Id = await ctx.db.insert("supplierPurchases", {
      no: po2No,
      supplierId: sup2,
      buyerPartyId: dist,
      warehouseId: distWh,
      locationId: distSto,
      status: "received",
      totalAmount: "16260",
      note: "照明与桌面小家电入库",
      version: 1,
      createdBy: adminMemberId,
      createdAt: now - 8 * 86400_000,
      receivedAt: now - 8 * 86400_000,
    });
    const po2Lines = [
      { code: "LMP-PRO-BK", qty: "120", cost: "60", total: "7200" },
      { code: "LMP-PRO-SL", qty: "90", cost: "60", total: "5400" },
      { code: "FAN-MINI-GR", qty: "120", cost: "30.5", total: "3660" },
    ];
    for (let i = 0; i < po2Lines.length; i++) {
      const l = po2Lines[i];
      await ctx.db.insert("supplierPurchaseLines", {
        purchaseId: po2Id,
        position: i + 1,
        skuId: skuIds[l.code],
        qty: l.qty,
        unitCost: l.cost,
        lineTotal: l.total,
      });
      await postLedger(ctx, {
        partyId: dist,
        warehouseId: distWh,
        locationId: distSto,
        skuId: skuIds[l.code],
        changeType: "supplier_in",
        qtyDelta: l.qty,
        refType: "supplier_purchase",
        refNo: po2No,
        note: "上游采购入库（青禾家居科技）",
        actorId: adminMemberId,
      });
    }

    // 2. Active Ordering Event (with limited quota)
    const evCode = await nextNo(ctx, "EV");
    const evId = await ctx.db.insert("orderingEvents", {
      code: evCode,
      title: "换季新品渠道订货会",
      description: "面向华东片区合作门店的限时阶梯特惠，热销款设限量额度，先订先得。",
      distributorId: dist,
      startsAt: now - 2 * 86400_000,
      endsAt: now + 7 * 86400_000,
      status: "active",
      version: 1,
      createdBy: adminMemberId,
      createdAt: now - 3 * 86400_000,
    });
    await ctx.db.insert("orderingEventItems", {
      eventId: evId,
      skuId: skuIds["CUP-500-BL"],
      eventPrice: "32",
      limitQty: "100",
      reservedQty: "40",
    });
    await ctx.db.insert("orderingEventItems", {
      eventId: evId,
      skuId: skuIds["LMP-PRO-BK"],
      eventPrice: "70",
      limitQty: "60",
      reservedQty: "20",
    });
    await ctx.db.insert("orderingEventItems", {
      eventId: evId,
      skuId: skuIds["FAN-MINI-GR"],
      eventPrice: "39",
      limitQty: null,
      reservedQty: "15",
    });

    // 3. Channel Orders (received, confirmed, submitted)
    // CO-0001: East store received
    const co1No = await nextNo(ctx, "CO");
    const co1Id = await ctx.db.insert("channelOrders", {
      no: co1No,
      storeId: strEast,
      distributorId: dist,
      eventId: evId,
      shipWarehouseId: distWh,
      shipLocationId: distSto,
      receiveWarehouseId: eastWh,
      receiveLocationId: eastDsp,
      status: "received",
      totalAmount: "2680",
      note: "换季订货会首批补货",
      version: 4,
      createdBy: eastMemberId,
      createdAt: now - 5 * 86400_000,
      confirmedAt: now - 5 * 86400_000,
      shippedAt: now - 4 * 86400_000,
      receivedAt: now - 4 * 86400_000,
    });
    const co1Lines = [
      { code: "CUP-500-BL", qty: "40", price: "32", total: "1280" },
      { code: "LMP-PRO-BK", qty: "20", price: "70", total: "1400" },
    ];
    for (let i = 0; i < co1Lines.length; i++) {
      const l = co1Lines[i];
      await ctx.db.insert("channelOrderLines", {
        orderId: co1Id,
        position: i + 1,
        skuId: skuIds[l.code],
        qty: l.qty,
        unitPrice: l.price,
        lineTotal: l.total,
      });
      await postLedger(ctx, {
        partyId: dist,
        warehouseId: distWh,
        locationId: distSto,
        skuId: skuIds[l.code],
        changeType: "channel_ship",
        qtyDelta: `-${l.qty}`,
        refType: "channel_order",
        refNo: co1No,
        note: "渠道发货至 东城生活馆",
        actorId: adminMemberId,
      });
      await postLedger(ctx, {
        partyId: strEast,
        warehouseId: eastWh,
        locationId: eastDsp,
        skuId: skuIds[l.code],
        changeType: "channel_receive",
        qtyDelta: l.qty,
        refType: "channel_order",
        refNo: co1No,
        note: "门店收货（上游：星桥渠通华东总仓）",
        actorId: eastMemberId,
      });
    }

    // CO-0002: South store received
    const co2No = await nextNo(ctx, "CO");
    const co2Id = await ctx.db.insert("channelOrders", {
      no: co2No,
      storeId: strSouth,
      distributorId: dist,
      shipWarehouseId: distWh,
      shipLocationId: distSto,
      receiveWarehouseId: southWh,
      receiveLocationId: southDsp,
      status: "received",
      totalAmount: "1840",
      note: "常规日用补货",
      version: 4,
      createdBy: southMemberId,
      createdAt: now - 4 * 86400_000,
      confirmedAt: now - 4 * 86400_000,
      shippedAt: now - 3 * 86400_000,
      receivedAt: now - 3 * 86400_000,
    });
    const co2Lines = [
      { code: "BOX-45L-CR", qty: "50", price: "24", total: "1200" },
      { code: "BOX-65L-CR", qty: "20", price: "32", total: "640" },
    ];
    for (let i = 0; i < co2Lines.length; i++) {
      const l = co2Lines[i];
      await ctx.db.insert("channelOrderLines", {
        orderId: co2Id,
        position: i + 1,
        skuId: skuIds[l.code],
        qty: l.qty,
        unitPrice: l.price,
        lineTotal: l.total,
      });
      await postLedger(ctx, {
        partyId: dist,
        warehouseId: distWh,
        locationId: distSto,
        skuId: skuIds[l.code],
        changeType: "channel_ship",
        qtyDelta: `-${l.qty}`,
        refType: "channel_order",
        refNo: co2No,
        note: "渠道发货至 南湾优选店",
        actorId: adminMemberId,
      });
      await postLedger(ctx, {
        partyId: strSouth,
        warehouseId: southWh,
        locationId: southDsp,
        skuId: skuIds[l.code],
        changeType: "channel_receive",
        qtyDelta: l.qty,
        refType: "channel_order",
        refNo: co2No,
        note: "门店收货（上游：星桥渠通华东总仓）",
        actorId: southMemberId,
      });
    }

    // CO-0003: East store confirmed & reserved (waiting to ship)
    const co3No = await nextNo(ctx, "CO");
    const co3Id = await ctx.db.insert("channelOrders", {
      no: co3No,
      storeId: strEast,
      distributorId: dist,
      eventId: evId,
      shipWarehouseId: distWh,
      shipLocationId: distSto,
      status: "confirmed",
      totalAmount: "585",
      note: "周末促销加单",
      version: 2,
      createdBy: eastMemberId,
      createdAt: now - 1 * 86400_000,
      confirmedAt: now - 1 * 86400_000,
    });
    await ctx.db.insert("channelOrderLines", {
      orderId: co3Id,
      position: 1,
      skuId: skuIds["FAN-MINI-GR"],
      qty: "15",
      unitPrice: "39",
      lineTotal: "585",
    });
    await reserveStock(ctx, {
      partyId: dist,
      warehouseId: distWh,
      locationId: distSto,
      skuId: skuIds["FAN-MINI-GR"],
      qty: "15",
    });

    // CO-0004: North store submitted (waiting for confirmation)
    const co4No = await nextNo(ctx, "CO");
    const co4Id = await ctx.db.insert("channelOrders", {
      no: co4No,
      storeId: strNorth,
      distributorId: dist,
      status: "submitted",
      totalAmount: "1056",
      note: "雨季晴雨伞与保温杯备货",
      version: 1,
      createdBy: adminMemberId,
      createdAt: now - 3600_000 * 5,
    });
    await ctx.db.insert("channelOrderLines", {
      orderId: co4Id,
      position: 1,
      skuId: skuIds["UMB-AUTO-NV"],
      qty: "24",
      unitPrice: "28",
      lineTotal: "672",
    });
    await ctx.db.insert("channelOrderLines", {
      orderId: co4Id,
      position: 2,
      skuId: skuIds["CUP-500-WH"],
      qty: "10",
      unitPrice: "36",
      lineTotal: "360",
    });
    await ctx.db.patch("channelOrders", co4Id, { totalAmount: "1032" });

    // 4. Store Retail Sales (sell-through to consumers, staff-confirmed external payment)
    const rs1No = await nextNo(ctx, "RS");
    const rs1Id = await ctx.db.insert("retailSales", {
      no: rs1No,
      storeId: strEast,
      warehouseId: eastWh,
      locationId: eastDsp,
      customerName: "到店顾客",
      paymentMethod: "external_qr",
      paymentStatus: "staff_confirmed",
      paymentRef: "前台扫码实收 #8812",
      totalAmount: "1274",
      note: "周末到店选购",
      createdBy: eastMemberId,
      createdAt: now - 2 * 86400_000,
    });
    const rs1Lines = [
      { code: "CUP-500-BL", qty: "12", price: "69", total: "828" },
      { code: "LMP-PRO-BK", qty: "3", price: "149", total: "447" },
    ];
    await ctx.db.patch("retailSales", rs1Id, { totalAmount: "1275" });
    for (let i = 0; i < rs1Lines.length; i++) {
      const l = rs1Lines[i];
      await ctx.db.insert("retailSaleLines", {
        saleId: rs1Id,
        position: i + 1,
        skuId: skuIds[l.code],
        qty: l.qty,
        unitPrice: l.price,
        lineTotal: l.total,
      });
      await postLedger(ctx, {
        partyId: strEast,
        warehouseId: eastWh,
        locationId: eastDsp,
        skuId: skuIds[l.code],
        changeType: "retail_sale",
        qtyDelta: `-${l.qty}`,
        refType: "retail_sale",
        refNo: rs1No,
        note: "门店零售出库（到店顾客）",
        actorId: eastMemberId,
      });
    }

    const rs2No = await nextNo(ctx, "RS");
    const rs2Id = await ctx.db.insert("retailSales", {
      no: rs2No,
      storeId: strSouth,
      warehouseId: southWh,
      locationId: southDsp,
      customerName: "社区团购客户",
      paymentMethod: "transfer",
      paymentStatus: "staff_confirmed",
      paymentRef: "对公转账核对 #20261229",
      totalAmount: "1188",
      note: "社区批量自提",
      createdBy: southMemberId,
      createdAt: now - 1 * 86400_000,
    });
    const rs2Lines = [
      { code: "BOX-45L-CR", qty: "18", price: "48", total: "864" },
      { code: "BOX-65L-CR", qty: "5", price: "62", total: "310" },
    ];
    await ctx.db.patch("retailSales", rs2Id, { totalAmount: "1174" });
    for (let i = 0; i < rs2Lines.length; i++) {
      const l = rs2Lines[i];
      await ctx.db.insert("retailSaleLines", {
        saleId: rs2Id,
        position: i + 1,
        skuId: skuIds[l.code],
        qty: l.qty,
        unitPrice: l.price,
        lineTotal: l.total,
      });
      await postLedger(ctx, {
        partyId: strSouth,
        warehouseId: southWh,
        locationId: southDsp,
        skuId: skuIds[l.code],
        changeType: "retail_sale",
        qtyDelta: `-${l.qty}`,
        refType: "retail_sale",
        refNo: rs2No,
        note: "门店零售出库（社区团购客户）",
        actorId: southMemberId,
      });
    }

    // 5. Stock Count with Discrepancy (posted)
    const sc1No = await nextNo(ctx, "SC");
    const sc1Id = await ctx.db.insert("stockCounts", {
      no: sc1No,
      partyId: strEast,
      warehouseId: eastWh,
      locationId: eastDsp,
      status: "posted",
      note: "月末展区抽盘",
      version: 2,
      createdBy: eastMemberId,
      createdAt: now - 12 * 3600_000,
      postedAt: now - 12 * 3600_000,
    });
    await ctx.db.insert("stockCountLines", {
      countId: sc1Id,
      position: 1,
      skuId: skuIds["CUP-500-BL"],
      bookQty: "28",
      countedQty: "27",
      diffQty: "-1",
    });
    await postLedger(ctx, {
      partyId: strEast,
      warehouseId: eastWh,
      locationId: eastDsp,
      skuId: skuIds["CUP-500-BL"],
      changeType: "count_adjust",
      qtyDelta: "-1",
      refType: "stock_count",
      refNo: sc1No,
      note: "库存盘点差异调整（账面 28 → 实盘 27）",
      actorId: eastMemberId,
    });

    return { seeded: true };
  },
});
