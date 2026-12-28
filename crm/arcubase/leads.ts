import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import type { Id } from "./_generated/dataModel.js";
import { mutation, query } from "./_generated/server.js";
import {
  assertActiveMember,
  assertOwnerInScope,
  isOwnerInScope,
  requirePermission,
  resolveActor,
} from "./lib/authz.js";
import { components } from "./_generated/api.js";
import { NOT_FOUND_OR_FORBIDDEN } from "./lib/constants.js";
import {
  appendNote,
  getFirstOpenStage,
  getMemberNameMap,
  getSortedStages,
  getUseLeads,
  getWonStage,
  writeAuditLog,
} from "./lib/helpers.js";

export const list = query({
  args: {
    type: v.optional(v.union(v.literal("lead"), v.literal("opportunity"))),
    status: v.optional(v.union(v.literal("open"), v.literal("won"), v.literal("lost"))),
    stageId: v.optional(v.id("stages")),
    ownerMemberId: v.optional(v.string()),
    tag: v.optional(v.string()),
    q: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.read");

    const rows = await ctx.db.query("leads").collect();
    const [memberMap, stages, customers] = await Promise.all([
      getMemberNameMap(ctx),
      getSortedStages(ctx),
      ctx.db.query("customers").collect(),
    ]);
    const stageMap = new Map(stages.map((s) => [s._id, s]));
    const customerMap = new Map(customers.map((c) => [c._id, c]));

    const queryText = args.q?.trim().toLowerCase();
    const results = [];

    for (const row of rows) {
      if (row.ownerMemberId === null) continue;
      if (!isOwnerInScope(scope, row.ownerMemberId)) continue;
      if (args.type && row.type !== args.type) continue;
      if (args.status && row.status !== args.status) continue;
      if (args.stageId && row.stageId !== args.stageId) continue;
      if (args.ownerMemberId && row.ownerMemberId !== args.ownerMemberId) continue;

      const customer = row.customerId ? customerMap.get(row.customerId) : undefined;
      if (queryText) {
        const hay = [
          row.name,
          row.companyName,
          row.contactName,
          customer?.name,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(queryText)) continue;
      }

      const ownerInfo = memberMap.get(row.ownerMemberId);
      const stage = row.stageId ? stageMap.get(row.stageId) : undefined;

      results.push({
        ...row,
        ownerName: ownerInfo?.name ?? "未知成员",
        ownerStatus: ownerInfo?.status ?? "active",
        stageName: stage?.name,
        customerName: customer?.name,
      });
    }

    results.sort((a, b) => b.updatedAt - a.updatedAt);
    if (!results.length) return [];
    const tags = await ctx.runQuery(components.tags.api.getMany, {
      system: "leads",
      order: "assigned",
      targetIds: results.map((row) => row._id),
    });
    return results.map((row, index) => ({ ...row, tags: tags[index] }))
      .filter((row) => !args.tag || row.tags.includes(args.tag));
  },
});

export const get = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.read");

    const row = await ctx.db.get("leads", args.leadId);
    if (!row) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    if (row.ownerMemberId === null) {
      await requirePermission(ctx, actor, "crm.pool.read");
    } else {
      assertOwnerInScope(scope, row.ownerMemberId);
    }

    const [tags, activities, notes, memberMap, stages, lostReasons] = await Promise.all([
      ctx.runQuery(components.tags.api.get, { system: "leads", targetId: row._id, order: "assigned" }),
      ctx.db
        .query("activities")
        .withIndex("by_target", (q) => q.eq("targetType", "lead").eq("targetId", row._id))
        .collect(),
      ctx.db
        .query("notes")
        .withIndex("by_target", (q) => q.eq("targetType", "lead").eq("targetId", row._id))
        .collect(),
      getMemberNameMap(ctx),
      getSortedStages(ctx),
      ctx.db.query("lostReasons").collect(),
    ]);

    const customer = row.customerId ? await ctx.db.get("customers", row.customerId) : null;
    const ownerInfo = row.ownerMemberId ? memberMap.get(row.ownerMemberId) : null;
    const stage = row.stageId ? stages.find((s) => s._id === row.stageId) : null;
    const lostReason = row.lostReasonId
      ? lostReasons.find((r) => r._id === row.lostReasonId)
      : null;

    return {
      ...row,
      tags,
      ownerName: ownerInfo?.name ?? null,
      ownerStatus: ownerInfo?.status ?? null,
      stageName: stage?.name,
      lostReasonName: lostReason?.name,
      customer: customer ? { _id: customer._id, name: customer.name } : null,
      activities: activities
        .map((a) => ({
          ...a,
          assigneeName: memberMap.get(a.assigneeMemberId)?.name ?? "未知成员",
        }))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      notes: notes.sort((a, b) => b.createdAt - a.createdAt),
    };
  },
});

