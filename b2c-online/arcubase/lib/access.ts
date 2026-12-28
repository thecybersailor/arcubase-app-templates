import { businessError } from "arcubase/server"
import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex } from "@noble/hashes/utils.js"
import type { QueryCtx } from "../_generated/server.js"
import type { Id } from "../_generated/dataModel.js"

export function check(value: unknown, message: string): asserts value {
  if (!value) throw businessError(message)
}
export function digest(value: unknown) {
  const canonical = JSON.stringify(value, (_, v) =>
    typeof v === "bigint"
      ? { $bigint: v.toString() }
      : v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : v,
  )
  return bytesToHex(sha256(new TextEncoder().encode(canonical)))
}
export async function identity(ctx: QueryCtx) {
  const id = (await ctx.auth.getUserIdentity())?.tokenIdentifier
  check(id, "Sign in first")
  return id
}
export async function staff(ctx: QueryCtx, fulfillmentAllowed = false) {
  const key = await identity(ctx)
  const row = await ctx.db
    .query("staffMembers")
    .withIndex("by_identity", (q) => q.eq("identity", key))
    .unique()
  check(row?.active && (fulfillmentAllowed || row.role === "manager"), "Staff access denied")
  return row
}
export async function customer(ctx: QueryCtx) {
  const key = await identity(ctx)
  const row = await ctx.db
    .query("customers")
    .withIndex("by_identity", (q) => q.eq("identity", key))
    .unique()
  check(row, "Create a customer profile first")
  return row
}
export function credential(token: string) {
  check(/^[a-zA-Z0-9_-]{32,128}$/.test(token), "Invalid guest credential")
  return digest(token)
}
export async function ownCart(ctx: QueryCtx, id: Id<"carts">, token?: string) {
  const cart = await ctx.db.get("carts", id)
  check(
    cart &&
      (cart.customerId
        ? (await customer(ctx))._id === cart.customerId
        : token && cart.guestDigest === credential(token)),
    "Cart unavailable",
  )
  return cart
}
export async function ownOrder(ctx: QueryCtx, id: Id<"orders">, token?: string) {
  const row = await ctx.db.get("orders", id)
  check(row, "Order unavailable")
  const cart = await ownCart(ctx, row.cartId, token)
  check(cart.customerId === row.customerId, "Order unavailable")
  return row
}
export async function shop(ctx: QueryCtx) {
  const row = await ctx.db
    .query("shops")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique()
  check(row, "Initialize the store first")
  return row
}
