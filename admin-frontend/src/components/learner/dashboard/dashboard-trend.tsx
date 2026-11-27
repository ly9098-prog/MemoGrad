"use client";

import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatMonthDay,
  formatPercent,
  ratioPercent,
  trendDelta,
} from "@/lib/learner/dashboard";
import type { DashboardTrendPointV2 } from "@/lib/api/learner-types";
import { ChartLine } from "@/components/charts/chart-line";
import { LearnerCard, LearnerCardHeader, LearnerSegmented } from "../ui/learner-ui";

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
  leading,
  className,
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
  leading?: ReactNode;
  className?: string;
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
    <LearnerCard className={cn("flex h-full flex-col", className)}>
      <LearnerCardHeader
        title="学习趋势"
        description={summary || "做题量与正确率按天汇总"}
        action={
          <LearnerSegmented
            ariaLabel="趋势周期"
            value={days as TrendPeriod}
            onChange={(value) => onDaysChange(value)}
            items={[
              { value: 7, label: "7 天" },
              { value: 30, label: "30 天" },
            ]}
          />
        }
      />

      <p className="sr-only">
        最近 {days} 天共 {totalQuestions} 道题，正确率{" "}
        {formatPercent(percentAvgAccuracy)}；上一周期 {previousTotalQuestions} 道题
        {previousAvgAccuracy > 0
          ? `，正确率 ${formatPercent(ratioPercent(previousAvgAccuracy))}`
          : ""}
        。
      </p>

      {leading ? <div className="mt-5">{leading}</div> : null}

      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border/60 pt-4 text-[11px] leading-5 text-muted-foreground">
        <span className="tabular-nums">近 {days} 天</span>
        <span className="flex items-baseline gap-1.5">
          <strong className="text-[17px] font-medium tabular-nums leading-none text-foreground">
            {totalQuestions.toLocaleString("zh-CN")}
          </strong>
          <span>题</span>
          <TrendChip value={questionDelta.value} direction={questionDelta.direction} />
        </span>
        <span className="flex items-baseline gap-1.5">
          <strong className="text-[17px] font-medium tabular-nums leading-none text-foreground">
            {formatPercent(percentAvgAccuracy)}
          </strong>
          <span>正确率</span>
          <TrendChip value={accuracyDelta.value} direction={accuracyDelta.direction} />
        </span>
        <span className="ml-auto tabular-nums">上一周期 {previousTotalQuestions} 题</span>
      </div>

      <div className="mt-4 h-[240px] w-full">
        {loading ? (
          <div className="h-full animate-pulse rounded-xl bg-secondary/50 motion-reduce:animate-none" />
        ) : error ? (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">
            趋势数据加载失败
          </div>
        ) : !hasData ? (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">
            完成第一次练习后，这里会出现你的学习趋势
          </div>
        ) : (
          <ChartLine
            data={chartData}
            index="date"
            bars={[
              {
                key: "questions",
                label: "题量",
                color: "var(--primary)",
                opacity: 0.22,
                format: (value) => `${value} 题`,
              },
            ]}
            series={[
              {
                key: "accuracy",
                label: "正确率",
                color: "var(--primary)",
                axis: "right",
                area: true,
                width: 2,
                format: (value) => `${value.toFixed(1)}%`,
              },
            ]}
            height={214}
            rightDomain={[0, 100]}
            formatX={formatMonthDay}
            formatRight={(value) => `${value}%`}
            showPoints="last"
            ariaLabel={`近 ${days} 天做题量与正确率趋势，使用左右方向键查看每日数据`}
          />
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] leading-5 text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-full bg-primary/30" aria-hidden="true" />
          题量
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-0.5 w-4 rounded-full bg-primary" aria-hidden="true" />
          正确率
        </span>
        {previousPoints.length > 0 ? (
          <span className="ml-auto">已对比上一周期（{previousPoints.length} 天）数据</span>
        ) : null}
      </div>
    </LearnerCard>
  );
}

function TrendChip({
  value,
  direction,
}: {
  value: number;
  direction: "up" | "down" | "flat";
}) {
  if (direction === "flat") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-secondary/70 px-1.5 py-0.5 text-[10px] font-medium leading-4 text-muted-foreground">
        <Minus className="h-2.5 w-2.5" aria-hidden="true" />
        持平
      </span>
    );
  }
  const up = direction === "up";
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-4 tabular-nums",
        up ? "bg-success/10 text-success" : "bg-destructive-light text-destructive",
      )}
    >
      <Icon className="h-2.5 w-2.5" aria-hidden="true" />
      {up ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
}
