import { v } from "arcubase/values";
import { check, nextNo, read, write } from "./lib/core.js";
import { cmp, decimal, sub } from "./lib/decimal.js";
import {
  checkSerial,
  ensureNumber,
  findNumber,
  location,
  normalizeCode,
  product,
  quant,
} from "./lib/inventory.js";
import { postPair } from "./lib/posting.js";
import { reconcile } from "./lib/reservation.js";
import { balances } from "./lib/stock.js";

export const list = read(
  "counts.list",
  "counts.read",
  {
    warehouseId: v.optional(v.id("warehouses")),
    q: v.optional(v.string()),
  },
  async (ctx, args) => {
    const result = await balances(ctx, args, true);
    const rows = result.rows.map(
      ({ onHand, forecast, reserved, available, ...row }) => ({
        ...row,
        base: onHand,
      }),
    );
    return { ...result, rows };
  },
);

export const apply = write(
  "counts.apply",
  "counts.apply",
  {
    warehouseId: v.id("warehouses"),
    skuId: v.id("skus"),
    trackingCode: v.optional(v.string()),
    base: v.string(),
    balanceVersion: v.float64(),
    actual: v.string(),
  },
  async (ctx, args, actor) => {
    const { skuId, warehouseId, balanceVersion } = args;
    const item = await product(ctx, skuId);
    check(item.kind === "stock", "仅计库存商品可盘点");
    const { _id: locationId } = await location(ctx, "internal", warehouseId);
    const code = normalizeCode(item, args.trackingCode);
    const knownId = await findNumber(ctx, skuId, code);
    const row =
      code && !knownId ? null : await quant(ctx, skuId, locationId, knownId);
    const base = decimal(args.base);
    const actual = decimal(args.actual);
    check(cmp(actual, "0") >= 0, "实盘数量不能为负数");
    check(
      !cmp(base, row?.onHand ?? "0") &&
        balanceVersion === (row?.balanceVersion ?? 0),
      "库存底数已变化，请刷新后重新核对",
      "CONFLICT",
    );
    if (item.tracking === "serial") {
      check(
        actual === "0" || actual === "1",
        "每个序列号的实盘数量只能为 0 或 1",
      );
      if (actual === "1" || base === "1") {
        await checkSerial(
          ctx,
          skuId,
          knownId,
          base === "1" ? locationId : undefined,
        );
      }
    }
    const difference = sub(actual, base);
    const result = { warehouseId, skuId, difference, onHand: actual };
    if (!cmp(difference, "0")) return { ...result, balanceVersion };
    const adjustment = await location(ctx, "adjustment");
    const gain = cmp(difference, "0") > 0;
    const fromId = gain ? adjustment._id : locationId;
    const toId = gain ? locationId : adjustment._id;
    const qty = gain ? difference : sub("0", difference);
    const appliedAt = Date.now();
    const no = await nextNo(ctx, "adjustment", "ADJ");
    if (
      await ctx.db
        .query("adjustments")
        .withIndex("by_no", (q) => q.eq("no", no))
        .unique()
    ) {
      throw Error("盘点调整号重复");
    }
    const trackingId = knownId ?? (await ensureNumber(ctx, skuId, code));
    const adjustmentId = await ctx.db.insert("adjustments", {
      no,
      skuId,
      locationId,
      trackingId,
      base,
      actual,
      appliedBy: actor.memberId,
      appliedAt,
    });
    const moveId = await ctx.db.insert("moves", {
      adjustmentId,
      position: 0,
      skuId,
      fromId,
      toId,
      demand: qty,
      state: "完成",
    });
    await ctx.db.insert("moveDetails", {
      moveId,
      skuId,
      fromId,
      toId,
      trackingId,
      qty,
      phase: "完成",
      doneAt: appliedAt,
    });
    const { source, dest } = await postPair(
      ctx,
      skuId,
      fromId,
      toId,
      trackingId,
      qty,
    );
    if (!gain) await reconcile(ctx, [source]);
    return {
      ...result,
      no,
      adjustmentId,
      balanceVersion: (gain ? dest : source).balanceVersion,
    };
  },
);
