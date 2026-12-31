import type { MutationCtx } from "../_generated/server.js";

export async function nextNo(ctx: MutationCtx, prefix: string) {
  const existing = await ctx.db
    .query("sequences")
    .withIndex("by_prefix", (q) => q.eq("prefix", prefix))
    .unique();
  if (!existing) {
    await ctx.db.insert("sequences", { prefix, next: 2 });
    return `${prefix}-0001`;
  }
  const num = existing.next;
  await ctx.db.patch("sequences", existing._id, { next: num + 1 });
  return `${prefix}-${String(num).padStart(4, "0")}`;
}
