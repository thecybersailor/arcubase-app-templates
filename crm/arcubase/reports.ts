import { query } from "./_generated/server.js";
import { isOwnerInScope, requirePermission, resolveActor } from "./lib/authz.js";
import { getMemberNameMap, getSortedStages } from "./lib/helpers.js";

export const summary = query({
  args: {},
  handler: async (ctx) => {
    const actor = await resolveActor(ctx);
    const scope = await requirePermission(ctx, actor, "crm.report.read");

    const [allLeads, stages, lostReasons, memberMap] = await Promise.all([
      ctx.db.query("leads").collect(),
      getSortedStages(ctx),
      ctx.db.query("lostReasons").collect(),
      getMemberNameMap(ctx),
    ]);

    const visible = allLeads.filter(
      (l) => l.ownerMemberId !== null && isOwnerInScope(scope, l.ownerMemberId),
    );
    const opps = visible.filter((l) => l.type === "opportunity");
    const openOpps = opps.filter((l) => l.status === "open");
    const wonOpps = opps.filter((l) => l.status === "won");
    const lostOpps = opps.filter((l) => l.status === "lost");

    const openAmount = openOpps.reduce((sum, l) => sum + l.expectedAmount, 0);
    const weightedAmount = openOpps.reduce(
      (sum, l) => sum + Math.round((l.expectedAmount * l.probability) / 100),
      0,
    );
    const wonAmount = wonOpps.reduce((sum, l) => sum + l.expectedAmount, 0);
    const closedTotal = wonOpps.length + lostOpps.length;
    const winRate = closedTotal > 0 ? Math.round((wonOpps.length / closedTotal) * 100) : 0;

    const stageFunnel = stages
      .filter((s) => s.active)
      .map((s) => {
        const items = opps.filter((l) => l.stageId === s._id && (s.isWon ? l.status === "won" : l.status === "open"));
        return {
          stageId: s._id,
          name: s.name,
          isWon: s.isWon,
          count: items.length,
          amount: items.reduce((sum, l) => sum + l.expectedAmount, 0),
        };
      });

    const ownerStatsMap = new Map<
      string,
      { memberId: string; name: string; openCount: number; openAmount: number; wonCount: number; wonAmount: number }
    >();
    for (const opp of opps) {
      if (!opp.ownerMemberId) continue;
      const key = opp.ownerMemberId as string;
      const cur = ownerStatsMap.get(key) ?? {
        memberId: key,
        name: memberMap.get(opp.ownerMemberId)?.name ?? "未知成员",
        openCount: 0,
        openAmount: 0,
        wonCount: 0,
        wonAmount: 0,
      };
      if (opp.status === "open") {
        cur.openCount += 1;
        cur.openAmount += opp.expectedAmount;
      } else if (opp.status === "won") {
        cur.wonCount += 1;
        cur.wonAmount += opp.expectedAmount;
      }
      ownerStatsMap.set(key, cur);
    }

    const reasonMap = new Map(lostReasons.map((r) => [r._id, r.name]));
    const lostCountMap = new Map<string, number>();
    for (const l of lostOpps) {
      const label = l.lostReasonId ? reasonMap.get(l.lostReasonId) ?? "其他" : "未填原因";
      lostCountMap.set(label, (lostCountMap.get(label) ?? 0) + 1);
    }

    return {
      kpi: {
        leadCount: visible.filter((l) => l.type === "lead" && l.status === "open").length,
        openOppCount: openOpps.length,
        openAmount,
        weightedAmount,
        wonCount: wonOpps.length,
        wonAmount,
        lostCount: lostOpps.length,
        winRate,
      },
      stageFunnel,
      ownerRanking: [...ownerStatsMap.values()].sort(
        (a, b) => b.wonAmount - a.wonAmount || b.openAmount - a.openAmount,
      ),
      lostReasons: [...lostCountMap.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    };
  },
});
