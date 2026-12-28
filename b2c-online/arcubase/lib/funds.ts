import { notifyStaff } from "../notifications.js"
import { enqueueEvent } from "../integrations.js"
import { paidBenefits, releaseBenefits, refundBenefits } from "./benefits.js"
import { stockClaims } from "./fulfillment.js"
import type { GatewayResult, Operations } from "@arcubase-packages/ecommerce-shared"
import type { Doc, Id } from "../_generated/dataModel.js"
import type { MutationCtx as Ctx } from "../_generated/server.js"
import { components, internal } from "../_generated/api.js"
import { check, customer, staff, digest, ownOrder, shop } from "./access.js"
import { cancellationSteps } from "../extensions/registry.js"
import { defaultProvider, gateway, type Operation } from "../extensions/gateways.js"
import {
  allocateRefund,
  assertAmount,
  bindAction,
  cancelOrder,
  defineRetailExtensions,
  freezeFunds,
  refundForQuantity,
  runCancellation,
} from "./commerce/index.js"

type Order = Doc<"orders">
type Wallet = Doc<"wallets">
type Tx = Doc<"orderTransactions">
type Notice = GatewayResult & { provider: string }

async function submit(ctx: Ctx, op: Operation, lookup = false) {
  if (op.provider === "manual") return
  gateway(op.provider)
  await ctx.scheduler.runAfter(0, internal.payments.dispatch, { ...op, lookup })
}

async function walletFor({ db }: Ctx, customerId: Id<"customers">) {
  const wallet = await db
    .query("wallets")
    .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
    .unique()
  check(wallet, "Wallet not found")
  return wallet
}

const credits = components.credits.api
const creditAccount = (wallet: Wallet) => ({ ownerId: wallet._id, currency: wallet.currency })

function verifyCredits(
  result: {
    account: { ownerId: string; currency: string; total: bigint; reserved: bigint }
    replayed: boolean
  },
  wallet: Wallet,
  balanceMinor: bigint,
  heldMinor: bigint,
) {
  const { account } = result
  check(
    !result.replayed &&
      account.ownerId === wallet._id &&
      account.currency === wallet.currency &&
      account.total === balanceMinor &&
      account.reserved === heldMinor,
    "Wallet ledger mismatch",
  )
}

async function reservationFor(ctx: Ctx, holdId: Id<"walletHolds">) {
  const result = await ctx.runQuery(credits.getOperation, {
    operation: "reserve",
    idempotencyKey: "hold:" + holdId,
  })
  check(result?.reservationId, "Missing wallet reservation")
  return result.reservationId
}

async function captureFor(ctx: Ctx, transactionId: Tx["_id"]) {
  const result = await ctx.runQuery(credits.getOperation, {
    operation: "capture",
    idempotencyKey: "purchase:" + transactionId,
  })
  check(result?.ledgerEntryIds[0], "Missing wallet capture")
  return result.ledgerEntryIds[0]
}

async function post(
  ctx: Ctx,
  wallet: Wallet,
  deltaMinor: bigint,
  entry:
    | { kind: "topUp"; topUpId: Id<"walletTopUps"> }
    | { kind: "purchase"; transactionId: Tx["_id"]; holdId: Id<"walletHolds"> }
    | { kind: "refund"; transactionId: Tx["_id"]; sourceId: Tx["_id"] },
) {
  const sequence = wallet.sequence + 1n
  const afterMinor = assertAmount(wallet.balanceMinor + deltaMinor)
  check(afterMinor >= wallet.heldMinor, "Insufficient available balance")
  const { db } = ctx
  const reference = {
    referenceType: entry.kind === "topUp" ? "walletTopUps" : "orderTransactions",
    referenceId: entry.kind === "topUp" ? entry.topUpId : entry.transactionId,
  }
  const result =
    entry.kind === "topUp"
      ? await ctx.runMutation(credits.grant, {
          ...reference,
          ...creditAccount(wallet),
          idempotencyKey: "topUp:" + entry.topUpId,
          amount: deltaMinor,
        })
      : entry.kind === "purchase"
        ? await ctx.runMutation(credits.capture, {
            ...reference,
            idempotencyKey: "purchase:" + entry.transactionId,
            reservationId: await reservationFor(ctx, entry.holdId),
          })
        : await ctx.runMutation(credits.refund, {
            ...reference,
            idempotencyKey: "refund:" + entry.transactionId,
            ledgerEntryId: await captureFor(ctx, entry.sourceId),
            amount: deltaMinor,
          })
  verifyCredits(result, wallet, afterMinor, wallet.heldMinor)
  await db.insert("walletEntries", {
    walletId: wallet._id,
    sequence,
    kind: entry.kind,
    ...(entry.kind === "topUp"
      ? { topUpId: entry.topUpId }
      : { transactionId: entry.transactionId }),
    deltaMinor,
    beforeMinor: wallet.balanceMinor,
    afterMinor,
  })
  await db.patch("wallets", wallet._id, { sequence, balanceMinor: afterMinor })
}

