import type { Id } from "../_generated/dataModel.js"
import type { QueryCtx } from "../_generated/server.js"
import { customer, check, ownOrder } from "./access.js"

export async function reviewableLines(ctx: QueryCtx, orderId: Id<"orders">) {
  const result = new Set<Id<"orderLines">>()
  const receipts = await ctx.db
    .query("receipts")
    .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
    .collect()
  for (const receipt of receipts) {
    const shipped = await ctx.db
      .query("fulfillmentLines")
      .withIndex("by_fulfillmentId_fulfillmentOrderLineId", (q) =>
        q.eq("fulfillmentId", receipt.fulfillmentId),
      )
      .collect()
    for (const item of shipped) {
      const line = await ctx.db.get("fulfillmentOrderLines", item.fulfillmentOrderLineId)
      if (line && item.quantity > 0n) result.add(line.orderLineId)
    }
  }
  return result
}

export async function ownTicket(
  ctx: QueryCtx,
  ticketId: Id<"supportTickets">,
  guestToken?: string,
) {
  const ticket = await ctx.db.get("supportTickets", ticketId)
  check(ticket, "Ticket not found")
  if (ticket.orderId) await ownOrder(ctx, ticket.orderId, guestToken)
  else check(ticket.customerId === (await customer(ctx))._id, "Ticket not found")
  return ticket
}
