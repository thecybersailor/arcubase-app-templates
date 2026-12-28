import { v } from "arcubase/values";
import { internalMutation } from "./_generated/server.js";
import { devOperator } from "./lib/authz.js";
import { check, execute, version } from "./lib/core.js";
import { cmp, decimal } from "./lib/decimal.js";
import { response } from "./lib/results.js";

export const setPurchaseThreshold = internalMutation({
  returns: response("settings.setPurchaseThreshold"),
  args: {
    amount: v.string(),
    expectedVersion: v.float64(),
    requestId: v.string(),
  },
  handler: (ctx, args) =>
    execute(
      ctx,
      "settings.setPurchaseThreshold",
      null,
      args,
      async (tx) => {
        const amount = decimal(args.amount);
        check(cmp(amount, "0") >= 0, "采购审批阈值不能为负数");
        const company = await tx.db
          .query("companySettings")
          .withIndex("by_key", (query) => query.eq("key", "default"))
          .unique();
        check(company);
        version(company, args.expectedVersion);
        const next = company.version + 1;
        if (company.purchaseThreshold === amount)
          return { purchaseThreshold: amount, version: company.version };
        await tx.db.patch("companySettings", company._id, {
          purchaseThreshold: amount,
          version: next,
          updatedAt: Date.now(),
        });
        return { purchaseThreshold: amount, version: next };
      },
      true,
      devOperator(ctx)
        ? {
            memberId: "local-maintenance",
            name: "",
            permissions: [],
            roles: [],
          }
        : null,
    ),
});
