import type { DashboardDailyPoint } from "@/lib/api/types";
import { buildSkylineModel, type SkylineCell, type SkylineModel } from "@/lib/skyline";

export type ActivityMetric = "practice_answers" | "practice_users";
export type ActivityCell = SkylineCell;
export type ActivityModel = SkylineModel;

/**
 * Admin-specific projection over the shared skyline model: pick one business
 * metric from each daily point, then build the same week/day cells the learner
 * dashboard uses. Geometry and leveling live in `@/lib/skyline`.
 */
export function buildActivityModel(
  data: DashboardDailyPoint[],
  from: string,
  to: string,
  metric: ActivityMetric,
): ActivityModel {
  return buildSkylineModel(
    data.map((point) => ({ date: point.date, count: point[metric] })),
    from,
    to,
  );
}

export type DistributionItem = { name: string; count: number };
export type DistributionTile = DistributionItem & { x: number; y: number; width: number; height: number };

export function layoutDistribution(items: DistributionItem[]): DistributionTile[] {
  const valid = items.filter((item) => Number.isFinite(item.count) && item.count > 0)
    .sort((first, second) => second.count - first.count);
  const split = (group: DistributionItem[], left: number, top: number, width: number, height: number): DistributionTile[] => {
    if (group.length === 0) return [];
    if (group.length === 1) return [{ ...group[0], x: left, y: top, width, height }];
    const total = group.reduce((sum, item) => sum + item.count, 0);
    let subtotal = group[0].count;
    let cut = 1;
    while (cut < group.length - 1 && Math.abs(subtotal + group[cut].count - total / 2) < Math.abs(subtotal - total / 2)) {
      subtotal += group[cut].count;
      cut += 1;
    }
    const share = subtotal / total;
    if (width >= height) return [
      ...split(group.slice(0, cut), left, top, width * share, height),
      ...split(group.slice(cut), left + width * share, top, width * (1 - share), height),
    ];
    return [
      ...split(group.slice(0, cut), left, top, width, height * share),
      ...split(group.slice(cut), left, top + height * share, width, height * (1 - share)),
    ];
  };
  return split(valid, 0, 0, 100, 100);
}