export const create = mutation({
  args: {
    type: v.union(v.literal("lead"), v.literal("opportunity")),
    name: v.string(),
    customerId: v.optional(v.id("customers")),
    companyName: v.optional(v.string()),
    contactName: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    stageId: v.optional(v.id("stages")),
    expectedAmount: v.float64(),
    probability: v.optional(v.float64()),
    expectedCloseDate: v.optional(v.string()),
    source: v.optional(v.string()),
    description: v.optional(v.string()),
    ownerMemberId: v.optional(v.union(v.string(), v.null())),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.create");

    const trimmedName = args.name.trim();
    if (!trimmedName) throw businessError("标题不能为空");
    if (args.expectedAmount < 0) throw businessError("预计金额不能为负数");

    if (args.type === "lead") {
      const useLeads = await getUseLeads(ctx);
      if (!useLeads) {
        throw businessError("当前系统已关闭线索功能，请直接新建商机");
      }
    }

    let ownerMemberId: string | null = actor.member._id;
    if (args.ownerMemberId === null) {
      ownerMemberId = null;
    } else if (args.ownerMemberId && args.ownerMemberId !== actor.member._id) {
      const assignScope = await requirePermission(ctx, actor, "crm.lead.assign");
      await assertActiveMember(ctx, args.ownerMemberId, "指定负责人");
      assertOwnerInScope(assignScope, args.ownerMemberId);
      ownerMemberId = args.ownerMemberId;
    }

    if (args.customerId) {
      const customer = await ctx.db.get("customers", args.customerId);
      if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      const custScope = await requirePermission(ctx, actor, "crm.customer.read");
      assertOwnerInScope(custScope, customer.ownerMemberId);
    }

    let stageId: Id<"stages"> | undefined = undefined;
    let probability = args.probability ?? 20;
    if (args.type === "opportunity") {
      if (args.stageId) {
        const stage = await ctx.db.get("stages", args.stageId);
        if (!stage || !stage.active || stage.isWon) {
          throw businessError("请选择有效的进行中阶段");
        }
        stageId = stage._id;
        if (args.probability === undefined) probability = stage.defaultProbability;
      } else {
        const first = await getFirstOpenStage(ctx);
        stageId = first._id;
        if (args.probability === undefined) probability = first.defaultProbability;
      }
    }

    const now = Date.now();
    const leadId = await ctx.db.insert("leads", {
      type: args.type,
      status: "open",
      name: trimmedName,
      customerId: args.customerId,
      companyName: args.companyName?.trim() || undefined,
      contactName: args.contactName?.trim() || undefined,
      contactPhone: args.contactPhone?.trim() || undefined,
      contactEmail: args.contactEmail?.trim() || undefined,
      stageId,
      expectedAmount: args.expectedAmount,
      probability: Math.max(0, Math.min(100, probability)),
      expectedCloseDate: args.expectedCloseDate,
      source: args.source?.trim() || undefined,
      description: args.description?.trim() || undefined,
      ownerMemberId,
      createdAt: now,
      updatedAt: now,
      stageChangedAt: stageId ? now : undefined,
    });

    if (args.tags && args.tags.length > 0) {
      await ctx.runMutation(components.tags.api.set, { system: "leads", targetId: leadId, tags: args.tags });
    }

    await appendNote(ctx, {
      targetType: "lead",
      targetId: leadId,
      kind: "system",
      body: `创建了${args.type === "lead" ? "线索" : "商机"}：${trimmedName}${ownerMemberId === null ? "（进入公海）" : ""}`,
      author: actor.member,
    });

    void scope;
    return { leadId };
  },
});

