import { v, type GenericId } from "arcubase/values"
import { businessError } from "arcubase/server"
import { components, internal } from "./_generated/api.js"
import {
  internalMutation,
  mutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server.js"
import { check, digest, staff } from "./lib/access.js"
import { saveImportedDraft } from "./lib/catalog.js"
import { setStockHandler } from "./lib/stockAdmin.js"
import { startPayment } from "./lib/funds.js"
import { defaultProvider } from "./extensions/gateways.js"
import {
  createCartHandler,
  setLineHandler,
  quoteHandler,
  checkoutHandler,
} from "./storefront.js"

const batch = components.batches.api
const scopeKey = "merchant-import"
const kind = v.union(v.literal("products"), v.literal("orders"), v.literal("stock"))
type Kind = typeof kind.type
const row = v.record(v.string(), v.string())
type Row = Record<string, string>
const columns = {
  products: ["sku", "title", "description"],
  orders: [
    "externalId",
    "sku",
    "quantity",
    "email",
    "recipient",
    "phone",
    "countryCode",
    "city",
    "line1",
  ],
  stock: ["sku", "location", "onHand"],
}
async function variant(ctx: QueryCtx, sku: string) {
  const found = await ctx.db
    .query("productVariants")
    .withIndex("by_sku", (q) => q.eq("sku", sku))
    .unique()
  check(found, "Unknown SKU")
  return found._id
}
async function stockKey(ctx: QueryCtx, input: Row) {
  const variantId = await variant(ctx, input.sku)
  const location = await ctx.db
    .query("locations")
    .withIndex("by_code", (q) => q.eq("code", input.location))
    .unique()
  check(location?.active, "Unknown or inactive location")
  return { variantId, locationId: location._id }
}

export const prepare = mutation({
  args: { kind, rows: v.array(row) },
  handler: async (ctx, { kind, rows }) => {
    const user = await staff(ctx)
    check(rows.length && rows.length <= 100, "Import 1 to 100 rows")
    const groups = new Map<string, Row[]>()
    for (const input of rows) {
      const fields = columns[kind]
      check(
        Object.keys(input).every((k) => fields.includes(k)),
        "Unexpected import column",
      )
      const data: Row = Object.fromEntries(fields.map((k) => [k, input[k]?.trim() ?? ""]))
      check(
        fields.every((k) => data[k] || k === "description"),
        "Missing import field",
      )
      data.sku = data.sku.toUpperCase()
      if (kind !== "products") {
        const count = kind === "orders" ? data.quantity : data.onHand
        check(
          /^\d{1,19}$/.test(count) &&
            BigInt(count) <= 9223372036854775807n &&
            (kind === "stock" || BigInt(count) > 0n),
          "Invalid import quantity",
        )
      }
      if (kind === "stock") {
        data.location = data.location.toUpperCase()
        const { variantId, locationId } = await stockKey(ctx, data)
        const level = await ctx.db
          .query("inventoryLevels")
          .withIndex("by_variantId_locationId", (q) =>
            q.eq("variantId", variantId).eq("locationId", locationId),
          )
          .unique()
        data.expectedOnHand = String(level?.onHand ?? 0n)
        data.variantId = variantId
        data.locationId = locationId
      }
      const key =
        kind === "stock"
          ? JSON.stringify([data.sku, data.location])
          : (data.externalId ?? data.sku)
      const group = groups.get(key) ?? []
      if (group.length) {
        check(
          kind === "orders" && !group.some((r) => r.sku === data.sku),
          "Duplicate import row",
        )
        check(
          fields.every((k) => k === "sku" || k === "quantity" || data[k] === group[0][k]),
          "Inconsistent order details",
        )
      }
      group.push(data)
      groups.set(key, group)
    }
    const items = Array.from(groups, ([unitKey, payload]) => ({ unitKey, payload }))
    const result = await ctx.runMutation(batch.prepareTask, {
      scopeKey,
      taskType: kind,
      createdBy: user.identity,
      totalCount: items.length,
      items,
    })
    return String(result.taskId)
  },
})

async function order(ctx: MutationCtx, rows: Row[]) {
  check(defaultProvider === "manual", "Manual payment required")
  const { externalId, email, recipient, phone, countryCode, city, line1 } = rows[0]
  const receipt = await ctx.runMutation(components.idempotency.api.begin, {
    scope: scopeKey,
    operation: "order",
    key: digest(externalId),
  })
  check(receipt.status === "started", "Order already imported")
  const guestToken = digest([
    receipt.recordId,
    Date.now(),
    Math.random(),
    Math.random(),
    Math.random(),
    externalId,
  ])
  const cartId = await createCartHandler(ctx, { guestToken })
  for (const line of rows) {
    const variantId = await variant(ctx, line.sku)
    await setLineHandler(ctx, {
      cartId,
      guestToken,
      variantId,
      quantity: BigInt(line.quantity),
    })
  }
  const address = { recipient, phone, countryCode, city, line1 }
  const args = { cartId, guestToken, address }
  const { cartVersion, confirmation } = await quoteHandler(ctx, args)
  const orderId = await checkoutHandler(ctx, {
    ...args,
    email,
    cartVersion,
    confirmation,
    checkoutKey: externalId,
  })
  await startPayment(ctx, { orderId, guestToken, walletMinor: 0n, requestKey: externalId })
  // Imported orders belong to the merchant workflow. Discard the temporary checkout credential.
  await ctx.db.patch("carts", cartId, { guestDigest: undefined })
  await ctx.runMutation(components.idempotency.api.complete, {
    recordId: receipt.recordId,
    attemptCount: receipt.attemptCount,
    result: { orderId },
    ttlMs: null,
  })
  return String((await ctx.db.get("orders", orderId))?.number ?? orderId)
}

// A rejected group must roll back all its writes before the parent records its failure.
export const apply = internalMutation({
  args: { kind, rows: v.array(row) },
  handler: async (ctx, { kind, rows }): Promise<string> => {
    await staff(ctx)
    const input = rows[0] as Row
    if (kind === "products") {
      const { sku, title, description } = input
      await saveImportedDraft(ctx, { sku, title, description })
    } else if (kind === "stock") {
      const key = await stockKey(ctx, input)
      check(
        key.variantId === input.variantId && key.locationId === input.locationId,
        "Invalid inventory item",
      )
      await setStockHandler(ctx, {
        ...key,
        onHand: BigInt(input.onHand),
        expectedOnHand: BigInt(input.expectedOnHand),
      })
    } else {
      try {
        return await order(ctx, rows as Row[])
      } catch (error) {
        if (
          error instanceof Error &&
          [
            "Insufficient inventory",
            "Invalid purchase quantity",
            "Select an available location",
            "Select an available shipping route",
          ].includes(error.message)
        )
          throw businessError(error.message)
        throw error
      }
    }
    return input.sku
  },
})

const args = { taskId: v.string() }
async function access(ctx: MutationCtx, id: string) {
  const user = await staff(ctx)
  const taskId = id as GenericId<"batches.tasks">
  const task = await ctx.runQuery(batch.getTask, { taskId })
  check(task.scopeKey === scopeKey, "Unknown import task")
  return { taskId, task, user }
}
export const confirm = mutation({
  args,
  handler: async (ctx, a) => {
    const { taskId } = await access(ctx, a.taskId)
    await ctx.runMutation(batch.confirmTask, { taskId })
  },
})
export const cancel = mutation({
  args,
  handler: async (ctx, a) => {
    const { taskId } = await access(ctx, a.taskId)
    await ctx.runMutation(batch.requestCancel, { taskId })
  },
})
export const retry = mutation({
  args,
  handler: async (ctx, a) => {
    const { taskId, user } = await access(ctx, a.taskId)
    const result = await ctx.runMutation(batch.retryTask, {
      taskId,
      createdBy: user.identity,
      prepared: true,
      copyPendingItems: true,
    })
    return String(result.taskId)
  },
})

export const step = mutation({
  args,
  handler: async (ctx, a): Promise<boolean> => {
    const { taskId, task } = await access(ctx, a.taskId)
    check(task.status !== "prepared", "Confirm the import first")
    const claim = await ctx.runMutation(batch.claimTask, { taskId })
    if (!claim.claimed || !claim.leaseToken) return false
    const lease = { taskId, leaseToken: claim.leaseToken }
    if (claim.cancelRequested) {
      await ctx.runMutation(batch.finishCancelled, lease)
      return false
    }
    const [item] = await ctx.runQuery(batch.listItems, { taskId, status: "pending", limit: 1 })
    check(item, "Missing import item")
    let errorMessage: string | undefined
    let result: string | undefined
    try {
      result = await ctx.runMutation(internal.imports.apply, {
        kind: task.taskType as Kind,
        rows: item.payload as Row[],
      })
    } catch (error) {
      errorMessage = (error instanceof Error && error.message) || "Import failed"
    }
    const checkpoint = await ctx.runMutation(batch.checkpointItem, {
      ...lease,
      unitKey: item.unitKey,
      itemIndex: item.itemIndex,
      status: errorMessage ? "failed" : "succeeded",
      errorMessage,
      result,
    })
    check(checkpoint.applied, "Import already processed")
    if (checkpoint.task.processedCount === task.totalCount) {
      if (checkpoint.task.failedCount)
        await ctx.runMutation(batch.failTask, { ...lease, errorMessage: "Import failed" })
      else await ctx.runMutation(batch.completeTask, lease)
      return false
    }
    await ctx.runMutation(batch.releaseLeaseForWake, lease)
    return true
  },
})

export async function importSnapshot(ctx: QueryCtx) {
  await staff(ctx)
  // listTasks defaults to 50 newest tasks, which can exclude unfinished imports.
  const allTasks = await ctx.runQuery(batch.listTasks, { scopeKey, limit: Number.MAX_SAFE_INTEGER })
  let finishedCount = 0
  const tasks = allTasks.filter((task) => {
    if (["prepared", "queued", "running"].includes(task.status)) return true
    return ++finishedCount <= 20
  })
  const imports = await Promise.all(
    tasks.map(async (task) => {
      const items = await ctx.runQuery(batch.listItems, { taskId: task._id, limit: 100 })
      return {
        taskId: String(task._id),
        kind: task.taskType as Kind,
        status: task.status,
        createdAt: task.createdAt,
        totalCount: task.totalCount ?? 0,
        succeededCount: task.succeededCount,
        failedCount: task.failedCount,
        retried: tasks.some((t) => t.retrySourceTaskId === task._id),
        items: items.map((item) => {
          const rows = item.payload as Row[]
          const first = rows[0]
          const label =
            task.taskType === "stock"
              ? first.sku +
                " · " +
                first.location +
                " · " +
                first.expectedOnHand +
                " → " +
                first.onHand
              : task.taskType === "products"
                ? first.sku + " · " + first.title
                : first.externalId +
                  " · " +
                  rows.map((r) => r.sku + " × " + r.quantity).join(", ") +
                  (item.result ? " → " + item.result : "")
          return { label, status: item.status, error: item.errorMessage ?? "" }
        }),
      }
    }),
  )
  return { imports }
}
export type ImportTask = Awaited<ReturnType<typeof importSnapshot>>["imports"][number]