async function hold(ctx: Ctx, wallet: Wallet, amountMinor: bigint, paymentId?: Id<"payments">) {
  check(
    amountMinor > 0n && amountMinor <= wallet.balanceMinor - wallet.heldMinor,
    "Insufficient available balance",
  )
  const { db } = ctx
  const holdId = await db.insert("walletHolds", {
    walletId: wallet._id,
    kind: paymentId ? "payment" : "manual",
    paymentId,
    amountMinor,
    status: "active",
  })
  const result = await ctx.runMutation(credits.reserve, {
    ...creditAccount(wallet),
    referenceType: "walletHolds",
    referenceId: holdId,
    idempotencyKey: "hold:" + holdId,
    amount: amountMinor,
  })
  verifyCredits(result, wallet, wallet.balanceMinor, wallet.heldMinor + amountMinor)
  await db.patch("wallets", wallet._id, { heldMinor: result.account.reserved })
  return holdId
}

async function clearHold(
  ctx: Ctx,
  wallet: Wallet,
  item: Doc<"walletHolds">,
  captureId?: Tx["_id"],
) {
  const { db } = ctx
  check(
    item.walletId === wallet._id &&
      item.status === "active" &&
      wallet.heldMinor >= item.amountMinor,
    "Invalid wallet hold",
  )
  await db.patch("walletHolds", item._id, {
    status: captureId ? "captured" : "released",
    resolvedAt: Date.now(),
  })
  const heldMinor = wallet.heldMinor - item.amountMinor
  await db.patch("wallets", wallet._id, { heldMinor })
  if (captureId) {
    await post(ctx, { ...wallet, heldMinor }, -item.amountMinor, {
      kind: "purchase",
      transactionId: captureId,
      holdId: item._id,
    })
  } else {
    const result = await ctx.runMutation(credits.release, {
      referenceType: "walletHolds",
      referenceId: item._id,
      idempotencyKey: "release:" + item._id,
      reservationId: await reservationFor(ctx, item._id),
    })
    verifyCredits(result, wallet, wallet.balanceMinor, heldMinor)
  }
}

export async function startTopUp(ctx: Ctx, args: { amountMinor: bigint; requestKey: string }) {
  const { db } = ctx
  const customerId = (await customer(ctx))._id
  check(args.amountMinor > 0n && args.requestKey.trim(), "Invalid top-up")
  const { currency } = await shop(ctx)
  const wallet = await walletFor(ctx, customerId)
  check(wallet.currency === currency, "Currency mismatch")
  const walletId = wallet._id
  const requestKey = "topUp:" + digest([customerId, args.requestKey])
  const previous = await db
    .query("walletTopUps")
    .withIndex("by_requestKey", (q) => q.eq("requestKey", requestKey))
    .unique()
  if (previous) {
    check(
      previous.walletId === walletId && previous.amountMinor === args.amountMinor,
      "Top-up request changed",
    )
    return { topUpId: previous._id, status: previous.status }
  }
  const topUpId = await db.insert("walletTopUps", {
    walletId,
    requestKey,
    provider: defaultProvider,
    amountMinor: args.amountMinor,
    status: "pending",
  })
  await submit(ctx, {
    provider: defaultProvider,
    kind: "topUp",
    operationKey: requestKey,
    currency,
    amountMinor: args.amountMinor,
  })
  return { topUpId, status: "pending" as const }
}

const tasks = ({ db }: Ctx, orderId: Order["_id"]) =>
  db
    .query("fulfillmentOrders")
    .withIndex("by_orderId_locationId", (q) => q.eq("orderId", orderId))
    .collect()
const attempts = ({ db }: Ctx, orderId: Order["_id"]) =>
  db
    .query("payments")
    .withIndex("by_orderId", (q) => q.eq("orderId", orderId))
    .collect()
const sales = ({ db }: Ctx, paymentId: Id<"payments">) =>
  db
    .query("orderTransactions")
    .withIndex("by_paymentId_kind", (q) => q.eq("paymentId", paymentId).eq("kind", "sale"))
    .collect()
const touch = ({ db }: Ctx, order: Order) =>
  db.patch("orders", order._id, { revision: order.revision + 1n })

