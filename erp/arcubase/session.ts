import { v } from "arcubase/values";
import { query } from "./_generated/server.js";
import { identify } from "./lib/authz.js";
import { digest } from "./lib/idempotency.js";
import { visibleOrders } from "./lib/orders.js";

const access = {
  operations: "operations.read",
  purchase: "purchase.read",
  sales: "sales.read",
  stock: "stock.read",
  products: "product.read",
  counts: "counts.read",
  ledger: "ledger.read",
};
export const me = query({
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
    }),
  ),
  args: {},
  handler: async (ctx) => {
    const actor = await identify(ctx);
    if (!actor)
      return {
        status:
          actor === null
            ? ("unauthenticated" as const)
            : ("unavailable" as const),
      };
    const company = await ctx.db
      .query("companySettings")
      .withIndex("by_key", (query) => query.eq("key", "default"))
      .unique();
    const home = Object.entries(access).find(([, permission]) =>
      actor.permissions.includes(permission),
    )?.[0];
    if (!company || !home) return { status: "unavailable" as const };
    const { memberId, name, roles, permissions } = actor;
    return {
      status: "active" as const,
      member: { _id: memberId, name },
      roles,
      permissions,
      company: company.name,
      home,
    };
  },
});

export const watch = query({
  returns: v.string(),
  args: {
    view: v.union(
      v.literal("operations"),
      v.literal("purchase"),
      v.literal("sales"),
      v.literal("stock"),
      v.literal("products"),
      v.literal("counts"),
      v.literal("ledger"),
      v.literal("options"),
    ),
  },
  handler: async (ctx, { view }) => {
    const actor = await identify(ctx);
    if (!actor) return "";
    const permitted =
      view === "options"
        ? ["purchase.write", "sales.write", "operations.execute"].some((key) =>
            actor.permissions.includes(key),
          )
        : actor.permissions.includes(access[view]);
    if (!permitted) return "";
    const revision: unknown[] = [
      actor.memberId,
      actor.roles,
      actor.permissions,
      view,
    ];
    if (view === "sales" || view === "purchase") {
      const orders = await visibleOrders(ctx, view, actor.memberId);
      if (!orders.length) return "";
      for (const order of orders) {
        const jobs = await ctx.db
          .query("pickings")
          .withIndex("by_order", (query) => query.eq("orderId", order._id))
          .collect();
        revision.push([
          order._id,
          order.version,
          order.owner,
          jobs.map((job) => [job._id, job.version]),
        ]);
      }
      if (view === "purchase")
        revision.push(
          (
            await ctx.db
              .query("companySettings")
              .withIndex("by_key", (query) => query.eq("key", "default"))
              .unique()
          )?.version,
        );
    } else if (view === "ledger") {
      const details = await ctx.db
        .query("moveDetails")
        .withIndex("by_done", (query) => query.eq("phase", "完成"))
        .collect();
      if (!details.length) return "";
      revision.push(details.map((detail) => detail._id));
    } else {
      if (
        view === "options" &&
        actor.permissions.some(
          (key) => key === "sales.write" || key === "purchase.write",
        )
      )
        revision.push(
          await ctx.db.query("partners").withIndex("by_name").collect(),
        );
      if (view !== "operations") {
        const templates = await ctx.db
          .query("productTemplates")
          .withIndex("by_name")
          .collect();
        if (view === "products" && !templates.length) return "";
        if (
          (view === "stock" || view === "counts") &&
          !templates.some((template) => template.kind === "stock")
        )
          return "";
        revision.push(
          templates,
          await ctx.db.query("skus").withIndex("by_code").collect(),
        );
      }
      if (view !== "products") {
        const warehouses = await ctx.db
          .query("warehouses")
          .withIndex("by_code")
          .collect();
        if ((view === "stock" || view === "counts") && !warehouses.length)
          return "";
        revision.push(warehouses);
      }
      if (view === "stock" || view === "counts" || view === "operations") {
        const locations = await ctx.db
          .query("locations")
          .withIndex("by_kind_warehouse", (query) =>
            query.eq("kind", "internal"),
          )
          .collect();
        for (const place of locations) {
          const balances = await ctx.db
            .query("quants")
            .withIndex("by_location", (query) =>
              query.eq("locationId", place._id),
            )
            .collect();
          revision.push(
            balances.map((row) => [row._id, row.balanceVersion, row.reserved]),
          );
        }
        if (view !== "counts") {
          const jobs = await ctx.db
            .query("pickings")
            .withIndex("by_time")
            .collect();
          if (view === "operations" && !jobs.length) return "";
          revision.push(jobs.map((job) => [job._id, job.version]));
        }
      }
    }
    return digest(revision);
  },
});
