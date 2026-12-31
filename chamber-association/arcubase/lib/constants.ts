import type { DataScope } from "@arcubase-packages/permissions";

export const NOT_FOUND_OR_FORBIDDEN = "无权访问或记录不存在";

export const PERMISSIONS = [
  "chamber.home.read",
  "chamber.listing.read",
  "chamber.listing.create",
  "chamber.listing.write",
  "chamber.listing.review",
  "chamber.help.read",
  "chamber.help.create",
  "chamber.help.write",
  "chamber.help.review",
  "chamber.event.read",
  "chamber.event.create",
  "chamber.event.write",
  "chamber.event.review",
  "chamber.directory.read",
  "chamber.directory.review",
  "chamber.message.read",
  "chamber.message.write",
  "chamber.points.read",
  "chamber.points.manage",
  "chamber.news.read",
  "chamber.news.write",
  "chamber.admin.read",
  "chamber.config.manage",
  "chamber.org.read",
  "chamber.role.manage",
  "chamber.assistant.manage",
] as const;

export type ChamberPermission = (typeof PERMISSIONS)[number];

export const ROLE_KEYS = {
  member: "member",
  staff: "staff",
  admin: "chamber_admin",
} as const;

const memberPerms: Partial<Record<ChamberPermission, DataScope>> = {
  "chamber.home.read": "self",
  "chamber.listing.read": "self",
  "chamber.listing.create": "self",
  "chamber.listing.write": "self",
  "chamber.help.read": "self",
  "chamber.help.create": "self",
  "chamber.help.write": "self",
  "chamber.event.read": "self",
  "chamber.event.create": "self",
  "chamber.event.write": "self",
  "chamber.directory.read": "self",
  "chamber.message.read": "self",
  "chamber.message.write": "self",
  "chamber.points.read": "self",
  "chamber.news.read": "self",
  "chamber.org.read": "self",
  "chamber.assistant.manage": "self",
};

const staffPerms: Partial<Record<ChamberPermission, DataScope>> = {
  ...memberPerms,
  "chamber.listing.review": "all",
  "chamber.help.review": "all",
  "chamber.event.review": "all",
  "chamber.directory.review": "all",
  "chamber.news.write": "all",
  "chamber.admin.read": "all",
  "chamber.points.manage": "all",
};

export const DEFAULT_ROLE_MATRIX: Record<
  string,
  { name: string; permissions: Partial<Record<ChamberPermission, DataScope>> }
> = {
  member: {
    name: "会员",
    permissions: memberPerms,
  },
  staff: {
    name: "会务人员",
    permissions: staffPerms,
  },
  chamber_admin: {
    name: "平台管理员",
    permissions: Object.fromEntries(PERMISSIONS.map((p) => [p, "all"])) as Record<
      ChamberPermission,
      DataScope
    >,
  },
};

export const DEFAULT_INDUSTRIES = [
  { name: "智能制造", icon: "factory", sortOrder: 10, active: true },
  { name: "金融服务", icon: "landmark", sortOrder: 20, active: true },
  { name: "医疗健康", icon: "heart-pulse", sortOrder: 30, active: true },
  { name: "数字科技", icon: "cpu", sortOrder: 40, active: true },
  { name: "商务服务", icon: "briefcase", sortOrder: 50, active: true },
  { name: "文旅消费", icon: "utensils", sortOrder: 60, active: true },
] as const;

export const DEFAULT_POINT_RULES = [
  { key: "publish_listing", label: "发布供需", points: 10, active: true },
  { key: "complete_match", label: "供需对接成功", points: 30, active: true },
  { key: "publish_help", label: "发布求助", points: 5, active: true },
  { key: "help_response", label: "响应求助", points: 15, active: true },
  { key: "publish_event", label: "发起活动", points: 20, active: true },
  { key: "attend_event", label: "参加活动", points: 10, active: true },
] as const;

export const DEFAULT_BADGES = [
  { key: "first_listing", name: "首发供需", description: "发布第一条供需信息" },
  { key: "connector", name: "对接达人", description: "完成三次供需对接" },
  { key: "helper", name: "热心会员", description: "成功响应求助" },
  { key: "host", name: "活动召集人", description: "成功举办活动" },
] as const;

export const ASSISTANT_PERMISSION_OPTIONS = [
  "chamber.listing.create",
  "chamber.listing.write",
  "chamber.event.create",
  "chamber.event.write",
  "chamber.message.write",
  "chamber.help.create",
] as const;
