import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { devOperator, grants } from "./lib/authz.js";

const roles = {
  warehouse: "仓管员",
  buyer: "采购员",
  manager: "采购经理",
  sales: "销售员",
};
const accounts = [
  ["warehouse", "沈知远", "warehouse"],
  ["buyer", "林晓", "buyer"],
  ["manager", "陈卓", "manager"],
  ["sales", "许宁", "sales"],
  ["sales2", "陈雨", "sales"],
  ["inactive", "离职成员", "sales"],
] as const;

export const seed = mutation({
  returns: v.object({ seeded: v.boolean(), reason: v.optional(v.string()) }),
  args: {
    identities: v.optional(
      v.object({
        warehouse: v.string(),
        buyer: v.string(),
        manager: v.string(),
        sales: v.string(),
        sales2: v.string(),
        inactive: v.string(),
      }),
    ),
  },
  handler: async (ctx, { identities }) => {
    if (!devOperator(ctx))
      throw businessError("Use the local development runner.");
    const organization = components.organization.api,
      permissions = components.permissions.api;
    if (
      (await ctx.db.query("companySettings").first()) ||
      (await ctx.runQuery(organization.listMembers, {})).length
    )
      return { seeded: false, reason: "already_initialized" };
    await ctx.db.insert("companySettings", {
      key: "default",
      name: "青松商贸",
      purchaseThreshold: "5000",
      version: 1,
      updatedAt: Date.now(),
    });
    for (const [key, name] of Object.entries(roles)) {
      const roleId = await ctx.runMutation(permissions.createRole, {
        key,
        name,
        initialPermissions: grants[key].map((permission) => ({
          permission,
          scope: permission.startsWith("sales.")
            ? ("self" as const)
            : ("all" as const),
        })),
      });
      for (const [login, display, role] of accounts) {
        if (role !== key) continue;
        const memberId = await ctx.runMutation(organization.createMember, {
          name: display,
          identityKey: identities?.[login] ?? `demo|${login}`,
        });
        await ctx.runMutation(permissions.assignRole, { memberId, roleId });
        if (login === "inactive")
          await ctx.runMutation(organization.departMember, { memberId });
        if (login === "warehouse") {
          const extra = await ctx.runMutation(permissions.createRole, {
            key: "catalog_creator",
            name: "商品创建附加权",
            initialPermissions: [
              { permission: "product.create", scope: "all" },
            ],
          });
          await ctx.runMutation(permissions.assignRole, {
            memberId,
            roleId: extra,
          });
        }
      }
    }
    for (const [code, name] of [
      ["A", "甲仓"],
      ["B", "乙仓"],
    ]) {
      const warehouseId = await ctx.db.insert("warehouses", { code, name });
      await ctx.db.insert("locations", { kind: "internal", name, warehouseId });
    }
    for (const [kind, name] of [
      ["supplier", "供应商"],
      ["customer", "客户"],
      ["adjustment", "盘点调整"],
    ] as const)
      await ctx.db.insert("locations", { kind, name });
    for (const name of ["远洲照明", "松石设计事务所"])
      await ctx.db.insert("partners", { name });
    for (const [name, kind, unit, tracking, variants] of [
      [
        "台灯",
        "stock",
        "件",
        "lot",
        [
          ["黑色", "LAMP-BK"],
          ["白色", "LAMP-WH"],
        ],
      ],
      ["智能控制器", "stock", "台", "serial", [["", "CTRL"]]],
      ["桌面支架", "stock", "件", "none", [["", "STAND"]]],
      ["包装袋", "physical", "个", "none", [["", "BAG"]]],
      ["安装服务", "service", "次", "none", [["", "INSTALL"]]],
    ] as const) {
      const templateId = await ctx.db.insert("productTemplates", {
        name,
        kind,
        unit,
        tracking,
        createdBy: "demo",
      });
      for (const [spec, code] of variants)
        await ctx.db.insert("skus", { templateId, spec, code });
    }
    return { seeded: true };
  },
});
