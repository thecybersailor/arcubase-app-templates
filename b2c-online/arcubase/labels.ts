import { v, type GenericId } from "arcubase/values"
import { components } from "./_generated/api.js"
import { mutation, type QueryCtx, type MutationCtx } from "./_generated/server.js"
import { check, staff } from "./lib/access.js"

const system = v.union(
  v.literal("products"),
  v.literal("orders"),
  v.literal("customers"),
  v.literal("tickets"),
)
type System = "products" | "orders" | "customers" | "tickets"
const api = components.tags.api

export function setProductTags(ctx: MutationCtx, productId: string, tags: string[]) {
  return ctx.runMutation(api.set, { system: "products", targetId: productId, tags })
}

export function targetTags(ctx: QueryCtx, key: System, ids: string[]): Promise<string[][]> {
  return ctx.runQuery(api.getMany, { system: key, targetIds: ids, order: "assigned" })
}

export async function tagSnapshot(ctx: QueryCtx) {
  const read = (key: System) => ctx.runQuery(api.dictionary, { system: key })
  return {
    products: await read("products"),
    orders: await read("orders"),
    customers: await read("customers"),
    tickets: await read("tickets"),
  }
}

export const create = mutation({
  args: { system, name: v.string() },
  handler: async (ctx, { system, name }): Promise<string> => {
    await staff(ctx)
    return ctx.runMutation(api.create, { system, name })
  },
})

export const rename = mutation({
  args: { system, id: v.string(), name: v.string() },
  handler: async (ctx, { system, id, name }) => {
    await staff(ctx)
    await ctx.runMutation(api.rename, { system, id: id as GenericId<"tags.tags">, name })
  },
})

export const deleteTag = mutation({
  args: { system, id: v.string() },
  handler: async (ctx, { system, id }) => {
    await staff(ctx)
    await ctx.runMutation(api.deleteTag, { system, id: id as GenericId<"tags.tags"> })
  },
})

export const assign = mutation({
  args: {
    system,
    ids: v.array(v.string()),
    mode: v.union(v.literal("add"), v.literal("remove"), v.literal("set")),
    tags: v.array(v.string()),
  },
  handler: async (ctx, { system, ids, mode, tags }) => {
    await staff(ctx)
    const table = system === "tickets" ? "supportTickets" : system
    check(ids.length, "Select at least one record.")
    for (const targetId of new Set(ids)) {
      const id = await ctx.db.normalizeId(table, targetId)
      check(id && (await ctx.db.get(table, id)), "Unknown tag target.")
      await ctx.runMutation(api[mode], { system, targetId: id, tags })
    }
  },
})
