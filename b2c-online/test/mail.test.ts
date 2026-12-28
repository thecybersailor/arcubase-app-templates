import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { createTestEnv } from "./harness.js"

const configured = { MAIL_FROM: "merchant@example.org", RESEND_API_KEY: "mock" }

async function fixture(t: TestContext, settings: Record<string, string> = configured) {
  const requests: any[] = []
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)))
    return Response.json({ id: "accepted" })
  })
  const { db, call, failNext } = createTestEnv(settings)
  const staffId = await db.insert("staffMembers", {
    identity: "manager",
    role: "manager",
    active: true,
  })
  await db.insert("staffMembers", { identity: "packer", role: "fulfillment", active: true })
  const customerId = await db.insert("customers", { email: "account@example.org" })
  const ticketId = await db.insert("supportTickets", { customerId })
  const reply = { ticketId, body: "<test> & text", visibleToCustomer: true, staffId }
  const id = await db.insert("ticketReplies", reply)
  const orderId = await db.insert("orders", { email: "order@example.org", currency: "USD" })
  const fulfillmentOrderId = await db.insert("fulfillmentOrders", { orderId })
  const shipment = await db.insert("fulfillments", {
    fulfillmentOrderId,
    carrier: "Air",
    trackingNumber: "A123",
  })
  const refund = await db.insert("refunds", {
    orderId,
    status: "settled",
    totalMinor: 1205n,
    reason: "private",
  })
  const args = { target: { kind: "reply", id } }
  return { db, call, failNext, requests, args, reply, customerId, shipment, refund, orderId }
}

test("only managers can preview or send and only public staff replies qualify", async (t) => {
  const { db, call, args, requests, reply } = await fixture(t)
  const { confirmation } = await call("manager", "mail.preview", args)
  for (const actor of ["packer", "buyer", null]) {
    await assert.rejects(call(actor, "mail.preview", args), /Staff access denied|Sign in first/)
    await assert.rejects(
      call(actor, "mail.send", { ...args, confirmation }),
      /Staff access denied|Sign in first/,
    )
  }
  for (const record of [
    { ...reply, visibleToCustomer: false },
    { ...reply, staffId: undefined },
  ]) {
    const id = await db.insert("ticketReplies", record)
    const target = { kind: "reply", id }
    await assert.rejects(call("manager", "mail.preview", { target }), /public staff reply/)
    await assert.rejects(
      call("manager", "mail.send", { target, confirmation }),
      /public staff reply/,
    )
  }
  assert.equal(requests.length, 0)
})

test("missing sender configuration disables sending", async (t) => {
  const { call, args, requests } = await fixture(t, {})
  const preview = await call("manager", "mail.preview", args)
  assert.equal(preview.configured, false)
  await assert.rejects(
    call("manager", "mail.send", { ...args, confirmation: preview.confirmation }),
    /MAIL_FROM/,
  )
  assert.equal(requests.length, 0)
})

test("confirmation binds the reviewed recipient and text, escaping customer-facing HTML", async (t) => {
  const { call, db, args, requests, customerId } = await fixture(t)
  const { confirmation, to, body } = await call("manager", "mail.preview", args)
  assert.equal(to, "account@example.org")
  assert.equal(body, "<test> & text")
  assert.equal(requests.length, 0)
  assert.deepEqual(await call("manager", "mail.send", { ...args, confirmation }), {
    id: "accepted",
  })
  assert.deepEqual(requests[0].to, [to])
  assert.match(requests[0].html, /&lt;test&gt; &amp; text/)
  await db.patch("customers", customerId, { email: "changed@example.org" })
  await assert.rejects(call("manager", "mail.send", { ...args, confirmation }), /changed/)
  assert.equal(requests.length, 1)
})

test("shipment and settled refund emails use the order address and omit internal reasons", async (t) => {
  const { call, db, requests, shipment, refund } = await fixture(t)
  for (const [kind, id, pattern] of [
    ["shipment", shipment, /Air.*A123/s],
    ["refund", refund, /USD 12\.05/],
  ] as const) {
    const target = { kind, id }
    const { confirmation } = await call("manager", "mail.preview", { target })
    await call("manager", "mail.send", { target, confirmation })
    const message = requests.at(-1)
    assert.deepEqual(message.to, ["order@example.org"])
    assert.match(message.html, pattern)
    assert.doesNotMatch(message.html, /private/)
  }
  await db.patch("refunds", refund, { status: "reserved" })
  await assert.rejects(
    call("manager", "mail.preview", { target: { kind: "refund", id: refund } }),
    /settled/,
  )
  assert.equal(requests.length, 2)
})

test("an uncertain provider result is reported without retry", async (t) => {
  const { call, args } = await fixture(t)
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({}))
  const { confirmation } = await call("manager", "mail.preview", args)
  await assert.rejects(call("manager", "mail.send", { ...args, confirmation }), /acceptance/)
  await assert.rejects(call("manager", "mail.send", { ...args, confirmation }), /already used/)
  assert.equal(fetchMock.mock.callCount(), 1)
})

test("guest ticket replies follow the order and pickup does not qualify as shipping", async (t) => {
  const { db, call, requests, orderId, reply, args, shipment } = await fixture(t)
  await db.patch("supportTickets", reply.ticketId, { customerId: undefined, orderId })
  assert.equal((await call("manager", "mail.preview", args)).to, "order@example.org")
  const row = await db.get("fulfillments", shipment)
  await db.patch("fulfillmentOrders", String(row?.fulfillmentOrderId), { mode: "pickup" })
  await assert.rejects(
    call("manager", "mail.preview", { target: { kind: "shipment", id: shipment } }),
    /No waybill/,
  )
  assert.equal(requests.length, 0)
})

test("each preview authorizes one send and a fresh preview allows another", async (t) => {
  const { call, args, requests } = await fixture(t)
  const { confirmation } = await call("manager", "mail.preview", args)
  await call("manager", "mail.send", { ...args, confirmation })
  await assert.rejects(call("manager", "mail.send", { ...args, confirmation }), /already used/)
  assert.equal(requests.length, 1)
  const fresh = await call("manager", "mail.preview", args)
  assert.notEqual(fresh.confirmation, confirmation)
  await call("manager", "mail.send", { ...args, confirmation: fresh.confirmation })
  assert.equal(requests.length, 2)
})

test("changed content is rejected before consuming a confirmation", async (t) => {
  const { db, call, args, reply, requests } = await fixture(t)
  const { confirmation } = await call("manager", "mail.preview", args)
  await db.patch("ticketReplies", args.target.id, { body: "changed" })
  await assert.rejects(call("manager", "mail.send", { ...args, confirmation }), /changed/)
  assert.equal(requests.length, 0)
  await db.patch("ticketReplies", args.target.id, { body: reply.body })
  await call("manager", "mail.send", { ...args, confirmation })
  assert.equal(requests.length, 1)
})

test("a failed claim rolls back before any request to Resend", async (t) => {
  const { call, args, requests, failNext } = await fixture(t)
  const { confirmation } = await call("manager", "mail.preview", args)
  failNext("idempotency", "idempotencyRecords", "replace")
  await assert.rejects(call("manager", "mail.send", { ...args, confirmation }), /Injected failure/)
  assert.equal(requests.length, 0)
  await call("manager", "mail.send", { ...args, confirmation })
  assert.equal(requests.length, 1)
})
