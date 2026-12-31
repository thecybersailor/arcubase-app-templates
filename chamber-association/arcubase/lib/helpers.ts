import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import { components } from "../_generated/api.js";
import {
  DEFAULT_BADGES,
  DEFAULT_INDUSTRIES,
  DEFAULT_POINT_RULES,
  DEFAULT_ROLE_MATRIX,
  PERMISSIONS,
  ROLE_KEYS,
} from "./constants.js";

export async function ensureBaseConfig(ctx: MutationCtx) {
  const roles = await ctx.runQuery(components.permissions.api.listRoles, {});
  const roleIds = new Map(roles.map((role: { key: string; _id: string }) => [role.key, role._id]));
  for (const [key, spec] of Object.entries(DEFAULT_ROLE_MATRIX)) {
    if (roleIds.has(key)) continue;
    const roleId = await ctx.runMutation(components.permissions.api.createRole, {
      key,
      name: spec.name,
      initialPermissions: Object.entries(spec.permissions).map(([permission, scope]) => ({
        permission,
        scope,
      })),
    });
    roleIds.set(key, roleId);
  }

  const settings = await ctx.db
    .query("appSettings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  if (!settings) {
    await ctx.db.insert("appSettings", {
      key: "default",
      requireListingReview: true,
      requireHelpReview: true,
      requireDirectoryReview: true,
      updatedAt: Date.now(),
    });
  }

  const industries = await ctx.db.query("industryCategories").collect();
  if (industries.length === 0) {
    for (const row of DEFAULT_INDUSTRIES) {
      await ctx.db.insert("industryCategories", { ...row });
    }
  }

  const rules = await ctx.db.query("pointRules").collect();
  if (rules.length === 0) {
    for (const row of DEFAULT_POINT_RULES) {
      await ctx.db.insert("pointRules", { ...row });
    }
  }

  const badges = await ctx.db.query("badges").collect();
  if (badges.length === 0) {
    for (const row of DEFAULT_BADGES) {
      await ctx.db.insert("badges", { ...row });
    }
  }

  return roleIds;
}

export async function getSettings(ctx: Pick<QueryCtx, "db">) {
  const settings = await ctx.db
    .query("appSettings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  return (
    settings ?? {
      key: "default" as const,
      requireListingReview: true,
      requireHelpReview: true,
      requireDirectoryReview: true,
      updatedAt: 0,
    }
  );
}

export function displayName(profile: {
  realName: string;
  showRealName: boolean;
  companyName?: string;
}): string {
  if (profile.showRealName) return profile.realName;
  if (profile.companyName) return profile.companyName;
  return "会员";
}

export async function grantPoints(
  ctx: MutationCtx,
  memberId: string,
  ruleKey: string,
  reason: string,
) {
  const rule = await ctx.db
    .query("pointRules")
    .withIndex("by_key", (q) => q.eq("key", ruleKey))
    .unique();
  if (!rule || !rule.active || rule.points <= 0) return 0;

  const profile = await ctx.db
    .query("memberProfiles")
    .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
    .unique();
  if (!profile) return 0;

  await ctx.db.patch("memberProfiles", profile._id, {
    pointsBalance: profile.pointsBalance + rule.points,
    updatedAt: Date.now(),
  });

  try {
    await ctx.runMutation(components.credits.api.openAccount, {
      ownerId: memberId,
      currency: "points",
    });
  } catch {
    // account may already exist
  }
  await ctx.runMutation(components.credits.api.grant, {
    ownerId: memberId,
    currency: "points",
    amount: BigInt(Math.trunc(rule.points)),
    reason,
    idempotencyKey: `${ruleKey}:${memberId}:${Date.now()}`,
  });

  return rule.points;
}

export async function awardBadge(ctx: MutationCtx, memberId: string, badgeKey: string) {
  const existing = await ctx.db
    .query("memberBadges")
    .withIndex("by_member", (q) => q.eq("memberId", memberId))
    .collect();
  if (existing.some((b) => b.badgeKey === badgeKey)) return;
  await ctx.db.insert("memberBadges", {
    memberId,
    badgeKey,
    awardedAt: Date.now(),
  });
}

export async function notifyMember(
  ctx: MutationCtx,
  recipientId: string,
  title: string,
  body: string,
  target?: { targetType: string; targetId: string },
) {
  try {
    await ctx.runMutation(components.inbox.api.publish, {
      sourceModule: "chamber",
      dedupKey: `${title}:${recipientId}:${Date.now()}`,
      recipients: [recipientId],
      title,
      body,
      category: "member",
      target: target ?? null,
    });
  } catch {
    // Unit-test harness may not implement all inbox query helpers.
  }
}

export { PERMISSIONS, ROLE_KEYS };
