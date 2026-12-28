import { defineSchema, defineTable } from "arcubase/server";
import { v } from "arcubase/values";

export default defineSchema({
  crmSettings: defineTable({
    key: v.literal("default"),
    useLeads: v.boolean(),
    updatedAt: v.float64(),
    updatedByMemberId: v.optional(v.string()),
  }).index("by_key", ["key"]),

  stages: defineTable({
    name: v.string(),
    sortOrder: v.float64(),
    defaultProbability: v.float64(),
    isWon: v.boolean(),
    active: v.boolean(),
  }).index("by_sortOrder", ["sortOrder"]),

  lostReasons: defineTable({
    name: v.string(),
    active: v.boolean(),
    sortOrder: v.float64(),
  }).index("by_sortOrder", ["sortOrder"]),

  customers: defineTable({
    name: v.string(),
    industry: v.optional(v.string()),
    phone: v.optional(v.string()),
    website: v.optional(v.string()),
    address: v.optional(v.string()),
    ownerMemberId: v.union(v.string(), v.null()),
    pendingTransferProcessId: v.optional(v.string()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_owner", ["ownerMemberId"])
    .index("by_createdAt", ["createdAt"]),

  contacts: defineTable({
    customerId: v.id("customers"),
    name: v.string(),
    title: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    isPrimary: v.boolean(),
    createdAt: v.float64(),
  }).index("by_customer", ["customerId"]),

  leads: defineTable({
    type: v.union(v.literal("lead"), v.literal("opportunity")),
    status: v.union(v.literal("open"), v.literal("won"), v.literal("lost")),
    name: v.string(),
    customerId: v.optional(v.id("customers")),
    companyName: v.optional(v.string()),
    contactName: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    stageId: v.optional(v.id("stages")),
    expectedAmount: v.float64(),
    probability: v.float64(),
    expectedCloseDate: v.optional(v.string()),
    source: v.optional(v.string()),
    description: v.optional(v.string()),
    ownerMemberId: v.union(v.string(), v.null()),
    lostReasonId: v.optional(v.id("lostReasons")),
    lostFeedback: v.optional(v.string()),
    pendingTransferProcessId: v.optional(v.string()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
    convertedAt: v.optional(v.float64()),
    stageChangedAt: v.optional(v.float64()),
    closedAt: v.optional(v.float64()),
  })
    .index("by_type_status", ["type", "status"])
    .index("by_owner_type", ["ownerMemberId", "type"])
    .index("by_customer", ["customerId"])
    .index("by_stage", ["stageId"]),

  activities: defineTable({
    targetType: v.union(v.literal("lead"), v.literal("customer")),
    targetId: v.string(),
    type: v.union(
      v.literal("call"),
      v.literal("meeting"),
      v.literal("email"),
      v.literal("todo"),
    ),
    summary: v.string(),
    dueDate: v.string(),
    assigneeMemberId: v.string(),
    createdByMemberId: v.string(),
    createdAt: v.float64(),
    doneAt: v.optional(v.float64()),
    feedback: v.optional(v.string()),
  })
    .index("by_target", ["targetType", "targetId"])
    .index("by_assignee", ["assigneeMemberId"]),

  notes: defineTable({
    targetType: v.union(v.literal("lead"), v.literal("customer")),
    targetId: v.string(),
    kind: v.union(v.literal("note"), v.literal("activity"), v.literal("system")),
    body: v.string(),
    authorMemberId: v.string(),
    authorNameSnapshot: v.string(),
    createdAt: v.float64(),
  }).index("by_target", ["targetType", "targetId"]),

  auditLogs: defineTable({
    actorMemberId: v.string(),
    actorNameSnapshot: v.string(),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    beforeSummary: v.optional(v.string()),
    afterSummary: v.optional(v.string()),
    result: v.union(v.literal("success"), v.literal("denied")),
    createdAt: v.float64(),
  }).index("by_createdAt", ["createdAt"]),
});
