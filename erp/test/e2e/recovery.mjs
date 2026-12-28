import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import axios from "axios";
import { createServiceClient } from "@arcubase-packages/auth-service-ts";
import { ArcubaseHttpClient } from "arcubase/browser";
import { api } from "../../arcubase/_generated/api.ts";

let stage = "检查 ERP_URL、ERP_PASSWORD 和 Arcubase Local 开发实例";

function localUrl() {
  const path = new URL("../../.arcubase/local/dev.json", import.meta.url);
  const { url } = JSON.parse(readFileSync(path, "utf8"));
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  if (process.env.ERP_BACKEND)
    assert.equal(process.env.ERP_BACKEND.replace(/\/$/, ""), url);
  return url;
}

async function login(url, origin, username, permission) {
  const headers = axios.defaults.headers.common;
  const previous = headers.Origin;
  let client;
  try {
    headers.Origin = origin;
    client = createServiceClient({
      issuer: url + "/local-auth",
      clientId: "local",
    });
  } finally {
    if (previous === undefined) delete headers.Origin;
    else headers.Origin = previous;
  }
  const session = await client.signIn(username, process.env.ERP_PASSWORD);
  assert.equal(session.user?.username, username);
  const auth = await client.fetchToken({ forceRefreshToken: false });
  assert.ok(auth);
  const http = new ArcubaseHttpClient(url, { auth });
  const me = await http.query(api.session.me, {});
  assert.equal(me.status, "active");
  assert.ok(me.permissions.includes(permission));
  return {
    http,
    memberId: me.member._id,
    withFetch: (send) => new ArcubaseHttpClient(url, { auth, fetch: send }),
  };
}

function send(http, operation, input) {
  const [module, method] = operation.split(".");
  return http.mutation(api[module][method], input);
}

async function ok(http, operation, args) {
  const result = await send(http, operation, {
    requestId: randomUUID(),
    ...args,
  });
  assert.equal(result.ok, true, operation);
  assert.ok(result.data);
  return result.data;
}

async function lookup(http, operation, input) {
  const targetId = input.orderId ?? input.pickingId;
  const args = {
    operation,
    requestId: input.requestId,
    ...(targetId ? { targetId } : {}),
  };
  for (let attempt = 0; attempt < 10; attempt++) {
    const receipt = await ok(http, "requests.lookup", args);
    if (receipt.status !== "processing") return receipt;
    await delay(150);
  }
  assert.fail("回执仍在处理中");
}

async function race(clients, operation, args, second = args) {
  const inputs = [args, second].map((value) => ({
    ...value,
    requestId: randomUUID(),
  }));
  const results = await Promise.all(
    inputs.map((input, i) => send(clients[i], operation, input)),
  );
  assert.deepEqual(results.map((r) => r.ok).sort(), [false, true]);
  for (const [i, result] of results.entries()) {
    const receipt = await lookup(clients[1 - i], operation, inputs[i]);
    if (result.ok)
      assert.deepEqual(receipt, { status: "succeeded", result: result.data });
    else {
      assert.equal(result.code, "CONFLICT");
      assert.equal(result.requestId, inputs[i].requestId);
      assert.deepEqual(receipt, { status: "not_found" });
    }
  }
  const index = results.findIndex((r) => r.ok);
  const winner = results[index].data;
  assert.deepEqual(
    await ok(clients[1 - index], operation, inputs[index]),
    winner,
  );
  return winner;
}

async function lostReceipt(session, observer, job) {
  const operation = "operations.validate";
  const input = {
    requestId: randomUUID(),
    pickingId: job.pickingId,
    expectedVersion: job.version,
    lines: [{ moveId: job.lines[0].moveId, details: [{ qty: "10" }] }],
    balances: [],
  };
  assert.deepEqual(await lookup(observer, operation, input), {
    status: "not_found",
  });
  let dropped = 0;
  const interrupted = session.withFetch(async (url, init) => {
    const response = await fetch(url, init);
    if (response.status !== 200) return response;
    await response.arrayBuffer();
    dropped++;
    throw new TypeError("Simulated loss after receiving the mutation response");
  });
  await assert.rejects(send(interrupted, operation, input));
  assert.equal(dropped, 1);
  const receipt = await lookup(observer, operation, input);
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.pickingId, job.pickingId);
  assert.equal(receipt.result.status, "已完成");
  assert.deepEqual(await ok(observer, operation, input), receipt.result);
  const changed = await send(observer, operation, {
    ...input,
    lines: [{ moveId: job.lines[0].moveId, details: [{ qty: "9" }] }],
    remainder: "cancel",
  });
  assert.equal(changed.ok, false);
  assert.equal(changed.code, "CONFLICT");
  assert.equal(changed.requestId, input.requestId);
  assert.deepEqual(await lookup(observer, operation, input), receipt);
}

