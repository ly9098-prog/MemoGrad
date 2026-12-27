"use client";

import { memo } from "react";

import { ArrowDownRight, ArrowUpRight, CalendarRange } from "lucide-react";
import type { DashboardTrendsV2 } from "@/lib/api/learner-types";
import { formatMonthDay, formatPercent, ratioPercent, trendDelta } from "@/lib/learner/dashboard";
import { ChartLine } from "@/components/charts/chart-line";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { LearnerCardHeader, LearnerEmpty, LearnerSegmented } from "../ui/learner-ui";
import styles from "./dashboard.module.css";

type TrendPeriod = 7 | 30;

export const DashboardTrend = memo(function DashboardTrend({
  trends,
  days,
  loading,
  error,
  onDaysChange,
}: {
  trends?: DashboardTrendsV2;
  days: TrendPeriod;
  loading: boolean;
  error: boolean;
  onDaysChange: (days: TrendPeriod) => void;
}) {
  const points = trends?.points.map((point) => ({
    ...point,
    accuracy: point.questions ? ratioPercent(point.accuracy) : null,
  })) ?? [];
  const hasData = points.some((point) => point.questions > 0);

  return (
    <section className="flex min-w-0 flex-col">
      <LearnerCardHeader
        title="学习趋势"
        className="items-center"
        action={
          <LearnerSegmented
            className={styles.switches}
            ariaLabel="趋势周期"
            value={days}
            onChange={onDaysChange}
            items={[
              { value: 7, label: "7 天" },
              { value: 30, label: "30 天" },
            ]}
          />
        }
      />
      {trends && hasData ? (
        <>
          <div className="mt-3 mb-5 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <i className="size-2.5 rounded-[3px] bg-[#76afca]" aria-hidden />
              做题量 <strong className="text-lg font-medium text-foreground"><AnimatedNumber value={trends.total_questions} format={{ maximumFractionDigits: 0 }} /></strong>
            </span>
            <span className="flex items-center gap-2">
              <i className="h-[3px] w-4 rounded-full bg-[#087969]" aria-hidden />
              正确率 <strong className="text-lg font-medium text-foreground"><AnimatedNumber value={ratioPercent(trends.avg_accuracy)} suffix="%" format={{ maximumFractionDigits: 1 }} /></strong>
            </span>
          </div>
          <ChartLine
            data={points}
            index="date"
            bars={[{
              key: "questions", label: "做题量", color: "#76afca", opacity: 0.9,
              format: (value) => value + " 题",
            }]}
            series={[{
              key: "accuracy", label: "正确率", color: "#087969", axis: "right", area: true, width: 2.5,
              format: (value) => formatPercent(value),
            }]}
            height={196}
            theme={{ track: "transparent" }}
            rightDomain={[0, 100]}
            formatX={formatMonthDay}
            formatRight={(value) => value + "%"}
            showPoints="all"
            ariaLabel={`近 ${days} 天做题量与正确率趋势，使用左右方向键查看每日数据`}
          />
          <div className="mt-4 flex min-h-[41px] flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5 text-muted-foreground">
            <span>活跃 <AnimatedNumber value={trends.active_days} format={{ maximumFractionDigits: 0 }} /> 天</span>
            <span className="sm:ml-auto">上期 <AnimatedNumber value={trends.previous_total_questions} format={{ maximumFractionDigits: 0 }} /> 题</span>
            {trends.previous_total_questions > 0 && (
              <>
                <span className="sr-only">上期正确率 {formatPercent(ratioPercent(trends.previous_avg_accuracy))}</span>
                <TrendChange label="题量" current={trends.total_questions} previous={trends.previous_total_questions} />
                <TrendChange
                  label="正确率"
                  current={ratioPercent(trends.avg_accuracy)}
                  previous={ratioPercent(trends.previous_avg_accuracy)}
                />
              </>
            )}
          </div>
        </>
      ) : loading ? (
        <div role="status" aria-label="正在加载学习趋势" className="mt-4 min-h-[315px] animate-pulse rounded-xl bg-secondary/50 motion-reduce:animate-none" />
      ) : (
        <LearnerEmpty
          className="flex-1"
          icon={<CalendarRange size={20} aria-hidden />}
          title={error ? "学习趋势加载失败" : "近 " + days + " 天还没有练习记录"}
          description={error ? undefined : "完成练习后，就能比较每天的题量和正确率。"}
        />
      )}
    </section>
  );
});

function TrendChange({ label, current, previous }: { label: string; current: number; previous: number }) {
  if (previous === 0) return <span>上期{label}为 0%</span>;
  const { value, direction } = trendDelta(current, previous);
  const up = direction === "up";
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      {label}
      {direction === "flat" ? "持平" : (
        <span className={up ? "text-success" : "text-destructive"}>
          <Icon className="inline" size={14} aria-hidden />
          <span className="sr-only">{up ? "上升" : "下降"}</span>
          <AnimatedNumber value={Math.abs(value)} suffix="%" format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }} />
        </span>
      )}
    </span>
  );
}
