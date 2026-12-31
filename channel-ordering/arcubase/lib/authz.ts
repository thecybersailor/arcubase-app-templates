import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import { components } from "../_generated/api.js";
import { check } from "./errors.js";

export type Ctx = QueryCtx | MutationCtx;

export const grants = {
  distributor_admin: [
    "analytics.read",
    "orders.read",
    "orders.write",
    "orders.fulfill",
    "orders.receive",
    "events.read",
    "events.write",
    "retail.read",
    "retail.write",
    "purchases.read",
    "purchases.write",
    "inventory.read",
    "counts.read",
    "counts.write",
    "ledger.read",
    "products.read",
    "products.write",
    "parties.read",
    "parties.write",
    "settings.write",
  ],
  warehouse_staff: [
    "analytics.read",
    "orders.read",
    "orders.fulfill",
    "purchases.read",
    "purchases.write",
    "inventory.read",
    "counts.read",
    "counts.write",
    "ledger.read",
    "products.read",
    "parties.read",
  ],
  store_manager: [
    "orders.read",
    "orders.write",
    "orders.receive",
    "events.read",
    "retail.read",
    "retail.write",
    "inventory.read",
    "counts.read",
    "counts.write",
    "ledger.read",
    "products.read",
    "parties.read",
  ],
} as const;

export type RoleKey = keyof typeof grants;

export type Actor = {
  memberId: string;
  name: string;
  roles: string[];
  permissions: string[];
  partyId: Id<"parties"> | null;
  partyKind: Doc<"parties">["kind"] | null;
  partyName: string | null;
};

export function devOperator(ctx: QueryCtx) {
  return (
    ctx.auth.identity.mode === "anonymous" &&
    ctx.auth.identity.actor === "admin"
  );
}

export async function identify(ctx: QueryCtx): Promise<Actor | null | undefined> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const member = await ctx.runQuery(
    components.organization.api.getMemberByIdentity,
    { identityKey: identity.tokenIdentifier },
  );
  if (member?.status !== "active") return undefined;

  const memberId = member._id;
  const active = await ctx.runQuery(
    components.permissions.api.listMemberRoles,
    { memberId, activeOnly: true },
  );
  const roles = active
    .map((role) => role.key)
    .filter((key) => Object.hasOwn(grants, key))
    .sort();
  if (!roles.length) return undefined;

  const candidates = [
    ...new Set(roles.flatMap((key) => [...grants[key as RoleKey]])),
  ];
  const decisions = await ctx.runQuery(components.permissions.api.checkMany, {
    memberId,
    permissions: candidates,
  });
  const permissions = candidates.filter((_, index) => {
    const result = decisions[index];
    return result.allowed && result.scopes.includes("all");
  });
  if (!permissions.length) return undefined;

  const binding = await ctx.db
    .query("memberParties")
    .withIndex("by_member", (q) => q.eq("memberId", memberId))
    .first();
  const party = binding ? await ctx.db.get("parties", binding.partyId) : null;

  return {
    memberId,
    name: member.name,
    roles,
    permissions,
    partyId: party?._id ?? null,
    partyKind: party?.kind ?? null,
    partyName: party?.name ?? null,
  };
}

export function requirePermission(actor: Actor, permission: string | null) {
  if (permission && !actor.permissions.includes(permission)) {
    check(false, "当前岗位无权执行该操作", "FORBIDDEN");
  }
}

export function isStoreScoped(actor: Actor) {
  return actor.partyKind === "store" && actor.partyId !== null;
}

export function requirePartyAccess(actor: Actor, partyId: Id<"parties">) {
  if (isStoreScoped(actor) && actor.partyId !== partyId) {
    check(false, "当前账号仅可访问所属门店的数据", "FORBIDDEN");
  }
}
