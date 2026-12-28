import { httpRouter } from "arcubase/server"
import { httpAction } from "./_generated/server.js"
import { components, internal } from "./_generated/api.js"

const http = httpRouter()
http.mountMcp()

http.route({
  method: "GET",
  path: "/integrations/orders",
  handler: httpAction(async (ctx, request) => {
    const key = request.headers.get("x-store-key")
    const orders = key && (await ctx.runMutation(internal.integrations.orders, { key }))
    if (!orders) return new Response(null, { status: 401 })
    return new Response(JSON.stringify(orders), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    })
  }),
})

http.route({
  method: "POST",
  path: "/webhooks/tracking",
  handler: httpAction(async (ctx, request) => {
    if (!ctx.env.TRACKING_WEBHOOK_SECRET) return new Response(null, { status: 503 })
    const body = await request.text()
    if (new TextEncoder().encode(body).length > 262144) return new Response(null, { status: 413 })
    const verified = await ctx.runAction(components.incoming.api.verify, {
      timestamp: request.headers.get("webhook-timestamp") ?? "",
      signature: request.headers.get("webhook-signature") ?? "",
      body,
    })
    if (!verified) return new Response(null, { status: 401 })
    try {
      const status = await ctx.runMutation(internal.integrations.receive, {
        ...verified,
        payload: JSON.parse(body),
      })
      return new Response(null, { status })
    } catch {
      return new Response(null, { status: 400 })
    }
  }),
})

export default http
