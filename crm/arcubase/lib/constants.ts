import type { DataScope } from "@arcubase-packages/permissions";

export const NOT_FOUND_OR_FORBIDDEN = "无权访问或记录不存在";

export const PERMISSIONS = [
  "crm.lead.read",
  "crm.lead.create",
  "crm.lead.write",
  "crm.lead.convert",
  "crm.lead.delete",
  "crm.pool.read",
  "crm.lead.claim",
  "crm.lead.assign",
  "crm.lead.transfer.request",
  "crm.lead.transfer.direct",
  "crm.customer.read",
  "crm.customer.create",
  "crm.customer.write",
  "crm.customer.delete",
  "crm.customer.transfer.request",
  "crm.customer.transfer.direct",
  "crm.activity.read",
  "crm.activity.write",
  "crm.note.create",
  "crm.approval.read",
  "crm.approval.decide",
  "crm.report.read",
  "crm.config.manage",
  "crm.org.read",
  "crm.role.manage",
] as const;

export type CrmPermission = (typeof PERMISSIONS)[number];

export const ROLE_KEYS = {
  sales: "sales",
  salesManager: "sales_manager",
  crmAdmin: "crm_admin",
} as const;

export const DEFAULT_ROLE_MATRIX: Record<
  string,
  { name: string; permissions: Partial<Record<CrmPermission, DataScope>> }
> = {
  sales: {
    name: "销售",
    permissions: {
      "crm.lead.read": "self",
      "crm.lead.create": "self",
      "crm.lead.write": "self",
      "crm.lead.convert": "self",
      "crm.pool.read": "self",
      "crm.lead.claim": "self",
      "crm.lead.transfer.request": "self",
      "crm.customer.read": "self",
      "crm.customer.create": "self",
      "crm.customer.write": "self",
      "crm.customer.transfer.request": "self",
      "crm.activity.read": "self",
      "crm.activity.write": "self",
      "crm.note.create": "self",
      "crm.approval.read": "self",
      "crm.report.read": "self",
      "crm.org.read": "self",
    },
  },
  sales_manager: {
    name: "销售主管",
    permissions: {
      "crm.lead.read": "department_tree",
      "crm.lead.create": "department_tree",
      "crm.lead.write": "department_tree",
      "crm.lead.convert": "department_tree",
      "crm.pool.read": "department_tree",
      "crm.lead.claim": "self",
      "crm.lead.assign": "department_tree",
      "crm.lead.transfer.request": "department_tree",
      "crm.lead.transfer.direct": "department_tree",
      "crm.customer.read": "department_tree",
      "crm.customer.create": "department_tree",
      "crm.customer.write": "department_tree",
      "crm.customer.transfer.request": "department_tree",
      "crm.customer.transfer.direct": "department_tree",
      "crm.activity.read": "department_tree",
      "crm.activity.write": "department_tree",
      "crm.note.create": "department_tree",
      "crm.approval.read": "department_tree",
      "crm.approval.decide": "department_tree",
      "crm.report.read": "department_tree",
      "crm.org.read": "department_tree",
    },
  },
  crm_admin: {
    name: "CRM 管理员",
    permissions: Object.fromEntries(PERMISSIONS.map((p) => [p, "all"])) as Record<
      CrmPermission,
      DataScope
    >,
  },
};

export const DEFAULT_STAGES = [
  { name: "初步沟通", sortOrder: 10, defaultProbability: 20, isWon: false, active: true },
  { name: "需求确认", sortOrder: 20, defaultProbability: 40, isWon: false, active: true },
  { name: "方案报价", sortOrder: 30, defaultProbability: 65, isWon: false, active: true },
  { name: "商务谈判", sortOrder: 40, defaultProbability: 85, isWon: false, active: true },
  { name: "赢单成交", sortOrder: 50, defaultProbability: 100, isWon: true, active: true },
] as const;

export const DEFAULT_LOST_REASONS = [
  { name: "预算不足", sortOrder: 10, active: true },
  { name: "选择竞品", sortOrder: 20, active: true },
  { name: "需求暂缓", sortOrder: 30, active: true },
  { name: "无法联系", sortOrder: 40, active: true },
] as const;
