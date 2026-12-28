import type { QueryCtx } from "../_generated/server.js";
import { components } from "../_generated/api.js";

const shared = ["product.read", "stock.read"];
const purchase = ["purchase.read", "purchase.write"];
export const grants: Record<string, string[]> = {
  warehouse: [
    ...shared,
    "operations.read",
    "operations.execute",
    "counts.read",
    "counts.apply",
    "ledger.read",
  ],
  buyer: [...shared, ...purchase],
  manager: [...shared, ...purchase, "purchase.approve"],
  sales: [...shared, "sales.read", "sales.write"],
};
export type Actor = {
  memberId: string;
  name: string;
  roles: string[];
  permissions: string[];
};
export async function identify(
  ctx: QueryCtx,
): Promise<Actor | null | undefined> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const member = await ctx.runQuery(
    components.organization.api.getMemberByIdentity,
    { identityKey: identity.tokenIdentifier },
  );
  if (member?.status !== "active") return;
  const memberId = member._id;
  const active = await ctx.runQuery(
    components.permissions.api.listMemberRoles,
    { memberId, activeOnly: true },
  );
  const roles = active
    .map((role) => role.key)
    .filter((key) => Object.hasOwn(grants, key))
    .sort();
  if (!roles.length) return;
  const candidates = [
    ...new Set([...roles.flatMap((key) => grants[key]), "product.create"]),
  ];
  const decisions = await ctx.runQuery(components.permissions.api.checkMany, {
    memberId,
    permissions: candidates,
  });
  const permissions = candidates.filter((name, index) => {
    const result = decisions[index];
    return (
      result.allowed &&
      (result.scopes.includes("all") ||
        (name.startsWith("sales.") && result.scopes.includes("self")))
    );
  });
  if (!permissions.length) return;
  return { memberId, name: member.name, roles, permissions };
}

export function devOperator(ctx: QueryCtx) {
  return (
    ctx.auth.identity.mode === "anonymous" &&
    ctx.auth.identity.actor === "admin"
  );
}
