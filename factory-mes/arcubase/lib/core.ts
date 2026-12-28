import type { Id, TableNames } from "../_generated/dataModel.js";
import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import { components } from "../_generated/api.js";
import { check } from "./errors.js";
export type Actor = { id: string; name: string; roles: string[] };
export type Payload = Record<string, unknown>;
export const groups = {
  planner: [
    "createOrder",
    "release",
    "withdraw",
    "finish",
    "cancel",
    "deleteOrder",
    "urgent",
    "mrp",
    "releasePlan",
    "schedule",
    "sale",
  ],
  supervisor: [
    "dispatch",
    "start",
    "pause",
    "report",
    "urgent",
    "approve",
    "reject",
    "reverse",
    "finish",
    "send",
    "receive",
    "release",
  ],
  operator: ["claim", "start", "pause", "report"],
  warehouse: ["stock", "receivePurchase", "send", "receive"],
  qc: ["inspect"],
  finance: ["approve", "reject", "refreshRates"],
  sales: ["sale"],
  admin: ["master", "settings", "template"],
};
export const grants: Record<string, string[]> = Object.fromEntries(
  Object.entries(groups).map(([role, actions]) => [
    role,
    [
      "read",
      ...(role === "admin" ? new Set(Object.values(groups).flat()) : actions),
    ],
  ]),
);
export const permission = (action: string) => "mes." + action.toLowerCase();
export function text(p: Payload, key: string) {
  const v = p[key];
  check(
    typeof v === "string" && v.trim() && v.length <= 1024,
    "请填写有效的 " + key,
  );
  return v.trim();
}
export function num(p: Payload, key: string) {
  const v = p[key];
  check(typeof v === "number" && Number.isFinite(v), "无效数字 " + key);
  return v;
}
export async function id<T extends TableNames>(
  ctx: MutationCtx,
  table: T,
  value: unknown,
): Promise<Id<T>> {
  check(typeof value === "string");
  const result = await ctx.db.normalizeId(table, value);
  check(result);
  return result;
}
export function day(time: number) {
  return new Date(time + 28800000).toISOString().slice(0, 10);
}
export async function nextNo(ctx: MutationCtx, series: string) {
  const prefix = series + day(Date.now()).replaceAll("-", "");
  const row = await ctx.db
    .query("sequences")
    .withIndex("by_series", (q) => q.eq("series", prefix))
    .unique();
  const last = (row?.last ?? 0) + 1;
  if (row) await ctx.db.patch("sequences", row._id, { last });
  else await ctx.db.insert("sequences", { series: prefix, last });
  return prefix + "-" + String(last).padStart(4, "0");
}
export async function notify(
  ctx: MutationCtx,
  memberId: string,
  title: string,
) {
  await ctx.runMutation(components.inbox.api.publish, {
    sourceModule: "mes",
    dedupKey: await nextNo(ctx, "MSG"),
    recipients: [memberId],
    title,
  });
}
export async function identify(
  ctx: QueryCtx,
  action = "read",
): Promise<Actor | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const member = await ctx.runQuery(
    components.organization.api.getMemberByIdentity,
    { identityKey: identity.tokenIdentifier },
  );
  if (member?.status !== "active") return null;
  const memberId = member._id;
  const roles = (
    await ctx.runQuery(components.permissions.api.listMemberRoles, {
      memberId,
      activeOnly: true,
    })
  )
    .map((r) => r.key)
    .filter((r) => Object.hasOwn(grants, r));
  if (!roles.some((r) => grants[r].includes(action))) return null;
  const [decision] = await ctx.runQuery(components.permissions.api.checkMany, {
    memberId,
    permissions: [permission(action)],
  });
  if (
    !decision.allowed ||
    !(
      decision.scopes.includes("all") ||
      (roles.includes("operator") && decision.scopes.includes("self"))
    )
  )
    return null;
  return { id: memberId, name: member.name, roles };
}
