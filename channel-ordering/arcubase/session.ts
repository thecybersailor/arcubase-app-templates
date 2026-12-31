import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify } from "./lib/authz.js";
import { writeEndpoint } from "./lib/core.js";
import { check } from "./lib/errors.js";

const pagePermissions: Record<string, string> = {
  analytics: "analytics.read",
  "channel-orders": "orders.read",
  events: "events.read",
  retail: "retail.read",
  purchases: "purchases.read",
  inventory: "inventory.read",
  counts: "counts.read",
  ledger: "ledger.read",
  products: "products.read",
  parties: "parties.read",
};

export const me = query({
  args: {},
  returns: v.union(
    v.object({
      status: v.union(v.literal("unauthenticated"), v.literal("unavailable")),
    }),
    v.object({
      status: v.literal("active"),
      member: v.object({ _id: v.string(), name: v.string() }),
      roles: v.array(v.string()),
      permissions: v.array(v.string()),
      company: v.string(),
      home: v.string(),
      partyId: v.union(v.string(), v.null()),
      partyKind: v.union(v.string(), v.null()),
      partyName: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    const actor = await identify(ctx);
    if (!actor) {
      return {
        status:
          actor === null
            ? ("unauthenticated" as const)
            : ("unavailable" as const),
      };
    }
    const company = await ctx.db
      .query("companySettings")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();
    const home = Object.entries(pagePermissions).find(([, permission]) =>
      actor.permissions.includes(permission),
    )?.[0];
    if (!company || !home) return { status: "unavailable" as const };
    return {
      status: "active" as const,
      member: { _id: actor.memberId, name: actor.name },
      roles: actor.roles,
      permissions: actor.permissions,
      company: company.name,
      home,
      partyId: actor.partyId,
      partyKind: actor.partyKind,
      partyName: actor.partyName,
    };
  },
});

export const updateCompany = writeEndpoint(
  "settings.updateCompany",
  "settings.write",
  { name: v.string() },
  async (ctx, { name }) => {
    const trimmed = name.trim();
    check(trimmed.length >= 2 && trimmed.length <= 60, "企业名称需为 2-60 个字符");
    const company = await ctx.db
      .query("companySettings")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();
    check(company, "未找到企业配置");
    await ctx.db.patch("companySettings", company._id, {
      name: trimmed,
      version: company.version + 1,
      updatedAt: Date.now(),
    });
    return { name: trimmed };
  },
);
