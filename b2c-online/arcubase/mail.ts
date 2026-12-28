import { v } from "arcubase/values"
import { hmac } from "@noble/hashes/hmac.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js"
import { action, internalMutation, internalQuery } from "./_generated/server.js"
import { components, internal } from "./_generated/api.js"
import { check, digest, staff } from "./lib/access.js"

const target = v.union(
  v.object({ kind: v.literal("shipment"), id: v.id("fulfillments") }),
  v.object({ kind: v.literal("refund"), id: v.id("refunds") }),
  v.object({ kind: v.literal("reply"), id: v.id("ticketReplies") }),
)
const address = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

export const prepare = internalQuery({
  args: { target },
  handler: async (ctx, { target }) => {
    await staff(ctx)
    const { db } = ctx
    if (target.kind === "reply") {
      const reply = await db.get("ticketReplies", target.id)
      check(
        reply?.staffId && reply.visibleToCustomer && reply.body.trim(),
        "Select a public staff reply.",
      )
      const ticket = await db.get("supportTickets", reply.ticketId)
      check(ticket, "Ticket unavailable")
      const recipient = ticket.orderId
        ? await db.get("orders", ticket.orderId)
        : ticket.customerId && (await db.get("customers", ticket.customerId))
      check(recipient, "Customer unavailable")
      return { to: recipient.email, subject: "Customer support reply", body: reply.body }
    }
    if (target.kind === "refund") {
      const refund = await db.get("refunds", target.id)
      check(refund?.status === "settled", "Select a settled refund.")
      const order = await db.get("orders", refund.orderId)
      check(order, "Order unavailable")
      const amount = refund.totalMinor
      return {
        to: order.email,
        subject: `Refund for order ${order.number}`,
        body: `We issued a refund of ${order.currency} ${amount / 100n}.${String(amount % 100n).padStart(2, "0")} for order ${order.number}.`,
      }
    }
    const shipment = await db.get("fulfillments", target.id)
    check(shipment, "Unknown fulfillment")
    const task = await db.get("fulfillmentOrders", shipment.fulfillmentOrderId)
    check(task && (!task.mode || task.mode === "shipping"), "No waybill for this fulfillment")
    const order = await db.get("orders", task.orderId)
    check(order, "Order unavailable")
    return {
      to: order.email,
      subject: `Shipment for order ${order.number}`,
      body: `Your shipment for order ${order.number} is on its way.\nCarrier: ${shipment.carrier}\nTracking number: ${shipment.trackingNumber}`,
    }
  },
})

function confirmationFor(nonce: string, content: unknown, key: string) {
  const payload = digest({ nonce, content })
  return nonce + "." + bytesToHex(hmac(sha256, utf8ToBytes(key), utf8ToBytes(payload)))
}

export const preview = action({
  args: { target },
  handler: async (ctx, args) => {
    const message = await ctx.runQuery(internal.mail.prepare, args)
    check(address.test(message.to), "Invalid customer email address.")
    const from = ctx.env.MAIL_FROM ?? ""
    return {
      ...message,
      from,
      configured: address.test(from) && !!ctx.env.RESEND_API_KEY?.trim(),
      confirmation: confirmationFor(
        digest([Date.now(), Math.random(), Math.random(), Math.random()]),
        { ...args, ...message, from },
        ctx.env.RESEND_API_KEY ?? "",
      ),
    }
  },
})

// Consume the confirmation before contacting Resend, even if acceptance remains unknown.
export const claim = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const receipt = await ctx.runMutation(components.idempotency.api.begin, {
      scope: "mail",
      operation: "claim",
      key,
    })
    check(
      receipt.status === "started",
      "Confirmation already used. Check Resend before sending again.",
    )
    await ctx.runMutation(components.idempotency.api.complete, {
      recordId: receipt.recordId,
      attemptCount: receipt.attemptCount,
      result: { claimed: true },
    })
  },
})

export const send = action({
  args: { target, confirmation: v.string() },
  handler: async (ctx, { target, confirmation }): Promise<{ id: string }> => {
    const message = await ctx.runQuery(internal.mail.prepare, { target })
    const from = ctx.env.MAIL_FROM ?? ""
    const key = ctx.env.RESEND_API_KEY ?? ""
    check(
      address.test(from) && key.trim(),
      "Configure MAIL_FROM and RESEND_API_KEY before sending.",
    )
    const [nonce] = confirmation.split(".")
    check(
      confirmation === confirmationFor(nonce, { target, ...message, from }, key),
      "Email changed. Preview again.",
    )
    await ctx.runMutation(internal.mail.claim, { key: digest(confirmation) })
    const html = message.body
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replace(/\r\n?|\n/g, "<br>")
    try {
      return await ctx.runAction(components.mail.api.send, {
        to: message.to,
        subject: message.subject,
        html,
      })
    } catch {
      check(false, "Email acceptance unknown. Check Resend before sending again.")
    }
  },
})
