import { v } from "arcubase/values"
import { defineApp } from "arcubase/server"
import idempotency from "@arcubase-packages/idempotency/arcubase.config.js"
import credits from "@arcubase-packages/credits/arcubase.config.js"
import tags from "@arcubase-packages/tags/arcubase.config.js"
import auditlog from "@arcubase-packages/auditlog/arcubase.config.js"
import batchTasks from "@arcubase-packages/batch-tasks/arcubase.config.js"
import inbox from "@arcubase-packages/inbox/arcubase.config.js"
import apiKeys from "@arcubase-packages/api-keys/arcubase.config.js"
import webhookReceiver from "@arcubase-packages/webhook-receiver/arcubase.config.js"
import webhookSender from "@arcubase-packages/webhook-sender/arcubase.config.js"
import emailSender from "@arcubase-packages/email-sender/arcubase.config.js"
import workpool from "@arcubase-packages/workpool/arcubase.config.js"

const app = defineApp({
  env: {
    INITIAL_MANAGER_ID: v.optional(v.string()),
    TRACKING_WEBHOOK_SECRET: v.optional(v.string()),
    WEBHOOK_CALLBACK_URLS: v.optional(v.string()),
    MAIL_FROM: v.optional(v.string()),
    RESEND_API_KEY: v.optional(v.string()),
  },
})
app.use(idempotency, { name: "idempotency" })
app.use(tags, { name: "tags" })
app.use(credits, { name: "credits" })
app.use(auditlog, { name: "auditlog" })
app.use(batchTasks, { name: "batches" })
app.use(inbox, { name: "inbox" })
app.use(apiKeys, { name: "keys" })
app.use(webhookReceiver, {
  name: "incoming",
  env: { WEBHOOK_SECRET: app.env.TRACKING_WEBHOOK_SECRET },
})
app.use(webhookSender, { name: "outgoing" })
app.use(emailSender, {
  name: "mail",
  env: { MAIL_FROM: app.env.MAIL_FROM, RESEND_API_KEY: app.env.RESEND_API_KEY },
})
app.use(workpool, { name: "workers" })
export default app