export async function startPayment(
  ctx: Ctx,
  args: { orderId: Order["_id"]; guestToken?: string; walletMinor: bigint; requestKey: string },
) {
  const { db } = ctx
  const { orderId, walletMinor } = args
  const order = await ownOrder(ctx, orderId, args.guestToken)
  const { totalMinor, currency } = order
  check(
    args.requestKey.trim() && totalMinor > 0n && walletMinor >= 0n && walletMinor <= totalMinor,
    "Invalid payment",
  )
  const requestKey = "pay:" + digest([orderId, args.requestKey])
  const existing = await attempts(ctx, orderId)
  const previous = existing.find((p) => p.requestKey === requestKey)
  if (previous) {
    const wallet = (await sales(ctx, previous._id)).find((t) => t.source === "wallet")
    check((wallet?.amountMinor ?? 0n) === walletMinor, "Payment request changed")
    return { paymentId: previous._id, status: previous.status }
  }
  check(
    order.status === "open" &&
      order.expiresAt > Date.now() &&
      existing.every((p) => p.status === "failed"),
    "Order cannot be paid",
  )
  const paymentId = await db.insert("payments", {
    orderId,
    requestKey,
    totalMinor,
    status: "pending",
  })
  if (walletMinor) {
    check(
      order.customerId && (await customer(ctx))._id === order.customerId,
      "Wallet owner required",
    )
    const wallet = await walletFor(ctx, order.customerId)
    check(wallet.currency === currency, "Currency mismatch")
    await hold(ctx, wallet, walletMinor, paymentId)
    await db.insert("orderTransactions", {
      paymentId,
      kind: "sale",
      source: "wallet",
      provider: "internal",
      amountMinor: walletMinor,
      requestKey: "wallet:" + requestKey,
      status: "pending",
    })
  }
  const amountMinor = totalMinor - walletMinor
  if (amountMinor) {
    const operationKey = "sale:" + requestKey
    await db.insert("orderTransactions", {
      paymentId,
      kind: "sale",
      source: "external",
      provider: defaultProvider,
      amountMinor,
      requestKey: operationKey,
      status: "pending",
    })
    await submit(ctx, {
      provider: defaultProvider,
      kind: "sale",
      operationKey,
      currency,
      amountMinor,
    })
  } else await finishPayment(ctx, order, paymentId, "succeeded")
  await touch(ctx, order)
  return { paymentId, status: amountMinor ? ("pending" as const) : ("succeeded" as const) }
}

async function finishPayment(
  ctx: Ctx,
  order: Order,
  paymentId: Id<"payments">,
  status: "succeeded" | "failed",
) {
  const { db } = ctx
  const success = status === "succeeded"
  const tx = (await sales(ctx, paymentId)).find((t) => t.source === "wallet")
  if (tx) {
    const item = await db
      .query("walletHolds")
      .withIndex("by_paymentId", (q) => q.eq("paymentId", paymentId))
      .unique()
    check(
      order.customerId && item?.kind === "payment" && item.amountMinor === tx.amountMinor,
      "Payment hold mismatch",
    )
    await clearHold(ctx, await walletFor(ctx, order.customerId), item, success ? tx._id : undefined)
    await db.patch("orderTransactions", tx._id, { status, resolvedAt: Date.now() })
  }
  await db.patch("payments", paymentId, { status })
  if (success) {
    check(order.status === "open", "Order already cancelled")
    await paidBenefits(ctx, order)
    await notifyStaff(ctx, "order", order._id)
    for (const task of await tasks(ctx, order._id)) {
      check(task.status === "held", "Unexpected fulfillment status")
      await db.patch("fulfillmentOrders", task._id, { status: "open" })
    }
  }
}

type RefundLine = Pick<Doc<"refundLines">, "amountItemId" | "quantity" | "returnLineId"> & {
  amountMinor?: bigint
}
type Item = Doc<"orderAmountItems">
async function usedUnits({ db }: Ctx, item: Item, returnLineId?: Id<"returnLines">) {
  const history = await db
    .query("refundLines")
    .withIndex("by_amountItemId", (q) => q.eq("amountItemId", item._id))
    .collect()
  let usedQuantity = 0n,
    returned = 0n
  for (const line of history) {
    const refund = await db.get("refunds", line.refundId)
    check(refund, "Missing refund")
    if (refund.status === "void") continue
    usedQuantity += line.quantity ?? 0n
    if (line.returnLineId === returnLineId) returned += line.quantity ?? 0n
  }
  if (returnLineId) {
    const row = await db.get("returnLines", returnLineId)
    check(row, "Missing return line")
    const receipt = await db.get("returns", row.returnId)
    const shipment = await db.get("fulfillmentLines", row.fulfillmentLineId)
    const task =
      shipment && (await db.get("fulfillmentOrderLines", shipment.fulfillmentOrderLineId))
    check(
      receipt?.orderId === item.orderId &&
        receipt.status === "received" &&
        task?.orderLineId === item.orderLineId,
      "Return does not match this item",
    )
    return { usedQuantity, available: row.quantity - returned }
  }
  return { usedQuantity }
}

