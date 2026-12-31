import type { FunctionResult } from "arcubase/server";
import type { DataScope } from "@arcubase-packages/permissions";
import { businessError } from "arcubase/server";
import type { QueryCtx, MutationCtx } from "../_generated/server.js";
import { components } from "../_generated/api.js";
import { NOT_FOUND_OR_FORBIDDEN, type ChamberPermission } from "./constants.js";

type Member = NonNullable<FunctionResult<typeof components.organization.api.getMember>>;
export type MemberId = Member["_id"];

type ActorCtx = Pick<QueryCtx, "auth" | "runQuery" | "db">;

export interface ResolvedActor {
  identityKey: string;
  member: Member;
  actingAsMemberId: MemberId;
  isAssistant: boolean;
  principalMemberId?: MemberId;
}

export interface ExpandedScope {
  all: boolean;
  scopes: DataScope[];
  allowedOwnerIds: Set<string>;
}

export async function resolveActor(ctx: ActorCtx): Promise<ResolvedActor> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw businessError("请先登录");
  }
  const member = await ctx.runQuery(components.organization.api.getMemberByIdentity, {
    identityKey: identity.tokenIdentifier,
  });
  if (!member) {
    throw businessError("当前账号尚未绑定组织成员，请联系管理员");
  }
  if (member.status !== "active") {
    throw businessError("该组织成员已离职，无权访问系统");
  }
  return {
    identityKey: identity.tokenIdentifier,
    member,
    actingAsMemberId: member._id,
    isAssistant: false,
  };
}

export async function requirePermission(
  ctx: Pick<QueryCtx, "runQuery">,
  actor: ResolvedActor,
  permission: ChamberPermission,
): Promise<ExpandedScope> {
  const decision = await ctx.runQuery(components.permissions.api.check, {
    memberId: actor.member._id,
    permission,
  });
  if (!decision.allowed) {
    throw businessError("无权执行此操作");
  }
  return expandScopes(ctx, actor.member._id, decision.scopes);
}

export async function expandScopes(
  ctx: Pick<QueryCtx, "runQuery">,
  memberId: MemberId,
  scopes: readonly DataScope[],
): Promise<ExpandedScope> {
  if (scopes.includes("all")) {
    return { all: true, scopes: [...scopes], allowedOwnerIds: new Set([memberId]) };
  }
  const allowed = new Set<string>([memberId]);
  const member = await ctx.runQuery(components.organization.api.getMember, { memberId });
  const memberDepts = await ctx.runQuery(components.organization.api.getMemberDepartments, { memberId });
  const deptIds = new Set<NonNullable<Member["departmentId"]>>();
  if (member?.departmentId) {
    deptIds.add(member.departmentId);
  } else {
    for (const rel of memberDepts) deptIds.add(rel.departmentId);
  }

  for (const scope of scopes) {
    if (scope === "self") {
      allowed.add(memberId);
    } else if (scope === "department" || scope === "department_tree") {
      const includeSubtree = scope === "department_tree";
      for (const departmentId of deptIds) {
        const memberIds = await ctx.runQuery(components.organization.api.getDepartmentMembers, {
          departmentId,
          includeSubtree,
        });
        for (const id of memberIds) allowed.add(id);
      }
      const ledMemberIds = await ctx.runQuery(components.organization.api.getLedDepartmentMembers, {
        memberId,
      });
      for (const id of ledMemberIds) allowed.add(id);
    } else if (scope === "subordinates") {
      const subIds = await ctx.runQuery(components.organization.api.getSubordinates, { memberId });
      for (const id of subIds) allowed.add(id);
    }
  }
  return { all: false, scopes: [...scopes], allowedOwnerIds: allowed };
}

export function isOwnerInScope(scope: ExpandedScope, ownerMemberId: string | null): boolean {
  if (scope.all) return true;
  if (ownerMemberId === null) return false;
  return scope.allowedOwnerIds.has(ownerMemberId);
}

export function assertOwnerInScope(scope: ExpandedScope, ownerMemberId: string | null): void {
  if (!isOwnerInScope(scope, ownerMemberId)) {
    throw businessError(NOT_FOUND_OR_FORBIDDEN);
  }
}

export async function getProfileByMemberId(ctx: Pick<QueryCtx, "db">, memberId: string) {
  return ctx.db
    .query("memberProfiles")
    .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
    .first();
}

export async function requireVerifiedMember(ctx: ActorCtx): Promise<{
  actor: ResolvedActor;
  profile: NonNullable<Awaited<ReturnType<typeof getProfileByMemberId>>>;
}> {
  const actor = await resolveActor(ctx);
  const profile = await getProfileByMemberId(ctx, actor.member._id);
  if (!profile || !profile.verified) {
    throw businessError("请先完成实名认证后再使用核心功能");
  }
  return { actor, profile };
}

export async function writeAudit(
  ctx: MutationCtx,
  actorMemberId: string,
  action: string,
  targetType: string,
  targetId: string,
  detail?: string,
) {
  await ctx.db.insert("auditLogs", {
    actorMemberId,
    action,
    targetType,
    targetId,
    detail,
    createdAt: Date.now(),
  });
}
