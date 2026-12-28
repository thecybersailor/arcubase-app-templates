import assert from "node:assert/strict"
import test from "node:test"
import { createTestEnv } from "./harness.js"

async function fixture() {
  const env = createTestEnv()
  await env.call("admin", "admin.initialize", {
    identity: "manager",
    name: "Shop",
    currency: "USD",
  })
  await env.call("manager", "admin.setStaff", {
    identity: "picker",
    role: "fulfillment",
    active: true,
  })
  const task = await env.db.insert("fulfillmentOrders", { status: "closed" })
  const add = (trackingNumber: string, trackingProvider = "parcel", trackingState = "active") =>
    env.db.insert("fulfillments", {
      fulfillmentOrderId: task,
      carrier: "Post",
      trackingNumber,
      trackingProvider,
      trackingState,
      shippedAt: 1,
    })
  const enqueue = () => env.call("picker", "tracking.enqueueBatch")
  const jobs = () => env.component("workers", "workpoolJobs")
  return { ...env, task, add, enqueue, jobs }
}

test("staff can queue each visible automatic shipment once", async () => {
  const { add, call, db, task, enqueue, jobs } = await fixture()
  await add("M", "manual")
  await add("S", "parcel", "stopped")
  await assert.rejects(call("buyer", "tracking.enqueueBatch"), /Staff access denied/)
  assert.equal(await enqueue(), 0)
  const ids = [await add("A"), await add("B")]
  await db.patch("fulfillmentOrders", task, { status: "cancelled" })
  assert.equal(await enqueue(), 0)
  await db.patch("fulfillmentOrders", task, { status: "closed" })
  assert.equal(await enqueue(), 2)
  assert.equal(await enqueue(), 0)
  assert.deepEqual(
    jobs().map((j) => [j.dedupKey, j.partitionKey]),
    ids.map((id) => [id, id]),
  )
})

test("provider failure backs off and archives until a visible shipment is explicitly retried", async (t) => {
  const { add, call, callInternal, db, task, enqueue, jobs } = await fixture()
  const fulfillmentId = await add("A")
  await enqueue()
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() })
  for (let attempt = 1; attempt <= 3; attempt++) {
    t.mock.timers.setTime(Number(jobs()[0].dueAt))
    await callInternal("tracking.work")
    const [job] = jobs()
    assert.equal(job.attempt, attempt)
    assert.equal(job.status, attempt === 3 ? "archived" : "pending")
    if (attempt < 3) assert.ok(Number(job.dueAt) > Date.now())
  }
  assert.equal(await enqueue(), 0)
  const retry = () => call("picker", "tracking.retry", { fulfillmentId })
  await db.patch("fulfillmentOrders", task, { status: "cancelled" })
  await assert.rejects(retry(), /unavailable/)
  await db.patch("fulfillmentOrders", task, { status: "closed" })
  await retry()
  assert.equal(jobs().length, 1)
  assert.equal(jobs()[0].attempt, 0)
  await db.patch("fulfillments", fulfillmentId, { trackingState: "stopped" })
  await callInternal("tracking.work")
  assert.equal(jobs()[0].status, "completed")
})

test("only the current lease can write events and delivered shipments stop tracking", async () => {
  const { add, callInternal, rows, jobs, enqueue } = await fixture()
  await add("A")
  await enqueue()
  const { jobId, leaseToken } = await callInternal("tracking.claim")
  const event = {
    eventKey: "delivered",
    occurredAt: 10,
    description: "Delivered",
    status: "delivered",
  }
  const finish = (leaseToken: string) =>
    callInternal("tracking.finish", { jobId, leaseToken, events: [event, event] })
  await assert.rejects(finish("invalid"))
  assert.equal(rows("trackingEvents").length, 0)
  await finish(leaseToken)
  assert.equal(rows("trackingEvents").length, 1)
  assert.equal(rows("fulfillments")[0].trackingState, "stopped")
  assert.equal(jobs()[0].status, "completed")
})

test("staff snapshots show only visible jobs and omit internal workpool data", async () => {
  const { add, call, db, task, enqueue } = await fixture()
  const snapshot = async () => (await call("picker", "admin.snapshot")).trackingQueue
  assert.deepEqual(await snapshot(), { manual: true, available: 0, queued: [] })
  const fulfillmentId = await add("A")
  await enqueue()
  const { queued } = await snapshot()
  assert.equal(queued.length, 1)
  assert.deepEqual(queued[0], {
    fulfillmentId,
    trackingNumber: "A",
    status: "pending",
    attempt: 0,
    dueAt: queued[0].dueAt,
  })
  await db.patch("fulfillmentOrders", task, { status: "cancelled" })
  assert.equal((await snapshot()).queued.length, 0)
})

test("failed jobs wake at the workpool deadline and immediately drain other shipments", async (t) => {
  const { add, callInternal, jobs, enqueue, invokeComponent } = await fixture()
  await add("A")
  await add("B")
  await enqueue()
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() })
  const { jobId, leaseToken } = await callInternal("tracking.claim")
  const { finish } = await import("../arcubase/tracking.js")
  const delays: number[] = []
  const scheduler = {
    async runAfter(delay: number) {
      delays.push(delay)
    },
  }
  await finish.invokeMutation(() => ({ runMutation: invokeComponent, scheduler }), {
    jobId,
    leaseToken,
  })
  const failed = jobs().find((item) => item._id === jobId)
  assert.ok(failed)
  const delay = Number(failed.dueAt) - Date.now()
  assert.ok(delay > 0)
  assert.deepEqual(delays, [delay, 0])
  const next = await callInternal("tracking.claim")
  assert.notEqual(next.jobId, jobId)
})