export const update = mutation({
  args: {
    leadId: v.id("leads"),
    name: v.optional(v.string()),
    customerId: v.optional(v.union(v.id("customers"), v.null())),
    companyName: v.optional(v.string()),
    contactName: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    expectedAmount: v.optional(v.float64()),
    probability: v.optional(v.float64()),
    expectedCloseDate: v.optional(v.string()),
    source: v.optional(v.string()),
    description: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.write");

    const row = await ctx.db.get("leads", args.leadId);
    if (!row) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, row.ownerMemberId);

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const trimmed = args.name.trim();
      if (!trimmed) throw businessError("标题不能为空");
      patch.name = trimmed;
    }
    if (args.expectedAmount !== undefined) {
      if (args.expectedAmount < 0) throw businessError("预计金额不能为负数");
      patch.expectedAmount = args.expectedAmount;
    }
    if (args.probability !== undefined) {
      patch.probability = Math.max(0, Math.min(100, args.probability));
    }
    if (args.customerId !== undefined) {
      if (args.customerId === null) {
        patch.customerId = undefined;
      } else {
        const customer = await ctx.db.get("customers", args.customerId);
        if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
        const custScope = await requirePermission(ctx, actor, "crm.customer.read");
        assertOwnerInScope(custScope, customer.ownerMemberId);
        patch.customerId = args.customerId;
      }
    }
    if (args.companyName !== undefined) patch.companyName = args.companyName.trim() || undefined;
    if (args.contactName !== undefined) patch.contactName = args.contactName.trim() || undefined;
    if (args.contactPhone !== undefined) patch.contactPhone = args.contactPhone.trim() || undefined;
    if (args.contactEmail !== undefined) patch.contactEmail = args.contactEmail.trim() || undefined;
    if (args.expectedCloseDate !== undefined) patch.expectedCloseDate = args.expectedCloseDate || undefined;
    if (args.source !== undefined) patch.source = args.source.trim() || undefined;
    if (args.description !== undefined) patch.description = args.description.trim() || undefined;

    await ctx.db.patch("leads", args.leadId, patch);
    if (args.tags !== undefined) {
      await ctx.runMutation(components.tags.api.set, { system: "leads", targetId: args.leadId, tags: args.tags });
    }

    return { leadId: args.leadId };
  },
});

