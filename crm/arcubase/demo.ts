import { businessError } from "arcubase/server";
import { mutation } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { ROLE_KEYS } from "./lib/constants.js";
import { appendNote, ensureBaseConfig, getSortedStages } from "./lib/helpers.js";

/**
 * 仅限开发环境初始化演示组织、角色、客户、线索、商机与公海数据。
 * 运行方式：npx arcubase run --dev demo:seed
 */
export const seed = mutation({
  args: {},
  handler: async (ctx) => {
    if (ctx.auth.identity.mode !== "anonymous" || ctx.auth.identity.actor !== "admin") {
      throw businessError("Use the local development runner.");
    }
    const existingMembers = await ctx.runQuery(components.organization.api.listMembers, {});
    if (existingMembers.length > 0) {
      return { seeded: false, reason: "already_initialized" as const };
    }

    const roleIds = await ensureBaseConfig(ctx);

    // 1. 组织架构：总部 -> 华东销售部 / 华北销售部
    const rootDept = await ctx.runMutation(components.organization.api.createDepartment, { name: "销售中心", sortOrder: 10 });
    const eastDept = await ctx.runMutation(components.organization.api.createDepartment, {
      name: "华东销售部",
      parentId: rootDept,
      sortOrder: 20,
    });
    const northDept = await ctx.runMutation(components.organization.api.createDepartment, {
      name: "华北销售部",
      parentId: rootDept,
      sortOrder: 30,
    });

    // 2. 成员与汇报线
    const adminId = await ctx.runMutation(components.organization.api.createMember, {
      name: "周明",
      departmentId: rootDept,
    });
    const managerId = await ctx.runMutation(components.organization.api.createMember, {
      name: "陈敏",
      departmentId: eastDept,
      managerId: adminId,
    });
    const salesAId = await ctx.runMutation(components.organization.api.createMember, {
      name: "小林",
      departmentId: eastDept,
      managerId: managerId,
    });
    const salesBId = await ctx.runMutation(components.organization.api.createMember, {
      name: "阿强",
      departmentId: northDept,
      managerId: adminId,
    });

    await ctx.runMutation(components.organization.api.setMemberDepartment, {
      memberId: adminId,
      departmentId: rootDept,
      isLeader: true,
    });
    await ctx.runMutation(components.organization.api.setMemberDepartment, {
      memberId: managerId,
      departmentId: eastDept,
      isLeader: true,
    });
    await ctx.runMutation(components.organization.api.setMemberDepartment, {
      memberId: salesAId,
      departmentId: eastDept,
    });
    await ctx.runMutation(components.organization.api.setMemberDepartment, {
      memberId: salesBId,
      departmentId: northDept,
    });

    // 绑定示例 OIDC identityKey（本地测试可按需替换）
    await ctx.runMutation(components.organization.api.bindIdentity, { memberId: adminId, identityKey: "demo|zhouming" });
    await ctx.runMutation(components.organization.api.bindIdentity, { memberId: managerId, identityKey: "demo|chenmin" });
    await ctx.runMutation(components.organization.api.bindIdentity, { memberId: salesAId, identityKey: "demo|xiaolin" });
    await ctx.runMutation(components.organization.api.bindIdentity, { memberId: salesBId, identityKey: "demo|aqiang" });

    // 3. 角色分配
    const adminRole = roleIds.get(ROLE_KEYS.crmAdmin);
    const mgrRole = roleIds.get(ROLE_KEYS.salesManager);
    const salesRole = roleIds.get(ROLE_KEYS.sales);
    if (adminRole) await ctx.runMutation(components.permissions.api.assignRole, { memberId: adminId, roleId: adminRole });
    if (mgrRole) await ctx.runMutation(components.permissions.api.assignRole, { memberId: managerId, roleId: mgrRole });
    if (salesRole) {
      await ctx.runMutation(components.permissions.api.assignRole, { memberId: salesAId, roleId: salesRole });
      await ctx.runMutation(components.permissions.api.assignRole, { memberId: salesBId, roleId: salesRole });
    }

    const stages = await getSortedStages(ctx);
    const s1 = stages[0]._id;
    const s2 = stages[1]._id;
    const s3 = stages[2]._id;
    const now = Date.now();
    const salesA = (await ctx.runQuery(components.organization.api.getMember, { memberId: salesAId }))!;

    // 4. 客户与联系人
    const cust1 = await ctx.db.insert("customers", {
      name: "星辰智能制造有限公司",
      industry: "智能制造",
      phone: "021-55008801",
      address: "上海市浦东新区张江科学城",
      ownerMemberId: salesAId,
      createdAt: now - 86400_000 * 10,
      updatedAt: now - 86400_000 * 2,
    });
    await ctx.runMutation(components.tags.api.set, { system: "customers", targetId: cust1, tags: ["KA大客户", "华东"] });
    await ctx.db.insert("contacts", {
      customerId: cust1,
      name: "赵总",
      title: "信息化总监",
      phone: "13800001111",
      email: "zhao@xingchen.example.com",
      isPrimary: true,
      createdAt: now - 86400_000 * 10,
    });

    const cust2 = await ctx.db.insert("customers", {
      name: "北极光新能源科技",
      industry: "新能源",
      phone: "010-66009902",
      address: "北京市海淀区中关村",
      ownerMemberId: salesBId,
      createdAt: now - 86400_000 * 8,
      updatedAt: now - 86400_000 * 1,
    });
    await ctx.runMutation(components.tags.api.set, { system: "customers", targetId: cust2, tags: ["新能源", "华北"] });

    // 5. 商机、线索与公海
    const opp1 = await ctx.db.insert("leads", {
      type: "opportunity",
      status: "open",
      name: "星辰制造 MES + CRM 一体化项目",
      customerId: cust1,
      companyName: "星辰智能制造有限公司",
      contactName: "赵总",
      contactPhone: "13800001111",
      stageId: s3,
      expectedAmount: 480000,
      probability: 65,
      expectedCloseDate: "2027-01-30",
      source: "客户转介绍",
      ownerMemberId: salesAId,
      createdAt: now - 86400_000 * 9,
      updatedAt: now - 3600_000 * 5,
      stageChangedAt: now - 86400_000 * 2,
    });
    await ctx.runMutation(components.tags.api.set, { system: "leads", targetId: opp1, tags: ["重点项目", "Q1冲刺"] });
    await appendNote(ctx, {
      targetType: "lead",
      targetId: opp1,
      kind: "note",
      body: "已完成技术方案演示，客户关注权限隔离与审批流自定义能力。",
      author: salesA,
    });

    const opp2 = await ctx.db.insert("leads", {
      type: "opportunity",
      status: "open",
      name: "北极光渠道管理平台采购",
      customerId: cust2,
      companyName: "北极光新能源科技",
      contactName: "李经理",
      stageId: s2,
      expectedAmount: 260000,
      probability: 40,
      expectedCloseDate: "2027-02-15",
      source: "官网留资",
      ownerMemberId: salesBId,
      createdAt: now - 86400_000 * 6,
      updatedAt: now - 3600_000 * 12,
      stageChangedAt: now - 86400_000 * 3,
    });
    await ctx.runMutation(components.tags.api.set, { system: "leads", targetId: opp2, tags: ["渠道"] });

    await ctx.db.insert("leads", {
      type: "lead",
      status: "open",
      name: "云帆跨境电商 ERP 咨询线索",
      companyName: "云帆跨境贸易",
      contactName: "孙女士",
      contactPhone: "13900002222",
      expectedAmount: 150000,
      probability: 20,
      source: "展会扫码",
      ownerMemberId: salesAId,
      createdAt: now - 86400_000 * 2,
      updatedAt: now - 86400_000 * 2,
    });

    await ctx.db.insert("leads", {
      type: "lead",
      status: "open",
      name: "华东精密装备官网询盘（公海）",
      companyName: "华东精密装备",
      contactName: "钱工",
      contactPhone: "13700003333",
      expectedAmount: 220000,
      probability: 20,
      source: "官网留资",
      ownerMemberId: null,
      createdAt: now - 86400_000,
      updatedAt: now - 86400_000,
    });

    await ctx.db.insert("activities", {
      targetType: "lead",
      targetId: opp1,
      type: "meeting",
      summary: "与赵总确认报价单与实施排期",
      dueDate: "2026-12-28",
      assigneeMemberId: salesAId,
      createdByMemberId: salesAId,
      createdAt: now - 3600_000 * 4,
    });

    void s1;
    return { seeded: true };
  },
});
