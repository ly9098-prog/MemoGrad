"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatMonthDay,
  formatPercent,
  ratioPercent,
  trendDelta,
} from "@/lib/learner/dashboard";
import type { DashboardTrendPointV2 } from "@/lib/api/learner-types";

type TrendPeriod = 7 | 30;

export function DashboardTrend({
  points,
  previousPoints,
  days,
  totalQuestions,
  previousTotalQuestions,
  avgAccuracy,
  previousAvgAccuracy,
  summary,
  loading,
  error,
  onDaysChange,
}: {
  points: DashboardTrendPointV2[];
  previousPoints: DashboardTrendPointV2[];
  days: number;
  totalQuestions: number;
  previousTotalQuestions: number;
  avgAccuracy: number;
  previousAvgAccuracy: number;
  summary: string;
  loading: boolean;
  error: boolean;
  onDaysChange: (days: TrendPeriod) => void;
}) {
  const questionDelta = trendDelta(totalQuestions, previousTotalQuestions);
  const accuracyDelta = trendDelta(avgAccuracy, previousAvgAccuracy);
  const hasData = points.some((point) => point.questions > 0);
  const percentAvgAccuracy = ratioPercent(avgAccuracy);
  const chartData = points.map((point) => ({
    ...point,
    accuracy: ratioPercent(point.accuracy),
  }));

  return (
    <section className="rounded-[18px] border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">学习趋势</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {summary || "做题量与正确率按天汇总"}
          </p>
        </div>
        <div className="flex rounded-full border border-border bg-secondary/50 p-1">
          {([7, 30] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={days === item}
              onClick={() => onDaysChange(item)}
              className={`min-h-8 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                days === item
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {item} 天
            </button>
          ))}
        </div>
      </div>

      <p className="sr-only">
        最近 {days} 天共 {totalQuestions} 道题，正确率{" "}
        {formatPercent(percentAvgAccuracy)}；上一周期 {previousTotalQuestions} 道题
        {previousAvgAccuracy > 0
          ? `，正确率 ${formatPercent(ratioPercent(previousAvgAccuracy))}`
          : ""}
        。
      </p>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs">
        <span className="text-muted-foreground">
          题量{" "}
          <strong className="text-foreground">{totalQuestions}</strong>
          <Delta value={questionDelta.value} direction={questionDelta.direction} />
        </span>
        <span className="text-muted-foreground">
          正确率{" "}
          <strong className="text-foreground">{formatPercent(percentAvgAccuracy)}</strong>
          <Delta value={accuracyDelta.value} direction={accuracyDelta.direction} />
        </span>
        <span className="text-muted-foreground">
          上一周期题量 <strong className="text-foreground">{previousTotalQuestions}</strong>
        </span>
      </div>

      <div className="mt-4 h-[240px] w-full">
        {loading ? (
          <div className="h-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
        ) : error ? (
          <div className="grid h-full place-items-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
            趋势数据加载失败
          </div>
        ) : !hasData ? (
          <div className="grid h-full place-items-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
            完成第一次练习后，这里会出现你的学习趋势
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 4, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={formatMonthDay}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                yAxisId="questions"
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
              />
              <YAxis
                yAxisId="accuracy"
                orientation="right"
                domain={[0, 100]}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={34}
                tickFormatter={(value: number) => `${value}%`}
              />
              <Tooltip
                cursor={{ fill: "var(--secondary)", opacity: 0.6 }}
                contentStyle={{
                  borderRadius: 12,
                  border: "1px solid var(--border)",
                  background: "var(--card)",
                  color: "var(--foreground)",
                  fontSize: 12,
                }}
                labelFormatter={(value) => formatMonthDay(String(value))}
                formatter={(value, name) => {
                  const numeric = Number(value);
                  return name === "正确率"
                    ? [`${numeric.toFixed(1)}%`, name]
                    : [numeric, name];
                }}
              />
              <Bar
                yAxisId="questions"
                dataKey="questions"
                name="题量"
                fill="var(--primary)"
                opacity={0.28}
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
              />
              <Line
                yAxisId="accuracy"
                type="monotone"
                dataKey="accuracy"
                name="正确率"
                stroke="var(--primary)"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 3 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {previousPoints.length > 0 ? (
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
          已对比上一周期（{previousPoints.length} 天）数据。
        </p>
      ) : null}
    </section>
  );
}

function Delta({
  value,
  direction,
}: {
  value: number;
  direction: "up" | "down" | "flat";
}) {
  if (direction === "flat") {
    return <span className="ml-1.5 text-muted-foreground">持平</span>;
  }
  const sign = direction === "up" ? "+" : "";
  return (
    <span
      className={`ml-1.5 ${direction === "up" ? "text-success" : "text-destructive"}`}
    >
      {sign}
      {value.toFixed(1)}%
    </span>
  );
}