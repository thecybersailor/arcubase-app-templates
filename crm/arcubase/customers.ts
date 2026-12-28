import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation, query, type QueryCtx } from "./_generated/server.js";
import {
  assertActiveMember,
  assertOwnerInScope,
  expandScopes,
  isOwnerInScope,
  type ResolvedActor,
  requirePermission,
  resolveActor,
} from "./lib/authz.js";
import { components } from "./_generated/api.js";
import { NOT_FOUND_OR_FORBIDDEN } from "./lib/constants.js";
import { appendNote, getMemberNameMap, writeAuditLog } from "./lib/helpers.js";

async function linkedLeadFilter(ctx: QueryCtx, actor: ResolvedActor) {
  const [lead, pool] = await ctx.runQuery(components.permissions.api.checkMany, {
    memberId: actor.member._id,
    permissions: ["crm.lead.read", "crm.pool.read"],
  });
  const scope = lead.allowed ? await expandScopes(ctx, actor.member._id, lead.scopes) : null;
  return ({ ownerMemberId }: { ownerMemberId: string | null }) =>
    scope !== null && (ownerMemberId === null ? pool.allowed : isOwnerInScope(scope, ownerMemberId));
}

export const list = query({
  args: {
    q: v.optional(v.string()),
    tag: v.optional(v.string()),
    ownerMemberId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.read");

    const [rows, memberMap, allContacts, allLeads, canReadLead] = await Promise.all([
      ctx.db.query("customers").collect(),
      getMemberNameMap(ctx),
      ctx.db.query("contacts").collect(),
      ctx.db.query("leads").collect(),
      linkedLeadFilter(ctx, actor),
    ]);

    const queryText = args.q?.trim().toLowerCase();
    const out = [];

    for (const row of rows) {
      if (!isOwnerInScope(scope, row.ownerMemberId)) continue;
      if (args.ownerMemberId && row.ownerMemberId !== args.ownerMemberId) continue;

      if (queryText) {
        const hay = [row.name, row.industry, row.phone, row.address]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(queryText)) continue;
      }

      const ownerInfo = row.ownerMemberId ? memberMap.get(row.ownerMemberId) : null;
      const contacts = allContacts.filter((c) => c.customerId === row._id);
      const primaryContact = contacts.find((c) => c.isPrimary) ?? contacts[0];
      const openLeadsCount = allLeads.filter(
        (l) => l.customerId === row._id && l.status === "open" && canReadLead(l),
      ).length;

      out.push({
        ...row,
        ownerName: ownerInfo?.name ?? "未分配",
        ownerStatus: ownerInfo?.status ?? "active",
        primaryContactName: primaryContact?.name,
        primaryContactPhone: primaryContact?.phone,
        contactsCount: contacts.length,
        openLeadsCount,
      });
    }

    out.sort((a, b) => b.updatedAt - a.updatedAt);
    if (!out.length) return [];
    const tags = await ctx.runQuery(components.tags.api.getMany, {
      system: "customers",
      order: "assigned",
      targetIds: out.map((row) => row._id),
    });
    return out.map((row, index) => ({ ...row, tags: tags[index] }))
      .filter((row) => !args.tag || row.tags.includes(args.tag));
  },
});