const remaining = (item: Item) => item.netMinor - item.refundedMinor - item.reservedMinor
async function reserve(ctx: Ctx, order: Order, line: RefundLine) {
  const item = await ctx.db.get("orderAmountItems", line.amountItemId)
  check(item && item.orderId === order._id, "Invalid order item")
  let amountMinor: bigint
  if (item.kind === "shipping") {
    check(
      line.quantity === undefined && !line.returnLineId && line.amountMinor !== undefined,
      "Specify a shipping amount",
    )
    amountMinor = line.amountMinor
  } else {
    check(
      item.orderLineId && line.quantity !== undefined && line.amountMinor === undefined,
      "Specify merchandise quantity",
    )
    const original = await ctx.db.get("orderLines", item.orderLineId)
    check(original && original.orderId === order._id, "Missing merchandise")
    const { usedQuantity, available } = await usedUnits(ctx, item, line.returnLineId)
    check(available === undefined || line.quantity <= available, "Return quantity exceeded")
    amountMinor = refundForQuantity(
      { ...item, quantity: original.quantity, usedQuantity },
      line.quantity,
    )
  }
  check(
    amountMinor > 0n && amountMinor <= remaining(item),
    "Refund exceeds item balance or is zero",
  )
  await ctx.db.patch("orderAmountItems", item._id, {
    reservedMinor: item.reservedMinor + amountMinor,
  })
  return { ...line, amountMinor }
}

const allocations = ({ db }: Ctx, id: Id<"refunds">) =>
  db
    .query("refundAllocations")
    .withIndex("by_refundId_sourceTransactionId", (q) => q.eq("refundId", id))
    .collect()
const payouts = ({ db }: Ctx, id: Id<"refundAllocations">) =>
  db
    .query("orderTransactions")
    .withIndex("by_refundAllocationId", (q) => q.eq("refundAllocationId", id))
    .collect()
async function settle(ctx: Ctx, refundId: Id<"refunds">, staffId?: Id<"staffMembers">) {
  const { db } = ctx
  for (const row of await allocations(ctx, refundId)) {
    if (!(await payouts(ctx, row._id)).some((tx) => tx.status === "succeeded"))
      return "pending" as const
  }
  await finalize(ctx, refundId, "settled", staffId)
  return "succeeded" as const
}

async function finalize(
  ctx: Ctx,
  refundId: Id<"refunds">,
  status: "settled" | "void",
  staffId?: Id<"staffMembers">,
) {
  const { db } = ctx
  const paid = status === "settled"
  const lines = await db
    .query("refundLines")
    .withIndex("by_refundId_amountItemId", (q) => q.eq("refundId", refundId))
    .collect()
  for (const line of lines) {
    const item = await db.get("orderAmountItems", line.amountItemId)
    check(item && item.reservedMinor >= line.amountMinor, "Missing reserved amount")
    await db.patch("orderAmountItems", item._id, {
      reservedMinor: item.reservedMinor - line.amountMinor,
      refundedMinor: item.refundedMinor + (paid ? line.amountMinor : 0n),
    })
  }
  await db.patch("refunds", refundId, { status })
  if (paid) {
    const refund = await db.get("refunds", refundId)
    check(refund, "Missing refund")
    await enqueueEvent(ctx, "refund.succeeded", refundId)
    await refundBenefits(ctx, refund.orderId)
  }
  const action = await db
    .query("serviceActions")
    .withIndex("by_refundId", (q) => q.eq("refundId", refundId))
    .unique()
  if (action) {
    await db.patch("serviceActions", action._id, {
      status: paid ? "succeeded" : "failed",
      errorCode: paid ? undefined : "REFUND_VOID",
      finishedAt: Date.now(),
    })
    const order = action.orderId ? await db.get("orders", action.orderId) : null
    await ctx.runMutation(components.auditlog.api.record, {
      source: staffId ? "admin" : "system",
      actor: staffId ? { type: "user", id: staffId } : { type: "system" },
      result: paid ? "success" : "failed",
      subjectId: action.customerId,
      requestId: action.requestKey,
      action: action.kind === "cancelOrder" ? "service.cancel" : "service.refund",
      summary: order?.number ?? refundId,
      targets: [
        { type: "service_action", id: action._id },
        { type: "refund", id: refundId },
        ...(order ? [{ type: "order", id: order._id }] : []),
        ...(action.customerId ? [{ type: "customer", id: action.customerId }] : []),
      ],
    })
  }
}

export async function voidRefund(ctx: Ctx, refundId: Id<"refunds">) {
  const member = await staff(ctx)
  const row = await ctx.db.get("refunds", refundId)
  check(row && row.status === "reserved", "Refund is not reserved")
  const order = await ctx.db.get("orders", row.orderId)
  check(order && order.status !== "cancelled", "Cancelled orders require a full refund")
  for (const line of await allocations(ctx, refundId)) {
    const history = await payouts(ctx, line._id)
    check(
      history.length && history.every((t) => t.status === "failed"),
      "Payments already issued or unresolved",
    )
  }
  await finalize(ctx, refundId, "void", member._id)
  await touch(ctx, order)
  return refundId
}

