import assert from "node:assert/strict";
import type { Doc, TableName } from "../arcubase/_generated/dataModel.js";
import { createTestEnv, type Actor } from "./harness.js";

type Args = Record<string, unknown>;
type Detail = { qty: string; trackingCode?: string };
type Kind = "purchase" | "sales";
export const line = (skuId: string, qty: string, unitPrice = "1") => ({
  skuId,
  qty,
  unitPrice,
});
export const lot = (qty: string, trackingCode = "A") => ({ qty, trackingCode });
export const product = {
  name: "测试商品",
  kind: "stock",
  unit: "件",
  tracking: "none",
  specs: [],
};
export const unavailable = "记录不可用或无权访问";

export async function setup() {
  const env = createTestEnv();
  const { call, rows, component, snapshot } = env;
  await call("admin", "demo.seed", {});
  let seq = 0;
  const request = () => "req-" + ++seq;
  function one<T extends TableName>(
    table: T,
    fields: Partial<Record<keyof Doc<T>, unknown>>,
  ) {
    const matches = rows(table).filter((row) =>
      Object.entries(fields).every(
        ([key, value]) => Reflect.get(row, key) === value,
      ),
    );
    assert.equal(matches.length, 1, table + " " + JSON.stringify(fields));
    return matches[0];
  }
  const audits = (key: string) =>
    component("auditlog", "entries").filter((r) => r.requestId === key);
  const receipts = (key: string) =>
    component("idempotency", "idempotencyRecords").filter((r) => r.key === key);
  function member(name: string) {
    const row = component("organization", "members").find(
      (r) => r.identityKey === "demo|" + name,
    );
    assert.ok(row, name);
    return row._id;
  }
  function audited(key: string, before: number) {
    const entries = audits(key).slice(before);
    assert.ok(entries.length, "missing audit " + key);
    for (const e of entries) {
      assert.ok(e.createdAt && e.summary && e.action);
      assert.ok(
        component("auditlog", "targets").some(
          (t) => t.entryId === e._id && t.targetId && t.targetType,
        ),
      );
    }
  }
  async function ok(
    actor: Actor,
    op: string,
    args: Args = {},
    key = request(),
  ) {
    const before = audits(key).length;
    const readOnly = /\.(list|get|lookup|forForm)$/.test(op);
    const state = readOnly ? snapshot(false) : undefined;
    const result = await call(actor, op, { ...args, requestId: key });
    assert.equal(result?.ok, true, op + " " + JSON.stringify(result));
    assert.ok(result.data && typeof result.data === "object", op);
    if (state)
      assert.deepEqual(
        snapshot(false),
        state,
        op + " read changed business state",
      );
    else
      assert.ok(
        receipts(key).some((r) => r.status === "succeeded"),
        op + " missing receipt",
      );
    audited(key, before);
    const events = audits(key)
      .slice(before)
      .filter((e) => e.action === op.toLowerCase());
    assert.equal(events.length, 1, op);
    const outcome = (events[0].details as Args).outcome;
    if (readOnly) assert.equal(outcome, "read");
    else assert.ok(outcome === "succeeded" || outcome === "replayed", op);
    return result.data;
  }
  async function deny(
    actor: Actor,
    op: string,
    args: Args = {},
    key = request(),
  ) {
    const state = snapshot(false);
    const before = audits(key).length;
    const result = await call(actor, op, { ...args, requestId: key });
    assert.equal(result?.ok, false, op + " " + JSON.stringify(result));
    assert.deepEqual(Object.keys(result).sort(), [
      "code",
      "message",
      "ok",
      "requestId",
    ]);
    assert.equal(result.requestId, key);
    assert.match(result.code, /\S/);
    assert.match(result.message, /\S/);
    assert.deepEqual(
      snapshot(false),
      state,
      op + " rejection changed business state",
    );
    audited(key, before);
    const events = audits(key).slice(before);
    assert.equal(events.length, 1);
    assert.equal(events[0].action, op.toLowerCase());
    assert.equal((events[0].details as Args).outcome, result.code);
    return result;
  }
  async function list(
    actor: Actor,
    op: string,
    args: Args = {},
  ): Promise<Record<string, unknown>[]> {
    const result = await ok(actor, op, args);
    assert.ok(Array.isArray(result.rows));
    assert.equal(result.total, result.rows.length);
    return result.rows;
  }
  async function rollback(
    actor: Actor,
    op: string,
    args: Args,
    predicate: Parameters<typeof env.failAfter>[0],
  ) {
    const state = snapshot();
    env.failAfter(predicate);
    const key = request();
    await assert.rejects(
      call(actor, op, { ...args, requestId: key }),
      (error: unknown) => {
        while (error instanceof Error && error.cause) error = error.cause;
        return (
          error instanceof Error &&
          error.message.startsWith("Injected failure:")
        );
      },
    );
    assert.deepEqual(snapshot(), state);
    return ok(actor, op, args, key);
  }
  async function compete(actor: Actor, op: string, args: Args) {
    const keys = [request(), request()];
    const results = await Promise.all(
      keys.map((requestId) => call(actor, op, { ...args, requestId })),
    );
    assert.deepEqual(results.map((r) => r.ok).sort(), [false, true]);
    results.forEach((result, i) => {
      audited(keys[i], 0);
      assert.equal(receipts(keys[i]).length, result.ok ? 1 : 0);
      if (!result.ok) assert.equal(result.requestId, keys[i]);
    });
    return results.find((r) => r.ok).data;
  }
  return {
    ...env,
    one,
    member,
    request,
    audits,
    receipts,
    ok,
    deny,
    list,
    rollback,
    compete,
  };
}