async function main() {
  const url = localUrl();
  const frontend = URL.parse(process.env.ERP_URL);
  assert.ok(
    frontend &&
      ["http:", "https:"].includes(frontend.protocol) &&
      !frontend.username &&
      !frontend.password &&
      process.env.ERP_PASSWORD,
  );
  stage = "应用成员登录和权限核对";
  const sessions = await Promise.all(
    [
      ["warehouse", "product.create"],
      ["warehouse", "operations.execute"],
      ["manager", "purchase.approve"],
      ["manager", "purchase.approve"],
      ["buyer", "purchase.write"],
      ["sales", "sales.write"],
    ].map(([name, permission]) =>
      login(url, frontend.origin, name, permission),
    ),
  );
  const [first, second, manager, peer] = sessions;
  assert.equal(first.memberId, second.memberId);
  assert.equal(manager.memberId, peer.memberId);
  assert.equal(new Set(sessions.map((s) => s.memberId)).size, 4);
  const [w, w2, m, m2, buyer, sales] = sessions.map((s) => s.http);
  const warehouse = [w, w2];
  const getJob = (pickingId, client = w) =>
    ok(client, "operations.get", { pickingId });
  const purchase = (orderId) => ok(m, "purchase.get", { orderId });
  const ledger = async (skuId) => (await ok(w, "ledger.list", { skuId })).rows;
  stage = "定位样例仓库与往来方";
  const vendors = await ok(buyer, "options.forForm", { kind: "采购" });
  const customers = await ok(sales, "options.forForm", { kind: "销售" });
  const warehouseId = vendors.warehouses.find(
    (r) => r.code === "A",
  )?.warehouseId;
  const vendor = vendors.partners.find((r) => r.name === "远洲照明")?.partnerId;
  const customer = customers.partners.find(
    (r) => r.name === "松石设计事务所",
  )?.partnerId;
  assert.ok(
    warehouseId &&
      vendor &&
      customer &&
      customers.warehouses.some((r) => r.warehouseId === warehouseId),
  );
  assert.equal(localUrl(), url);
  stage = "独立商品建档";
  const name = "恢复验证-" + randomUUID();
  const created = await ok(w, "products.create", {
    name,
    kind: "stock",
    tracking: "none",
    unit: "件",
    specs: ["履约", "盘点"],
  });
  assert.equal(new Set(created.skuIds).size, 2);
  const template = await ok(w, "products.get", {
    templateId: created.templateId,
  });
  assert.equal(template.name, name);
  const skuId = template.skus.find((s) => s.spec === "履约")?.skuId;
  const inventory = template.skus.find((s) => s.spec === "盘点");
  assert.ok(skuId && inventory?.skuId && skuId !== inventory.skuId);
  assert.deepEqual(new Set(created.skuIds), new Set([skuId, inventory.skuId]));
  async function stock(id, amount, reserved) {
    const { rows } = await ok(w, "stock.list", { warehouseId, skuId: id });
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.deepEqual(
      [row.skuId, row.onHand, row.reserved, row.available],
      [id, amount, reserved, String(Number(amount) - Number(reserved))],
    );
    return row;
  }
  await stock(skuId, "0", "0");
  await stock(inventory.skuId, "0", "0");

  stage = "并发采购审批";
  const po = await ok(buyer, "purchase.save", {
    partnerId: vendor,
    warehouseId,
    lines: [{ skuId, qty: "10", unitPrice: "600" }],
  });
  const info = await purchase(po.orderId);
  const pending = await ok(buyer, "purchase.confirm", {
    orderId: po.orderId,
    expectedVersion: info.version,
    settingsVersion: info.settingsVersion,
  });
  assert.equal(pending.status, "待审批");
  const review = await purchase(po.orderId);
  assert.ok(review.canApprove);
  assert.equal(review.pickings.length, 0);
  stage = "越权直调与岗位数据隔离";
  for (const [client, operation, args] of [
    [
      buyer,
      "purchase.approve",
      { orderId: po.orderId, expectedVersion: review.version },
    ],
    [sales, "purchase.get", { orderId: po.orderId }],
    [w, "purchase.get", { orderId: po.orderId }],
    [buyer, "ledger.list", {}],
    [
      buyer,
      "requests.lookup",
      { operation: "purchase.confirm", targetId: "invalid" },
    ],
  ]) {
    const requestId = randomUUID();
    assert.deepEqual(await send(client, operation, { requestId, ...args }), {
      ok: false,
      code: "UNAVAILABLE",
      message: "记录不可用或无权访问",
      requestId,
    });
  }
  stage = "并发审批";
  const approved = await race([m, m2], "purchase.approve", {
    orderId: po.orderId,
    expectedVersion: review.version,
  });
  const ordered = await purchase(po.orderId);
  assert.equal(ordered.status, "已确认");
  assert.equal(ordered.canApprove, false);
  assert.deepEqual(
    ordered.pickings.map((p) => p.pickingId),
    [approved.pickingId],
  );
  console.log("通过：并发审批仅派一张收货单");

  stage = "两张缺货销售单";
  const jobs = [];
  for (let i = 0; i < 2; i++) {
    const quote = await ok(sales, "sales.save", {
      partnerId: customer,
      warehouseId,
      lines: [{ skuId, qty: "10", unitPrice: "1" }],
    });
    const sale = await ok(sales, "sales.confirm", {
      orderId: quote.orderId,
      expectedVersion: quote.version,
    });
    assert.equal(sale.pickingStatus, "等待");
    jobs.push(sale);
  }
  stage = "收货响应丢失、跨会话核对、同键重放和异参拒绝";
  const incoming = await getJob(approved.pickingId);
  assert.doesNotMatch(JSON.stringify(incoming), /unitPrice|amount|threshold/i);
  assert.equal(incoming.lines[0].skuId, skuId);
  await lostReceipt(first, w2, incoming);
  await stock(skuId, "10", "0");
  assert.equal((await purchase(po.orderId)).lines[0].net, "10");
  const received = await ledger(skuId);
  assert.deepEqual(
    received.map((d) => [d.pickingId, d.qty]),
    [[incoming.pickingId, "10"]],
  );
  console.log("通过：丢失收货响应后先查回执，重放只记一笔");

  stage = "两张发货单并发争用同一批现货";
  const requests = await Promise.all(
    jobs.map(async (sale, i) => {
      const job = await getJob(sale.pickingId, warehouse[i]);
      return {
        pickingId: job.pickingId,
        expectedVersion: job.version,
        requestId: randomUUID(),
      };
    }),
  );
  const reservations = await Promise.all(
    requests.map((args, i) => ok(warehouse[i], "operations.reserve", args)),
  );
  for (const [i, input] of requests.entries()) {
    assert.deepEqual(
      await lookup(warehouse[1 - i], "operations.reserve", input),
      { status: "succeeded", result: reservations[i] },
    );
  }
  const loaded = await Promise.all(
    jobs.map((sale, i) => getJob(sale.pickingId, warehouse[i])),
  );
  assert.deepEqual(loaded.map((j) => j.lines[0].reserved).sort(), ["0", "10"]);
  const winner = loaded.findIndex((j) => j.status === "就绪");
  assert.ok(winner >= 0);
  const out = loaded[winner];
  assert.equal(out.lines[0].reserved, "10");
  assert.equal(loaded[1 - winner].status, "等待");
  await stock(skuId, "10", "10");
  const balance = out.balances.find((row) => row.skuId === skuId);
  assert.equal(balance.onHand, "10");
  assert.equal((await ledger(skuId)).length, 1);

  stage = "并发验证同一笔发货";
  const pickingId = out.pickingId;
  await race(warehouse, "operations.validate", {
    pickingId,
    expectedVersion: out.version,
    lines: [{ moveId: out.lines[0].moveId, details: [{ qty: "10" }] }],
    balances: [{ skuId, balanceVersion: balance.balanceVersion }],
  });
  await stock(skuId, "0", "0");
  const shipped = await getJob(pickingId);
  assert.equal(shipped.status, "已完成");
  const detail = shipped.lines[0].details[0];
  assert.equal(detail.returnable, "10");
  const orderId = jobs[winner].orderId;
  const saleNet = async () =>
    (await ok(sales, "sales.get", { orderId })).lines[0].net;
  assert.equal(await saleNet(), "10");
  console.log("通过：并发预占不超现货，同单并发验证只发一次");

  stage = "并发退货额度和反向单验证";
  const reverse = await race(warehouse, "returns.create", {
    pickingId,
    expectedVersion: shipped.version,
    detailId: detail.detailId,
    qty: "6",
  });
  const parent = await getJob(pickingId);
  assert.deepEqual(
    parent.children.map((p) => p.pickingId),
    [reverse.pickingId],
  );
  assert.equal(parent.lines[0].details[0].returnable, "4");
  await stock(skuId, "0", "0");
  assert.equal(await saleNet(), "10");
  const excess = await send(w, "returns.create", {
    requestId: randomUUID(),
    pickingId,
    expectedVersion: parent.version,
    detailId: detail.detailId,
    qty: "6",
  });
  assert.equal(excess.ok, false);
  assert.equal(excess.code, "INVALID");
  await race(warehouse, "returns.validate", {
    pickingId: reverse.pickingId,
    expectedVersion: reverse.version,
  });
  assert.equal(await saleNet(), "4");
  await stock(skuId, "6", "0");
  const history = await ledger(skuId);
  assert.equal(history.length, 3);
  assert.equal(new Set(history.map((d) => d.detailId)).size, 3);
  const dispatch = history.find((d) => d.pickingId === pickingId);
  const returned = history.find((d) => d.pickingId === reverse.pickingId);
  assert.equal(dispatch.detailId, detail.detailId);
  assert.equal(dispatch.qty, "10");
  assert.deepEqual(
    [returned.fromId, returned.toId, returned.qty],
    [dispatch.toId, dispatch.fromId, "6"],
  );
  assert.equal((await getJob(pickingId)).lines[0].details[0].returnable, "4");
  console.log("通过：并发退货仅占用六件额度，反向单只记一笔");

  stage = "相同盘点底数并发提交";
  const counts = await Promise.all(
    warehouse.map(async (client) => {
      const { rows } = await ok(client, "counts.list", {
        warehouseId,
        q: inventory.code,
      });
      const row = rows.find((r) => r.skuId === inventory.skuId);
      assert.equal(row.base, "0");
      return {
        warehouseId,
        skuId: row.skuId,
        base: row.base,
        balanceVersion: row.balanceVersion,
      };
    }),
  );
  assert.deepEqual(counts[0], counts[1]);
  const applied = await race(
    warehouse,
    "counts.apply",
    { ...counts[0], actual: "2" },
    { ...counts[1], actual: "3" },
  );
  assert.ok(["2", "3"].includes(applied.onHand));
  await stock(inventory.skuId, applied.onHand, "0");
  const final = await ok(w, "counts.list", { warehouseId, q: inventory.code });
  assert.equal(final.rows.length, 1);
  assert.ok(final.rows[0].balanceVersion > counts[0].balanceVersion);
  const adjustments = await ledger(inventory.skuId);
  assert.equal(adjustments.length, 1);
  assert.ok(applied.adjustmentId);
  assert.equal(adjustments[0].adjustmentId, applied.adjustmentId);
  assert.equal(adjustments[0].qty, applied.onHand);
  assert.ok(!adjustments[0].pickingId);
  console.log("通过：同底数盘点仅一笔调整生效");
  stage = "多规格库存列表及订阅修订号";
  const revision = () => w.query(api.session.watch, { view: "stock" });
  const before = await revision();
  const batchName = "多规格-" + randomUUID();
  const batch = await ok(w, "products.create", {
    name: batchName,
    kind: "stock",
    tracking: "none",
    unit: "件",
    specs: Array.from({ length: 32 }, (_, index) => `规格${index + 1}`),
  });
  assert.notEqual(await revision(), before);
  const balances = await ok(w, "stock.list", { warehouseId, q: batchName });
  assert.equal(balances.rows.length, 32);
  assert.deepEqual(
    new Set(balances.rows.map((row) => row.skuId)),
    new Set(batch.skuIds),
  );
  console.log("通过：32 个新增 SKU 均在库存列表内，订阅修订号已变化");
}

try {
  await main();
} catch (error) {
  const line = error?.stack?.match(/recovery\.mjs:(\d+):\d+/)?.[1];
  console.error(
    "恢复验证失败，阶段为" + stage + (line ? "，脚本行 " + line : ""),
  );
  process.exitCode = 1;
}