export const convert = mutation({
  args: {
    leadId: v.id("leads"),
    customerMode: v.union(v.literal("create"), v.literal("link"), v.literal("none")),
    customerId: v.optional(v.id("customers")),
    newCustomerName: v.optional(v.string()),
    newCustomerIndustry: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.convert");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, lead.ownerMemberId);

    if (lead.type !== "lead" || lead.status !== "open") {
      throw businessError("该记录已转化或已关闭，请刷新");
    }

    const firstStage = await getFirstOpenStage(ctx);
    const now = Date.now();
    let linkedCustomerId = lead.customerId;
    let customerNote = linkedCustomerId ? "保留原客户关联" : "暂未关联客户";

    if (args.customerMode === "create") {
      await requirePermission(ctx, actor, "crm.customer.create");
      const custName = args.newCustomerName?.trim() || lead.companyName?.trim() || lead.name;
      linkedCustomerId = await ctx.db.insert("customers", {
        name: custName,
        industry: args.newCustomerIndustry?.trim() || undefined,
        phone: lead.contactPhone,
        ownerMemberId: lead.ownerMemberId,
        createdAt: now,
        updatedAt: now,
      });
      if (lead.contactName) {
        await ctx.db.insert("contacts", {
          customerId: linkedCustomerId,
          name: lead.contactName,
          phone: lead.contactPhone,
          email: lead.contactEmail,
          isPrimary: true,
          createdAt: now,
        });
      }
      customerNote = `新建并关联客户「${custName}」`;
    } else if (args.customerMode === "link") {
      if (!args.customerId) throw businessError("请选择要关联的客户");
      const customer = await ctx.db.get("customers", args.customerId);
      if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
      const custScope = await requirePermission(ctx, actor, "crm.customer.read");
      assertOwnerInScope(custScope, customer.ownerMemberId);
      linkedCustomerId = customer._id;
      customerNote = `关联已有客户「${customer.name}」`;
    }

    await ctx.db.patch("leads", args.leadId, {
      type: "opportunity",
      stageId: firstStage._id,
      probability: firstStage.defaultProbability,
      customerId: linkedCustomerId,
      convertedAt: now,
      stageChangedAt: now,
      updatedAt: now,
    });

    await appendNote(ctx, {
      targetType: "lead",
      targetId: args.leadId,
      kind: "system",
      body: `线索已转化为商机，进入阶段「${firstStage.name}」（${customerNote}）`,
      author: actor.member,
    });

    return { leadId: args.leadId, customerId: linkedCustomerId, stageId: firstStage._id };
  },
});

export const moveStage = mutation({
  args: {
    leadId: v.id("leads"),
    expectedStageId: v.id("stages"),
    toStageId: v.id("stages"),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.write");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, lead.ownerMemberId);

    if (lead.type !== "opportunity" || lead.status !== "open") {
      throw businessError("仅进行中的商机可调整阶段");
    }
    if (lead.stageId !== args.expectedStageId) {
      throw businessError("阶段已被更新，请刷新后重试");
    }
    if (args.expectedStageId === args.toStageId) {
      return { leadId: args.leadId, status: lead.status };
    }

    const [fromStage, toStage] = await Promise.all([
      ctx.db.get("stages", args.expectedStageId),
      ctx.db.get("stages", args.toStageId),
    ]);
    if (!toStage || !toStage.active) {
      throw businessError("目标阶段不存在或已停用");
    }

    const now = Date.now();
    if (toStage.isWon) {
      await ctx.db.patch("leads", args.leadId, {
        stageId: toStage._id,
        status: "won",
        probability: 100,
        stageChangedAt: now,
        closedAt: now,
        updatedAt: now,
      });
      await appendNote(ctx, {
        targetType: "lead",
        targetId: args.leadId,
        kind: "system",
        body: `阶段由「${fromStage?.name ?? "未知"}」推进至「${toStage.name}」，已自动标记赢单`,
        author: actor.member,
      });
      return { leadId: args.leadId, status: "won" as const };
    }

    await ctx.db.patch("leads", args.leadId, {
      stageId: toStage._id,
      probability: toStage.defaultProbability,
      stageChangedAt: now,
      updatedAt: now,
    });
    await appendNote(ctx, {
      targetType: "lead",
      targetId: args.leadId,
      kind: "system",
      body: `阶段由「${fromStage?.name ?? "未知"}」变更为「${toStage.name}」`,
      author: actor.member,
    });
    return { leadId: args.leadId, status: "open" as const };
  },
});

export const markWon = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.write");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, lead.ownerMemberId);

    if (lead.type !== "opportunity") {
      throw businessError("请先将线索转化为商机后再标记赢单");
    }
    if (lead.status !== "open") {
      throw businessError("仅进行中的商机可标记赢单");
    }

    const wonStage = await getWonStage(ctx);
    const now = Date.now();
    await ctx.db.patch("leads", args.leadId, {
      stageId: wonStage._id,
      status: "won",
      probability: 100,
      stageChangedAt: now,
      closedAt: now,
      updatedAt: now,
    });

    await appendNote(ctx, {
      targetType: "lead",
      targetId: args.leadId,
      kind: "system",
      body: `商机已标记赢单（阶段：${wonStage.name}）`,
      author: actor.member,
    });
    return { leadId: args.leadId, status: "won" as const };
  },
});