async function sourceBalance({ db }: Ctx, source?: Tx) {
  if (!source) return 0n
  const rows = await db
    .query("refundAllocations")
    .withIndex("by_sourceTransactionId", (q) => q.eq("sourceTransactionId", source._id))
    .collect()
  let available = source.amountMinor
  for (const row of rows) {
    const refund = await db.get("refunds", row.refundId)
    check(refund, "Missing refund")
    if (refund.status !== "void") available -= row.amountMinor
  }
  return available
}

async function payout(
  ctx: Ctx,
  order: Order,
  source: Tx,
  refundAllocationId: Id<"refundAllocations">,
  amountMinor: bigint,
  attempt = 1,
) {
  const { db } = ctx
  const internal = source.source === "wallet"
  const requestKey = "refund:" + refundAllocationId + ":" + attempt
  const transactionId = await db.insert("orderTransactions", {
    paymentId: source.paymentId,
    kind: "refund",
    source: source.source,
    refundAllocationId,
    amountMinor,
    requestKey,
    provider: source.provider,
    status: internal ? "succeeded" : "pending",
    resolvedAt: internal ? Date.now() : undefined,
  })
  if (internal) {
    check(order.customerId, "Missing wallet owner")
    await post(ctx, await walletFor(ctx, order.customerId), amountMinor, {
      kind: "refund",
      transactionId,
      sourceId: source._id,
    })
  } else {
    check(source.externalId, "Missing original transaction reference")
    await submit(ctx, {
      provider: source.provider,
      operationKey: requestKey,
      kind: "refund",
      originalExternalId: source.externalId,
      currency: order.currency,
      amountMinor,
    })
  }
  return transactionId
}

async function refund(
  ctx: Ctx,
  order: Order,
  requestKey: string,
  reason: string,
  lines: readonly RefundLine[],
  expected?: bigint,
) {
  const { db } = ctx
  const payment = (await attempts(ctx, order._id)).find((p) => p.status === "succeeded")
  check(payment && lines.length, "A paid order and refund lines are required")
  const transactions = (await sales(ctx, payment._id)).filter((t) => t.status === "succeeded")
  const wallet = transactions.find((t) => t.source === "wallet")
  const external = transactions.find((t) => t.source === "external")
  const existing = await db
    .query("refunds")
    .withIndex("by_orderId_requestKey", (q) =>
      q.eq("orderId", order._id).eq("requestKey", requestKey),
    )
    .unique()
  check(!existing, "Duplicate refund request")
  const refundId = await db.insert("refunds", {
    orderId: order._id,
    reason,
    requestKey,
    status: "reserved",
    totalMinor: 0n,
  })
  let totalMinor = 0n
  for (const line of lines) {
    const prepared = await reserve(ctx, order, line)
    totalMinor += prepared.amountMinor
    await db.insert("refundLines", { refundId, ...prepared })
  }
  check(expected === undefined || totalMinor === expected, "Cancellation amount mismatch")
  const { walletMinor, externalMinor } = allocateRefund(
    totalMinor,
    await sourceBalance(ctx, wallet),
    await sourceBalance(ctx, external),
  )
  await db.patch("refunds", refundId, { totalMinor })
  for (const [source, amountMinor] of [
    [wallet, walletMinor],
    [external, externalMinor],
  ] as const) {
    if (!amountMinor) continue
    check(source, "Missing original sale")
    const id = await db.insert("refundAllocations", {
      refundId,
      sourceTransactionId: source._id,
      amountMinor,
    })
    await payout(ctx, order, source, id, amountMinor)
  }
  await touch(ctx, order)
  return { refundId, status: await settle(ctx, refundId) }
}

