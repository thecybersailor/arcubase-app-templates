import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { check } from "./core.js";
import { cmp, decimal } from "./decimal.js";
import { unavailable } from "./errors.js";
import { loadSku } from "./products.js";

export { unavailable };

export function nextVersion(value: number) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value === Number.MAX_SAFE_INTEGER
  ) {
    throw Error("库存或单据版本超出范围");
  }
  return value + 1;
}

export function matches(
  q: string | undefined,
  ...values: (string | undefined)[]
) {
  const text = q?.trim().toLowerCase();
  return !text || values.some((value) => value?.toLowerCase().includes(text));
}

export function created(
  a: { _creationTime: number; _id: string },
  b: typeof a,
) {
  return (
    a._creationTime - b._creationTime ||
    (a._id < b._id ? -1 : a._id > b._id ? 1 : 0)
  );
}

export async function warehouses(ctx: MutationCtx) {
  const rows = await ctx.db.query("warehouses").withIndex("by_code").collect();
  return rows.map(({ _id, name, code }) => ({ warehouseId: _id, name, code }));
}

export async function location(
  ctx: MutationCtx,
  kind: Doc<"locations">["kind"],
  warehouseId?: Id<"warehouses">,
) {
  check((kind === "internal") === !!warehouseId, unavailable);
  if (warehouseId)
    check(await ctx.db.get("warehouses", warehouseId), unavailable);
  const row = await ctx.db
    .query("locations")
    .withIndex("by_kind_warehouse", (q) =>
      q.eq("kind", kind).eq("warehouseId", warehouseId),
    )
    .unique();
  check(row, unavailable);
  return row;
}

export const product = loadSku;

export type Product = Awaited<ReturnType<typeof product>>;

export function demand(item: Product, value: string) {
  const qty = decimal(value);
  check(cmp(qty, "0") > 0, "需求量必须大于零");
  check(
    item.tracking !== "serial" || !qty.includes("."),
    "序列号商品的需求量必须是整数",
  );
  return qty;
}

export function normalizeCode(item: Product, raw?: string) {
  const code = raw?.trim();
  if (item.tracking === "none") {
    check(!code, "不追踪的商品不能填写追踪号");
    return undefined;
  }
  check(
    code,
    item.name + (item.tracking === "lot" ? " 请填写批号" : " 请填写序列号"),
  );
  return code;
}

export async function tracking(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  trackingId?: Id<"trackingNumbers">,
) {
  if (!trackingId) return {};
  const number = await ctx.db.get("trackingNumbers", trackingId);
  check(number && number.skuId === skuId, unavailable);
  return { trackingId, trackingCode: number.code };
}

export async function findNumber(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  code?: string,
) {
  if (!code) return undefined;
  return (
    await ctx.db
      .query("trackingNumbers")
      .withIndex("by_sku_code", (q) => q.eq("skuId", skuId).eq("code", code))
      .unique()
  )?._id;
}

export async function ensureNumber(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  code?: string,
) {
  if (!code) return undefined;
  return (
    (await findNumber(ctx, skuId, code)) ??
    (await ctx.db.insert("trackingNumbers", { skuId, code }))
  );
}

export async function quant(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  locationId: Id<"locations">,
  trackingId?: Id<"trackingNumbers">,
) {
  return ctx.db
    .query("quants")
    .withIndex("by_key", (q) =>
      q
        .eq("skuId", skuId)
        .eq("locationId", locationId)
        .eq("trackingId", trackingId),
    )
    .unique();
}

export async function sourceQuants(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  locationId: Id<"locations">,
) {
  const rows = await ctx.db
    .query("quants")
    .withIndex("by_key", (q) =>
      q.eq("skuId", skuId).eq("locationId", locationId),
    )
    .collect();
  return rows.sort(created);
}

export async function checkSerial(
  ctx: MutationCtx,
  skuId: Id<"skus">,
  trackingId: Id<"trackingNumbers"> | undefined,
  source?: Id<"locations">,
) {
  const rows = trackingId
    ? await ctx.db
        .query("quants")
        .withIndex("by_serial", (q) =>
          q.eq("skuId", skuId).eq("trackingId", trackingId),
        )
        .collect()
    : [];
  let found = false;
  for (const row of rows) {
    if (!cmp(row.onHand, "0")) continue;
    const place = await ctx.db.get("locations", row.locationId);
    check(place, unavailable);
    if (place.kind !== "internal") continue;
    check(
      !found && place._id === source && cmp(row.onHand, "1") === 0,
      source ? "请核对序列号所在仓库和在库数量" : "序列号已在库，不能重复入库",
    );
    found = true;
  }
  check(!source || found, "序列号不在来源仓，请核对现货");
}

export function moves(ctx: MutationCtx, pickingId: Id<"pickings">) {
  return ctx.db
    .query("moves")
    .withIndex("by_picking_pos", (q) => q.eq("pickingId", pickingId))
    .collect();
}

export function details(
  ctx: MutationCtx,
  moveId: Id<"moves">,
  phase: Doc<"moveDetails">["phase"],
) {
  return ctx.db
    .query("moveDetails")
    .withIndex("by_move", (q) => q.eq("moveId", moveId).eq("phase", phase))
    .collect();
}

export function checkDetail(move: Doc<"moves">, detail: Doc<"moveDetails">) {
  check(
    detail.moveId === move._id &&
      detail.skuId === move.skuId &&
      detail.fromId === move.fromId &&
      detail.toId === move.toId &&
      cmp(detail.qty, "0") > 0,
    unavailable,
  );
}
