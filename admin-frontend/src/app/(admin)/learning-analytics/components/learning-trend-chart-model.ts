type TrendPoint = {
  date: string;
  answered: number;
};

export function learningTrendPeakIndex(data: readonly TrendPoint[]): number {
  if (data.length === 0) return -1;
  return data.reduce(
    (highest, item, index) =>
      item.answered > data[highest].answered ? index : highest,
    0,
  );
}

export function formatLearningShortDate(value: string): string {
  const [, month, day] = value.split("-");
  return month && day ? `${Number(month)}/${Number(day)}` : value;
}

export function formatLearningLongDate(value: string): string {
  const [, month, day] = value.split("-");
  return month && day ? `${Number(month)} 月 ${Number(day)} 日` : value;
}

export function learningTrendTickIndices(count: number, maxTicks = 5): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const tickCount = Math.max(2, Math.min(maxTicks, count));
  const indices = new Set<number>();
  for (let tick = 0; tick < tickCount; tick += 1) {
    indices.add(Math.round((tick / (tickCount - 1)) * (count - 1)));
  }
  return [...indices].sort((first, second) => first - second);
}
