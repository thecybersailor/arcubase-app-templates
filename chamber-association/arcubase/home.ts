import { query } from "./_generated/server.js";
import { requireVerifiedMember } from "./lib/authz.js";

export const workspace = query({
  args: {},
  handler: async (ctx) => {
    const { actor, profile } = await requireVerifiedMember(ctx);
    const [banners, listings, events, news, helps, matches] = await Promise.all([
      ctx.db
        .query("banners")
        .withIndex("by_active_sort", (q) => q.eq("active", true))
        .collect(),
      ctx.db
        .query("listings")
        .withIndex("by_status_updated", (q) => q.eq("status", "published"))
        .collect(),
      ctx.db
        .query("events")
        .withIndex("by_status_starts", (q) => q.eq("status", "published"))
        .collect(),
      ctx.db
        .query("newsPosts")
        .withIndex("by_status_published", (q) => q.eq("status", "published"))
        .collect(),
      ctx.db
        .query("helpRequests")
        .withIndex("by_status", (q) => q.eq("status", "published"))
        .collect(),
      ctx.db
        .query("listingMatches")
        .withIndex("by_status", (q) => q.eq("status", "completed"))
        .collect(),
    ]);

    return {
      profile,
      banners: banners.sort((a, b) => a.sortOrder - b.sortOrder),
      hotListings: listings
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
          return b.updatedAt - a.updatedAt;
        })
        .slice(0, 8),
      upcomingEvents: events.sort((a, b) => a.startsAt - b.startsAt).slice(0, 6),
      news: news
        .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
        .slice(0, 5),
      urgentHelp: helps.filter((h) => h.urgent).slice(0, 5),
      completedMatches: matches.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)).slice(0, 5),
      memberId: actor.member._id,
    };
  },
});