export async function fixture() {
  const env = await setup();
  const { rows, one, ok, list } = env;
  const a = one("warehouses", { code: "A" })._id;
  const b = one("warehouses", { code: "B" })._id;
  const source = one("locations", { warehouseId: a })._id;
  const dest = one("locations", { warehouseId: b })._id;
  const supplier = one("locations", { kind: "supplier" })._id;
  const customer = one("locations", { kind: "customer" })._id;
  const adjustment = one("locations", { kind: "adjustment" })._id;
  const vendor = one("partners", { name: "远洲照明" })._id;
  const client = one("partners", { name: "松石设计事务所" })._id;
  const sku = (code: string): string => one("skus", { code })._id;
  const lamp = sku("LAMP-BK"),
    serial = sku("CTRL"),
    stand = sku("STAND"),
    bag = sku("BAG"),
    service = sku("INSTALL");
  const orderArgs = (
    kind: Kind,
    lines: ReturnType<typeof line>[],
    warehouseId: string = a,
  ) => ({
    partnerId: kind === "purchase" ? vendor : client,
    warehouseId,
    lines,
  });
  const orderVersion = (orderId: string) => ({
    orderId,
    expectedVersion: one("orders", { _id: orderId }).version,
  });
  function confirmArgs(kind: Kind, orderId: string) {
    return {
      ...orderVersion(orderId),
      ...(kind === "purchase"
        ? {
            settingsVersion: one("companySettings", { key: "default" }).version,
          }
        : {}),
    };
  }
  async function save(
    kind: Kind,
    lines: ReturnType<typeof line>[],
    actor: Actor = kind === "purchase" ? "buyer" : "sales",
    warehouseId: string = a,
  ) {
    const data = await ok(
      actor,
      kind + ".save",
      orderArgs(kind, lines, warehouseId),
    );
    const saved = one("orders", {
      _id: data.orderId,
      kind,
      no: data.no,
      status: kind === "purchase" ? "询价" : "报价",
    });
    assert.equal(saved.version, 1);
    assert.equal(
      rows("orderLines").filter((l) => l.orderId === saved._id).length,
      lines.length,
    );
    return data;
  }
  async function order(
    kind: Kind,
    lines: ReturnType<typeof line>[],
    actor: Actor = kind === "purchase" ? "buyer" : "sales",
    warehouseId: string = a,
  ) {
    const saved = await save(kind, lines, actor, warehouseId);
    const data = await ok(
      actor,
      kind + ".confirm",
      confirmArgs(kind, saved.orderId),
    );
    assert.equal(data.orderId, saved.orderId);
    one("orders", { _id: data.orderId, no: saved.no, status: data.status });
    if (data.status === "已确认" && lines.some((l) => l.skuId !== service)) {
      one("pickings", {
        _id: data.pickingId,
        orderId: data.orderId,
        relation: "首次",
      });
    } else assert.equal(data.pickingId, undefined);
    return data;
  }
  const approve = (orderId: string) =>
    ok("manager", "purchase.approve", orderVersion(orderId));
  const version = (pickingId: string) => ({
    pickingId,
    expectedVersion: one("pickings", { _id: pickingId }).version,
  });
  const reserve = (id: string) =>
    ok("warehouse", "operations.reserve", version(id));
  const moves = (id: string) =>
    rows("moves")
      .filter((m) => m.pickingId === id)
      .sort((x, y) => x.position - y.position);
  function balance(skuId: string, locationId: string, code?: string) {
    const trackingId = rows("trackingNumbers").find(
      (t) => t.skuId === skuId && t.code === code,
    )?._id;
    if (code && !trackingId) return;
    return rows("quants").find(
      (q) =>
        q.skuId === skuId &&
        q.locationId === locationId &&
        q.trackingId === trackingId,
    );
  }
  function postArgs(
    pickingId: string,
    actual: Detail[][],
    remainder?: "create" | "cancel",
  ) {
    const picking = one("pickings", { _id: pickingId });
    const balances = new Map<
      string,
      { skuId: string; trackingCode?: string; balanceVersion: number }
    >();
    const lines = moves(pickingId).map((m, i) => {
      const details = actual[i];
      if (picking.kind !== "收货" && m.skuId !== bag) {
        for (const d of details) {
          if (!Number(d.qty)) continue;
          const code = d.trackingCode?.trim();
          const current = balance(m.skuId, picking.fromId, code);
          balances.set(JSON.stringify([m.skuId, code]), {
            skuId: m.skuId,
            ...(code ? { trackingCode: code } : {}),
            balanceVersion: current?.balanceVersion ?? 0,
          });
        }
      }
      return { moveId: m._id, details };
    });
    return {
      ...version(pickingId),
      lines,
      ...(remainder ? { remainder } : {}),
      balances: [...balances.values()],
    };
  }
  async function post(
    id: string,
    actual: Detail[][],
    remainder?: "create" | "cancel",
  ) {
    const data = await ok(
      "warehouse",
      "operations.validate",
      postArgs(id, actual, remainder),
    );
    assert.equal(data.pickingId, id);
    one("pickings", { _id: id, status: "已完成" });
    if (remainder === "create")
      one("pickings", {
        _id: data.backorderId,
        parentId: id,
        relation: "欠单",
      });
    else assert.equal(data.backorderId, undefined);
    return data;
  }
  function returnArgs(id: string, qty: string, offset?: boolean) {
    const detailId = one("moveDetails", {
      moveId: moves(id)[0]._id,
      phase: "完成",
    })._id;
    return {
      ...version(id),
      detailId,
      qty,
      ...(offset === undefined ? {} : { offset }),
    };
  }
  async function reverse(
    id: string,
    qty: string,
    offset?: boolean,
  ): Promise<string> {
    const data = await ok(
      "warehouse",
      "returns.create",
      returnArgs(id, qty, offset),
    );
    one("pickings", { _id: data.pickingId, parentId: id, relation: "退货" });
    return data.pickingId;
  }
  const finishReturn = (id: string) =>
    ok("warehouse", "returns.validate", version(id));
  const transferArgs = (skuId: string, qty: string) => ({
    fromWarehouseId: a,
    toWarehouseId: b,
    skuId,
    qty,
  });
  async function transfer(skuId: string, qty: string): Promise<string> {
    return (
      await ok("warehouse", "operations.transfer", transferArgs(skuId, qty))
    ).pickingId;
  }
  function countArgs(
    skuId: string,
    actual: string,
    trackingCode?: string,
    warehouseId: string = a,
  ) {
    const current = balance(
      skuId,
      warehouseId === a ? source : dest,
      trackingCode,
    );
    return {
      warehouseId,
      skuId,
      actual,
      ...(trackingCode ? { trackingCode } : {}),
      base: current?.onHand ?? "0",
      balanceVersion: current?.balanceVersion ?? 0,
    };
  }
  const count = (
    skuId: string,
    actual: string,
    code?: string,
    wh: string = a,
  ) => ok("warehouse", "counts.apply", countArgs(skuId, actual, code, wh));
  async function stock(
    warehouseId: string,
    skuId: string,
    onHand: string,
    reserved: string,
    forecast: string,
  ) {
    const items = await list("sales", "stock.list", { warehouseId, skuId });
    assert.equal(items.length, 1);
    const row = items[0];
    assert.deepEqual(
      [
        row.warehouseId,
        row.skuId,
        row.onHand,
        row.reserved,
        row.available,
        row.forecast,
      ],
      [
        warehouseId,
        skuId,
        onHand,
        reserved,
        String(Number(onHand) - Number(reserved)),
        forecast,
      ],
    );
  }
  async function net(kind: Kind, orderId: string, qty: string, value: string) {
    one("orderLines", { orderId, qty, net: value });
    const data = await ok(
      kind === "purchase" ? "buyer" : "sales",
      kind + ".get",
      { orderId },
    );
    assert.equal(data.lines.length, 1);
    assert.deepEqual([data.lines[0].qty, data.lines[0].net], [qty, value]);
  }
  return {
    ...env,
    a,
    b,
    source,
    dest,
    supplier,
    customer,
    adjustment,
    lamp,
    serial,
    stand,
    bag,
    service,
    orderArgs,
    orderVersion,
    confirmArgs,
    save,
    order,
    approve,
    version,
    reserve,
    moves,
    balance,
    postArgs,
    post,
    returnArgs,
    reverse,
    finishReturn,
    transferArgs,
    transfer,
    countArgs,
    count,
    stock,
    net,
  };
}