export const get = query({
  args: { customerId: v.id("customers") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.read");

    const customer = await ctx.db.get("customers", args.customerId);
    if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, customer.ownerMemberId);

    const [tags, contacts, linkedLeads, activities, notes, memberMap, canReadLead] = await Promise.all([
      ctx.runQuery(components.tags.api.get, { system: "customers", targetId: customer._id, order: "assigned" }),
      ctx.db
        .query("contacts")
        .withIndex("by_customer", (q) => q.eq("customerId", customer._id))
        .collect(),
      ctx.db
        .query("leads")
        .withIndex("by_customer", (q) => q.eq("customerId", customer._id))
        .collect(),
      ctx.db
        .query("activities")
        .withIndex("by_target", (q) =>
          q.eq("targetType", "customer").eq("targetId", customer._id),
        )
        .collect(),
      ctx.db
        .query("notes")
        .withIndex("by_target", (q) =>
          q.eq("targetType", "customer").eq("targetId", customer._id),
        )
        .collect(),
      getMemberNameMap(ctx),
      linkedLeadFilter(ctx, actor),
    ]);

    const ownerInfo = customer.ownerMemberId ? memberMap.get(customer.ownerMemberId) : null;
    return {
      ...customer,
      tags,
      ownerName: ownerInfo?.name ?? "未分配",
      ownerStatus: ownerInfo?.status ?? "active",
      contacts: contacts.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
      linkedLeads: linkedLeads.filter(canReadLead).map((l) => ({
        _id: l._id,
        name: l.name,
        type: l.type,
        status: l.status,
        expectedAmount: l.expectedAmount,
        ownerMemberId: l.ownerMemberId,
        ownerName: l.ownerMemberId ? memberMap.get(l.ownerMemberId)?.name ?? "未知" : "公海",
      })),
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
    name: v.string(),
    industry: v.optional(v.string()),
    phone: v.optional(v.string()),
    website: v.optional(v.string()),
    address: v.optional(v.string()),
    ownerMemberId: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    primaryContact: v.optional(
      v.object({
        name: v.string(),
        title: v.optional(v.string()),
        phone: v.optional(v.string()),
        email: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.create");

    const trimmedName = args.name.trim();
    if (!trimmedName) throw businessError("客户名称不能为空");
    if (args.primaryContact && !args.primaryContact.name.trim()) {
      throw businessError("主联系人姓名不能为空");
    }

    let ownerMemberId: string = actor.member._id;
    if (args.ownerMemberId && args.ownerMemberId !== actor.member._id) {
      await assertActiveMember(ctx, args.ownerMemberId, "客户负责人");
      assertOwnerInScope(scope, args.ownerMemberId);
      ownerMemberId = args.ownerMemberId;
    }

    const now = Date.now();
    const customerId = await ctx.db.insert("customers", {
      name: trimmedName,
      industry: args.industry?.trim() || undefined,
      phone: args.phone?.trim() || undefined,
      website: args.website?.trim() || undefined,
      address: args.address?.trim() || undefined,
      ownerMemberId,
      createdAt: now,
      updatedAt: now,
    });

    if (args.tags && args.tags.length > 0) {
      await ctx.runMutation(components.tags.api.set, { system: "customers", targetId: customerId, tags: args.tags });
    }

    if (args.primaryContact) {
      await ctx.db.insert("contacts", {
        customerId,
        name: args.primaryContact.name.trim(),
        title: args.primaryContact.title?.trim() || undefined,
        phone: args.primaryContact.phone?.trim() || undefined,
        email: args.primaryContact.email?.trim() || undefined,
        isPrimary: true,
        createdAt: now,
      });
    }

    await appendNote(ctx, {
      targetType: "customer",
      targetId: customerId,
      kind: "system",
      body: `创建了客户「${trimmedName}」`,
      author: actor.member,
    });

    return { customerId };
  },
});

export const update = mutation({
  args: {
    customerId: v.id("customers"),
    name: v.optional(v.string()),
    industry: v.optional(v.string()),
    phone: v.optional(v.string()),
    website: v.optional(v.string()),
    address: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.write");

    const customer = await ctx.db.get("customers", args.customerId);
    if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, customer.ownerMemberId);

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const trimmed = args.name.trim();
      if (!trimmed) throw businessError("客户名称不能为空");
      patch.name = trimmed;
    }
    if (args.industry !== undefined) patch.industry = args.industry.trim() || undefined;
    if (args.phone !== undefined) patch.phone = args.phone.trim() || undefined;
    if (args.website !== undefined) patch.website = args.website.trim() || undefined;
    if (args.address !== undefined) patch.address = args.address.trim() || undefined;

    await ctx.db.patch("customers", args.customerId, patch);
    if (args.tags !== undefined) {
      await ctx.runMutation(components.tags.api.set, { system: "customers", targetId: args.customerId, tags: args.tags });
    }
    return { customerId: args.customerId };
  },
});

export const remove = mutation({
  args: { customerId: v.id("customers") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.delete");

    const customer = await ctx.db.get("customers", args.customerId);
    if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, customer.ownerMemberId);

    if (customer.pendingTransferProcessId) {
      throw businessError("该客户存在审批中的转移申请，禁止删除");
    }

    const linkedLeads = await ctx.db
      .query("leads")
      .withIndex("by_customer", (q) => q.eq("customerId", args.customerId))
      .collect();
    if (linkedLeads.length > 0) {
      throw businessError("该客户仍有关联的线索或商机，禁止删除");
    }

    await ctx.runMutation(components.tags.api.set, { system: "customers", targetId: args.customerId, tags: [] });
    const [contacts, activities, notes] = await Promise.all([
      ctx.db
        .query("contacts")
        .withIndex("by_customer", (q) => q.eq("customerId", args.customerId))
        .collect(),
      ctx.db
        .query("activities")
        .withIndex("by_target", (q) =>
          q.eq("targetType", "customer").eq("targetId", args.customerId),
        )
        .collect(),
      ctx.db
        .query("notes")
        .withIndex("by_target", (q) =>
          q.eq("targetType", "customer").eq("targetId", args.customerId),
        )
        .collect(),
    ]);
    for (const c of contacts) await ctx.db.delete("contacts", c._id);
    for (const a of activities) await ctx.db.delete("activities", a._id);
    for (const n of notes) await ctx.db.delete("notes", n._id);
    await ctx.db.delete("customers", args.customerId);

    await writeAuditLog(ctx, {
      actor: actor.member,
      action: "customer.delete",
      targetType: "customer",
      targetId: args.customerId,
      beforeSummary: `删除客户：${customer.name}`,
      result: "success",
    });
    return { deleted: true };
  },
});

