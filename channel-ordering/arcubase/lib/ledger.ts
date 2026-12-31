import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import { add, cmp, decimal, sub } from "./decimal.js";
import { check } from "./errors.js";
import { nextNo } from "./sequences.js";

export async function getBalance(
  ctx: QueryCtx | MutationCtx,
  locationId: Id<"locations">,
  skuId: Id<"skus">,
) {
  const row = await ctx.db
    .query("balances")
    .withIndex("by_loc_sku", (q) =>
      q.eq("locationId", locationId).eq("skuId", skuId),
    )
    .unique();
  const onHand = row?.onHand ?? "0";
  const reserved = row?.reserved ?? "0";
  const available = sub(onHand, reserved);
  return { row, onHand, reserved, available };
}

export async function reserveStock(
  ctx: MutationCtx,
  params: {
    partyId: Id<"parties">;
    warehouseId: Id<"warehouses">;
    locationId: Id<"locations">;
    skuId: Id<"skus">;
    qty: string;
  },
) {
  const qty = decimal(params.qty);
  check(cmp(qty, "0") > 0, "预留数量必须大于 0");
  const { row, onHand, reserved, available } = await getBalance(
    ctx,
    params.locationId,
    params.skuId,
  );
  check(
    cmp(available, qty) >= 0,
    `可用库存不足（当前可用 ${available}，需要 ${qty}）`,
    "INSUFFICIENT_STOCK",
  );
  const nextReserved = add(reserved, qty);
  const now = Date.now();
  if (row) {
    await ctx.db.patch("balances", row._id, { reserved: nextReserved, updatedAt: now });
  } else {
    await ctx.db.insert("balances", {
      partyId: params.partyId,
      warehouseId: params.warehouseId,
      locationId: params.locationId,
      skuId: params.skuId,
      onHand,
      reserved: nextReserved,
      updatedAt: now,
    });
  }
}

export async function releaseReserve(
  ctx: MutationCtx,
  locationId: Id<"locations">,
  skuId: Id<"skus">,
  qtyRaw: string,
) {
  const qty = decimal(qtyRaw);
  const { row, reserved } = await getBalance(ctx, locationId, skuId);
  if (!row) return;
  const nextReserved = cmp(reserved, qty) >= 0 ? sub(reserved, qty) : "0";
  await ctx.db.patch("balances", row._id, {
    reserved: nextReserved,
    updatedAt: Date.now(),
  });
}

export async function postLedger(
  ctx: MutationCtx,
  params: {
    partyId: Id<"parties">;
    warehouseId: Id<"warehouses">;
    locationId: Id<"locations">;
    skuId: Id<"skus">;
    changeType: Doc<"ledgerEntries">["changeType"];
    qtyDelta: string;
    releaseReservedQty?: string;
    refType: Doc<"ledgerEntries">["refType"];
    refNo: string;
    note: string;
    actorId: string;
  },
) {
  const delta = decimal(params.qtyDelta);
  const { row, onHand, reserved } = await getBalance(
    ctx,
    params.locationId,
    params.skuId,
  );
  const nextOnHand = add(onHand, delta);
  const release = params.releaseReservedQty
    ? decimal(params.releaseReservedQty)
    : "0";
  const nextReserved =
    cmp(release, "0") > 0
      ? cmp(reserved, release) >= 0
        ? sub(reserved, release)
        : "0"
      : reserved;

  check(
    cmp(nextOnHand, "0") >= 0,
    `库存不足（当前现货 ${onHand}，变动 ${delta}）`,
    "INSUFFICIENT_STOCK",
  );
  check(
    cmp(nextOnHand, nextReserved) >= 0,
    `现货不能低于已预留数量（预留 ${nextReserved}，变动后现货 ${nextOnHand}）`,
    "INSUFFICIENT_STOCK",
  );

  const now = Date.now();
  if (row) {
    await ctx.db.patch("balances", row._id, {
      onHand: nextOnHand,
      reserved: nextReserved,
      updatedAt: now,
    });
  } else {
    await ctx.db.insert("balances", {
      partyId: params.partyId,
      warehouseId: params.warehouseId,
      locationId: params.locationId,
      skuId: params.skuId,
      onHand: nextOnHand,
      reserved: nextReserved,
      updatedAt: now,
    });
  }

  const entryNo = await nextNo(ctx, "LG");
  const entryId = await ctx.db.insert("ledgerEntries", {
    entryNo,
    partyId: params.partyId,
    warehouseId: params.warehouseId,
    locationId: params.locationId,
    skuId: params.skuId,
    changeType: params.changeType,
    qtyDelta: cmp(delta, "0") > 0 ? `+${delta}` : delta,
    balanceAfter: nextOnHand,
    refType: params.refType,
    refNo: params.refNo,
    note: params.note,
    createdBy: params.actorId,
    createdAt: now,
  });

  return { entryId, entryNo, balanceAfter: nextOnHand };
}