export async function cancel(ctx: Ctx, order: Order, requestKey: string, reason: string) {
  const { db } = ctx
  check(order.status === "open" && requestKey.trim(), "Order cannot be cancelled")
  const payments = await attempts(ctx, order._id)
  const items = await db
    .query("orderAmountItems")
    .withIndex("by_orderId_key", (q) => q.eq("orderId", order._id))
    .collect()
  const jobs = await tasks(ctx, order._id)
  const reservations = new Map<string, Doc<"fulfillmentOrderLines">>()
  let fulfilledQuantity = 0n
  for (const job of jobs) {
    check(job.status === "held" || job.status === "open", "Order already shipped or cancelled")
    const lines = await db
      .query("fulfillmentOrderLines")
      .withIndex("by_fulfillmentOrderId_orderLineId", (q) => q.eq("fulfillmentOrderId", job._id))
      .collect()
    for (const line of lines) {
      fulfilledQuantity += line.fulfilledQuantity
      reservations.set(line._id, line)
    }
  }
  const plan = await runCancellation(
    {
      fulfilledQuantity,
      paymentPending: payments.some((p) => p.status === "pending"),
      paidMinor: payments.find((p) => p.status === "succeeded")?.totalMinor ?? 0n,
      allocatedMinor: items.reduce((sum, i) => sum + i.reservedMinor + i.refundedMinor, 0n),
      lines: [...reservations].map(([key, line]) => ({ key, quantity: line.quantity })),
    },
    cancellationSteps,
  )
  for (const release of plan.releases) {
    const line = reservations.get(release.key)
    check(line && line.quantity === release.quantity, "Invalid cancellation")
    const pending = line.backordered ?? 0n
    for (const claim of stockClaims(line)) {
      const stock = await db.get("inventoryLevels", claim.inventoryLevelId)
      const reserved = (line.quantity - pending) * claim.quantity
      check(
        stock && stock.committed >= reserved && (stock.backordered ?? 0n) >= pending,
        "Inventory commitment mismatch",
      )
      await db.patch("inventoryLevels", stock._id, {
        committed: stock.committed - reserved,
        backordered: (stock.backordered ?? 0n) - pending,
      })
    }
  }
  for (const job of jobs) await db.patch("fulfillmentOrders", job._id, { status: "cancelled" })
  await db.patch("orders", order._id, { status: "cancelled", revision: order.revision + 1n })
  await releaseBenefits(ctx, order)
  if (!plan.refundMinor) return { status: "succeeded" as const }
  const lines: RefundLine[] = []
  for (const item of items) {
    if (!remaining(item)) continue
    if (item.orderLineId) {
      const line = await db.get("orderLines", item.orderLineId)
      check(line, "Missing order line")
      lines.push({
        amountItemId: item._id,
        quantity: line.quantity - (await usedUnits(ctx, item)).usedQuantity,
      })
    } else lines.push({ amountItemId: item._id, amountMinor: remaining(item) })
  }
  return refund(ctx, order, requestKey, reason, lines, plan.refundMinor)
}

function terminal(row: Tx | Doc<"walletTopUps">, notice: Notice, currency: string) {
  check(
    notice.provider === row.provider &&
      notice.amountMinor === row.amountMinor &&
      notice.currency === currency,
    "Payment notice mismatch",
  )
  check(notice.status !== "succeeded" || notice.externalId?.trim(), "Missing payment reference")
  check(!row.externalId || row.externalId === notice.externalId, "Conflicting payment reference")
  if (row.status === "pending") return false
  check(
    row.status === notice.status && row.externalId === notice.externalId,
    "Conflicting payment result",
  )
  return true
}
async function checkReference({ db }: Ctx, { kind, provider, externalId, operationKey }: Notice) {
  if (!externalId) return
  // Charges share a provider reference namespace across wallet and order records.
  if (kind !== "refund") {
    const top = await db
      .query("walletTopUps")
      .withIndex("by_provider_externalId", (q) =>
        q.eq("provider", provider).eq("externalId", externalId),
      )
      .unique()
    check(
      !top || (kind === "topUp" && top.requestKey === operationKey),
      "Duplicate payment reference",
    )
  }
  const tx = await db
    .query("orderTransactions")
    .withIndex("by_provider_kind_externalId", (q) =>
      q
        .eq("provider", provider)
        .eq("kind", kind === "refund" ? "refund" : "sale")
        .eq("externalId", externalId),
    )
    .unique()
  check(!tx || (kind === tx.kind && tx.requestKey === operationKey), "Duplicate payment reference")
}

export async function lookupPending(ctx: Ctx, operationKey: string) {
  await staff(ctx)
  const { db } = ctx
  const top = await db
    .query("walletTopUps")
    .withIndex("by_requestKey", (q) => q.eq("requestKey", operationKey))
    .unique()
  const row =
    top ??
    (await db
      .query("orderTransactions")
      .withIndex("by_requestKey", (q) => q.eq("requestKey", operationKey))
      .unique())
  check(row && row.status === "pending", "Expected a pending operation")
  check(!("source" in row) || row.source === "external", "Expected an external transaction")
  check(row.provider !== "manual" && row.provider !== "internal", "Expected a payment gateway")
  const { provider, amountMinor } = row
  let currency: string
  if ("paymentId" in row) {
    const payment = await db.get("payments", row.paymentId)
    const order = payment && (await db.get("orders", payment.orderId))
    check(order, "Missing order")
    currency = order.currency
  } else {
    const wallet = await db.get("wallets", row.walletId)
    check(wallet, "Missing wallet")
    currency = wallet.currency
  }
  await submit(
    ctx,
    { operationKey, kind: "kind" in row ? row.kind : "topUp", provider, currency, amountMinor },
    true,
  )
}

