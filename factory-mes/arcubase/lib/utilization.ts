import type { Doc } from "../_generated/dataModel.js";

type Line = Pick<Doc<"lines">, "_id" | "kind">;
type Report = Pick<
  Doc<"reportLogs">,
  | "lineId"
  | "startedAt"
  | "endedAt"
  | "durationMinutes"
  | "reversed"
  | "reversalOf"
>;

export function machineUtilization(
  lines: Line[],
  reports: Report[],
  date: string,
) {
  const midnight = Date.parse(date + "T00:00:00+08:00");
  const day = 86400000;
  return lines
    .filter((line) => line.kind === "machine")
    .map(({ _id: lineId }) => {
      let milliseconds = 0,
        count = 0;
      for (const r of reports) {
        if (r.reversed || r.reversalOf || r.lineId !== lineId) continue;
        const started =
          r.startedAt ?? r.endedAt - Number(r.durationMinutes) * 60000;
        const overlap =
          Math.min(r.endedAt, midnight + day) - Math.max(started, midnight);
        if (overlap > 0) {
          milliseconds += overlap;
          count++;
        }
      }
      return {
        lineId,
        minutes: milliseconds / 60000,
        count,
        rate: (milliseconds * 100) / day,
      };
    });
}