export const addContact = mutation({
  args: {
    customerId: v.id("customers"),
    name: v.string(),
    title: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    isPrimary: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.write");

    const customer = await ctx.db.get("customers", args.customerId);
    if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, customer.ownerMemberId);

    const name = args.name.trim();
    if (!name) throw businessError("联系人姓名不能为空");

    const existing = await ctx.db
      .query("contacts")
      .withIndex("by_customer", (q) => q.eq("customerId", args.customerId))
      .collect();
    const isPrimary = args.isPrimary ?? existing.length === 0;
    if (isPrimary) {
      for (const c of existing) {
        if (c.isPrimary) await ctx.db.patch("contacts", c._id, { isPrimary: false });
      }
    }

    const contactId = await ctx.db.insert("contacts", {
      customerId: args.customerId,
      name,
      title: args.title?.trim() || undefined,
      phone: args.phone?.trim() || undefined,
      email: args.email?.trim() || undefined,
      isPrimary,
      createdAt: Date.now(),
    });
    return { contactId };
  },
});

export const updateContact = mutation({
  args: {
    contactId: v.id("contacts"),
    name: v.optional(v.string()),
    title: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    isPrimary: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.write");

    const contact = await ctx.db.get("contacts", args.contactId);
    if (!contact) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    const customer = await ctx.db.get("customers", contact.customerId);
    if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, customer.ownerMemberId);

    if (args.isPrimary) {
      const siblings = await ctx.db
        .query("contacts")
        .withIndex("by_customer", (q) => q.eq("customerId", contact.customerId))
        .collect();
      for (const c of siblings) {
        if (c._id !== contact._id && c.isPrimary) {
          await ctx.db.patch("contacts", c._id, { isPrimary: false });
        }
      }
    }

    const patch: Record<string, unknown> = {};
    if (args.name !== undefined) {
      const trimmed = args.name.trim();
      if (!trimmed) throw businessError("联系人姓名不能为空");
      patch.name = trimmed;
    }
    if (args.title !== undefined) patch.title = args.title.trim() || undefined;
    if (args.phone !== undefined) patch.phone = args.phone.trim() || undefined;
    if (args.email !== undefined) patch.email = args.email.trim() || undefined;
    if (args.isPrimary !== undefined) patch.isPrimary = args.isPrimary;

    await ctx.db.patch("contacts", args.contactId, patch);
    return { contactId: args.contactId };
  },
});

export const removeContact = mutation({
  args: { contactId: v.id("contacts") },
  handler: async (ctx, args) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.customer.write");

    const contact = await ctx.db.get("contacts", args.contactId);
    if (!contact) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    const customer = await ctx.db.get("customers", contact.customerId);
    if (!customer) throw businessError(NOT_FOUND_OR_FORBIDDEN);
    assertOwnerInScope(scope, customer.ownerMemberId);

    await ctx.db.delete("contacts", args.contactId);
    return { deleted: true };
  },
});