export async function reconcile(ctx: Ctx, notice: Notice, staffId?: Id<"staffMembers">) {
  const { db } = ctx
  const { operationKey, kind, provider, status, externalId } = notice
  const result = { status, externalId, resolvedAt: status === "pending" ? undefined : Date.now() }
  check(
    externalId === undefined || (externalId && externalId.trim() === externalId),
    "Invalid payment reference",
  )
  if (kind === "topUp") {
    const top = await db
      .query("walletTopUps")
      .withIndex("by_requestKey", (q) => q.eq("requestKey", operationKey))
      .unique()
    check(top, "Unknown top-up")
    const wallet = await db.get("wallets", top.walletId)
    check(wallet, "Missing wallet")
    if (terminal(top, notice, wallet.currency)) return status
    await checkReference(ctx, notice)
    await db.patch("walletTopUps", top._id, result)
    if (status === "succeeded")
      await post(ctx, wallet, top.amountMinor, { kind: "topUp", topUpId: top._id })
    return status
  }
  const tx = await db
    .query("orderTransactions")
    .withIndex("by_requestKey", (q) => q.eq("requestKey", operationKey))
    .unique()
  check(tx && tx.kind === kind && tx.source === "external", "Unknown external transaction")
  const payment = await db.get("payments", tx.paymentId)
  const order = payment && (await db.get("orders", payment.orderId))
  check(order && payment, "Missing payment")
  if (terminal(tx, notice, order.currency)) return status
  await checkReference(ctx, notice)
  await db.patch("orderTransactions", tx._id, result)
  await touch(ctx, order)
  if (status === "pending") return status
  if (kind === "sale") {
    check(payment.status === "pending", "Payment already resolved")
    await finishPayment(ctx, order, payment._id, status)
    if (status === "failed" && order.expiresAt <= Date.now()) await expire(ctx, order._id)
  } else if (status === "succeeded") {
    const allocation =
      tx.refundAllocationId && (await db.get("refundAllocations", tx.refundAllocationId))
    const parent = allocation && (await db.get("refunds", allocation.refundId))
    check(parent && parent.status === "reserved" && parent.orderId === order._id, "Invalid refund")
    await settle(ctx, parent._id, staffId)
  }
  return status
}

export async function retry(ctx: Ctx, id: Id<"refundAllocations">) {
  await staff(ctx)
  const { db } = ctx
  const allocation = await db.get("refundAllocations", id)
  const parent = allocation && (await db.get("refunds", allocation.refundId))
  const order = parent && (await db.get("orders", parent.orderId))
  const source = allocation && (await db.get("orderTransactions", allocation.sourceTransactionId))
  check(
    order && allocation && parent.status === "reserved" && source?.source === "external",
    "Invalid refund",
  )
  const rows = await payouts(ctx, id)
  check(
    rows.length && rows.every((t) => t.status === "failed"),
    "Refund is unresolved or already succeeded",
  )
  await touch(ctx, order)
  return payout(ctx, order, source, id, allocation.amountMinor, rows.length + 1)
}