export const markLost = mutation({
  args: {
    leadId: v.id("leads"),
    lostReasonId: v.id("lostReasons"),
    feedback: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.write");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, lead.ownerMemberId);

    if (lead.status === "lost") {
      throw businessError("该记录已处于丢单状态");
    }

    const reason = await ctx.db.get("lostReasons", args.lostReasonId);
    if (!reason || !reason.active) {
      throw businessError("请选择有效的启用丢单原因");
    }

    const now = Date.now();
    await ctx.db.patch("leads", args.leadId, {
      status: "lost",
      probability: 0,
      lostReasonId: reason._id,
      lostFeedback: args.feedback?.trim() || undefined,
      closedAt: now,
      updatedAt: now,
    });

    await appendNote(ctx, {
      targetType: "lead",
      targetId: args.leadId,
      kind: "system",
      body: `已标记丢单，原因：${reason.name}${args.feedback?.trim() ? `（${args.feedback.trim()}）` : ""}`,
      author: actor.member,
    });
    return { leadId: args.leadId, status: "lost" as const };
  },
});

export const restore = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.write");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, lead.ownerMemberId);

    if (lead.status === "open") {
      throw businessError("该记录已处于进行中状态");
    }

    const now = Date.now();
    let stageId = lead.stageId;
    let probability = 20;

    if (lead.type === "opportunity") {
      const stages = await getSortedStages(ctx);
      const currentStage = stageId ? stages.find((s) => s._id === stageId) : undefined;
      if (!currentStage || currentStage.isWon || !currentStage.active) {
        const openStages = stages.filter((s) => s.active && !s.isWon);
        const fallback = openStages[openStages.length - 1] ?? (await getFirstOpenStage(ctx));
        stageId = fallback._id;
        probability = fallback.defaultProbability;
      } else {
        probability = currentStage.defaultProbability;
      }
    }

    await ctx.db.patch("leads", args.leadId, {
      status: "open",
      stageId,
      probability,
      lostReasonId: undefined,
      lostFeedback: undefined,
      closedAt: undefined,
      updatedAt: now,
    });

    await appendNote(ctx, {
      targetType: "lead",
      targetId: args.leadId,
      kind: "system",
      body: "已将记录恢复为进行中",
      author: actor.member,
    });
    return { leadId: args.leadId, status: "open" as const };
  },
});

export const remove = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.lead.delete");

    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    if (lead.ownerMemberId !== null) {
      assertOwnerInScope(scope, lead.ownerMemberId);
    }
    if (lead.pendingTransferProcessId) {
      throw businessError("该记录存在审批中的转移申请，禁止删除");
    }

    await ctx.runMutation(components.tags.api.set, { system: "leads", targetId: args.leadId, tags: [] });
    const [activities, notes] = await Promise.all([
      ctx.db
        .query("activities")
        .withIndex("by_target", (q) => q.eq("targetType", "lead").eq("targetId", args.leadId))
        .collect(),
      ctx.db
        .query("notes")
        .withIndex("by_target", (q) => q.eq("targetType", "lead").eq("targetId", args.leadId))
        .collect(),
    ]);
    for (const a of activities) await ctx.db.delete("activities", a._id);
    for (const n of notes) await ctx.db.delete("notes", n._id);
    await ctx.db.delete("leads", args.leadId);

    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "lead.delete",
      targetType: "lead",
      targetId: args.leadId,
      beforeSummary: `删除${lead.type === "lead" ? "线索" : "商机"}：${lead.name}`,
      result: "success",
    });
    return { deleted: true };
  },
});
