import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify, isStoreScoped } from "./lib/authz.js";
import { writeEndpoint } from "./lib/core.js";
import { check } from "./lib/errors.js";

export const list = query({
  args: {
    kind: v.optional(
      v.union(
        v.literal("supplier"),
        v.literal("distributor"),
        v.literal("store"),
      ),
    ),
  },
  returns: v.any(),
  handler: async (ctx, { kind }) => {
    const actor = await identify(ctx);
    if (!actor || !actor.permissions.includes("parties.read")) return null;
    const allParties = kind
      ? await ctx.db
          .query("parties")
          .withIndex("by_kind", (q) => q.eq("kind", kind))
          .collect()
      : await ctx.db.query("parties").collect();
    const visibleParties = isStoreScoped(actor)
      ? allParties.filter(
          (p) => p._id === actor.partyId || p.kind === "distributor",
        )
      : allParties;

    const allWarehouses = await ctx.db.query("warehouses").collect();
    const allLocations = await ctx.db.query("locations").collect();

    const partyMap = new Map(allParties.map((p) => [p._id, p]));
    return visibleParties
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((party) => {
        const warehouses = allWarehouses
          .filter((w) => w.partyId === party._id)
          .map((w) => ({
            ...w,
            locations: allLocations.filter((l) => l.warehouseId === w._id),
          }));
        return {
          ...party,
          parentName: party.parentId
            ? partyMap.get(party.parentId)?.name ?? null
            : null,
          warehouses,
        };
      });
  },
});

export const createParty = writeEndpoint(
  "parties.create",
  "parties.write",
  {
    code: v.string(),
    name: v.string(),
    kind: v.union(
      v.literal("supplier"),
      v.literal("distributor"),
      v.literal("store"),
    ),
    parentId: v.optional(v.id("parties")),
    region: v.string(),
    contact: v.string(),
    warehouseName: v.optional(v.string()),
  },
  async (ctx, args) => {
    const code = args.code.trim().toUpperCase();
    const name = args.name.trim();
    check(code.length >= 2, "编码至少 2 个字符");
    check(name.length >= 2, "名称至少 2 个字符");
    const dup = await ctx.db
      .query("parties")
      .withIndex("by_code", (q) => q.eq("code", code))
      .unique();
    check(!dup, `主体编码 ${code} 已存在`, "CONFLICT");

    if (args.parentId) {
      const parent = await ctx.db.get("parties", args.parentId);
      check(parent, "上级经营主体不存在");
    }

    const partyId = await ctx.db.insert("parties", {
      code,
      name,
      kind: args.kind,
      parentId: args.parentId,
      region: args.region.trim() || "默认片区",
      contact: args.contact.trim(),
      active: true,
      createdAt: Date.now(),
    });

    let warehouseId = null;
    if (args.kind !== "supplier") {
      const whCode = `WH-${code}`;
      warehouseId = await ctx.db.insert("warehouses", {
        partyId,
        code: whCode,
        name: args.warehouseName?.trim() || `${name}主仓`,
      });
      await ctx.db.insert("locations", {
        partyId,
        warehouseId,
        code: "STO-01",
        name: "储存区 A1",
        zone: "storage",
      });
      await ctx.db.insert("locations", {
        partyId,
        warehouseId,
        code: "PCK-01",
        name: "分拣区 B1",
        zone: "picking",
      });
      if (args.kind === "store") {
        await ctx.db.insert("locations", {
          partyId,
          warehouseId,
          code: "DSP-01",
          name: "展示区 C1",
          zone: "display",
        });
      }
    }

    return { partyId, warehouseId };
  },
);

export const createLocation = writeEndpoint(
  "parties.createLocation",
  "parties.write",
  {
    warehouseId: v.id("warehouses"),
    code: v.string(),
    name: v.string(),
    zone: v.union(
      v.literal("storage"),
      v.literal("picking"),
      v.literal("display"),
    ),
  },
  async (ctx, args) => {
    const wh = await ctx.db.get("warehouses", args.warehouseId);
    check(wh, "仓库不存在");
    const code = args.code.trim().toUpperCase();
    const name = args.name.trim();
    check(code.length >= 2 && name.length >= 1, "请填写库位编码和名称");
    const dup = await ctx.db
      .query("locations")
      .withIndex("by_warehouse_code", (q) =>
        q.eq("warehouseId", args.warehouseId).eq("code", code),
      )
      .unique();
    check(!dup, `库位编码 ${code} 已存在`, "CONFLICT");
    const locationId = await ctx.db.insert("locations", {
      partyId: wh.partyId,
      warehouseId: wh._id,
      code,
      name,
      zone: args.zone,
    });
    return { locationId };
  },
);