const releaseFunds = bindAction({
  code: "releaseFunds",
  version: "1",
  target: "customer",
  parse(raw) {
    check(
      raw && typeof raw === "object" && "holdId" in raw && typeof raw.holdId === "string",
      "Missing hold",
    )
    return { holdId: raw.holdId }
  },
  execute(_ctx, args, ports: Pick<Operations, "releaseFunds">) {
    return ports.releaseFunds(args.holdId)
  },
})
const refundOrder = bindAction({
  code: "refundOrder",
  version: "1",
  target: "order",
  parse(raw) {
    check(
      raw &&
        typeof raw === "object" &&
        "lines" in raw &&
        Array.isArray(raw.lines) &&
        raw.lines.length,
      "Missing refund lines",
    )
    return { lines: raw.lines as RefundLine[] }
  },
  execute(_ctx, args, ports: Pick<Operations, "refundOrder">) {
    return ports.refundOrder(args.lines)
  },
})
const { serviceAction } = defineRetailExtensions<Operations>({
  actions: [freezeFunds, releaseFunds, cancelOrder, refundOrder],
  gateways: [],
  tracking: [],
  calculators: [],
})
const codes = {
  freeze: "freezeFunds",
  release: "releaseFunds",
  cancel: "cancelOrder",
  refund: "refundOrder",
}
type ServiceArgs = {
  customerId?: Id<"customers">
  orderId?: Order["_id"]
  requestKey: string
  reason: string
  publicNote?: string
  amountMinor?: bigint
  holdId?: Id<"walletHolds">
  lines?: readonly RefundLine[]
}
export async function executeService(
  ctx: Ctx,
  kind: keyof typeof codes,
  args: ServiceArgs,
  replyId?: Id<"ticketReplies">,
) {
  const { db } = ctx
  const staffId = (await staff(ctx))._id
  const { orderId, requestKey, reason } = args
  const publicNote = args.publicNote?.trim() || undefined
  check(reason.trim() && requestKey.trim(), "Reason and request key are required")
  const action = serviceAction(codes[kind])
  const order = orderId ? await db.get("orders", orderId) : null
  const customerId = order?.customerId ?? args.customerId
  check(
    action.target === "order"
      ? order && (!args.customerId || args.customerId === order.customerId)
      : !orderId && customerId && (await db.get("customers", customerId)),
    "Invalid service target",
  )
  if (replyId) {
    const reply = await db.get("ticketReplies", replyId)
    const ticket = reply && (await db.get("supportTickets", reply.ticketId))
    check(
      ticket &&
        reply.staffId === staffId &&
        (orderId ? ticket.orderId === orderId : ticket.customerId === customerId),
      "Invalid ticket target",
    )
    check(!publicNote || reply.visibleToCustomer, "Internal replies cannot include a public note")
  }
  const context = { staffId, customerId, orderId, reason, publicNote, replyId, requestKey }
  const previous = await db
    .query("serviceActions")
    .withIndex("by_requestKey", (q) => q.eq("requestKey", requestKey))
    .unique()
  const actionVersion = previous?.actionVersion ?? action.version
  const raw =
    kind === "freeze"
      ? { amountMinor: args.amountMinor?.toString() }
      : kind === "release"
        ? { holdId: args.holdId }
        : kind === "refund"
          ? { lines: args.lines }
          : {}
  const requestDigest = digest({ ...context, kind: action.code, actionVersion, raw })
  if (previous) {
    check(previous.requestDigest === requestDigest, "Service request changed")
    return previous
  }
  const prepared = action.prepare(raw)
  const argsJson = JSON.stringify(prepared.args, (_, v) =>
    typeof v === "bigint" ? v.toString() : v,
  )
  const result = await prepared.run(context, {
    async freezeFunds(amountMinor) {
      check(kind === "freeze" && customerId && !order, "Expected a customer")
      return {
        status: "succeeded",
        holdId: await hold(ctx, await walletFor(ctx, customerId), amountMinor),
      }
    },
    async releaseFunds(id) {
      const item = await db.get("walletHolds", id as Id<"walletHolds">)
      check(
        kind === "release" && customerId && !order && item?.kind === "manual",
        "Invalid manual hold",
      )
      await clearHold(ctx, await walletFor(ctx, customerId), item)
      return { status: "succeeded", holdId: item._id }
    },
    async cancelOrder() {
      check(kind === "cancel" && order, "Expected an order")
      return cancel(ctx, order, requestKey, reason)
    },
    async refundOrder(lines) {
      check(kind === "refund" && order, "Expected an order")
      return refund(ctx, order, requestKey, reason, lines as readonly RefundLine[])
    },
  })
  const id = await db.insert("serviceActions", {
    ...context,
    kind: action.code,
    actionVersion,
    argsJson,
    requestDigest,
    status: result.status,
    holdId: result.holdId as Id<"walletHolds"> | undefined,
    refundId: result.refundId as Id<"refunds"> | undefined,
    finishedAt: result.status === "succeeded" ? Date.now() : undefined,
  })
  await ctx.runMutation(components.auditlog.api.record, {
    source: "admin",
    result: result.status === "succeeded" ? "success" : "processing",
    subjectId: customerId,
    actor: { type: "user", id: staffId },
    action: "service." + kind,
    summary: order?.number ?? customerId ?? id,
    requestId: requestKey,
    targets: [
      { type: "service_action", id },
      ...(orderId ? [{ type: "order", id: orderId }] : []),
      ...(customerId ? [{ type: "customer", id: customerId }] : []),
    ],
  })
  return (await db.get("serviceActions", id))!
}

export async function expire(ctx: Ctx, orderId: Order["_id"]) {
  const order = await ctx.db.get("orders", orderId)
  if (!order || order.status !== "open" || order.expiresAt > Date.now()) return
  const payments = await attempts(ctx, orderId)
  if (payments.some((p) => p.status === "succeeded")) return
  const pending = payments.find((p) => p.status === "pending")
  if (pending) {
    const tx = (await sales(ctx, pending._id)).find(
      (t) => t.source === "external" && t.status === "pending",
    )
    if (tx)
      await submit(
        ctx,
        {
          kind: "sale",
          operationKey: tx.requestKey,
          provider: tx.provider,
          amountMinor: tx.amountMinor,
          currency: order.currency,
        },
        true,
      )
    return
  }
  await cancel(ctx, order, "expiry:" + orderId, "Payment deadline passed")
}
