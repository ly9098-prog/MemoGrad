"use client";

import { useMemo } from "react";
import {
  buildHeatmapWeeks,
  heatmapMonthLabels,
  ratioPercent,
} from "@/lib/learner/dashboard";
import type { TrendPoint } from "@/lib/api/learner-types";

const LEVEL_CLASS = {
  0: "bg-secondary",
  1: "bg-primary/20",
  2: "bg-primary/40",
  3: "bg-primary/65",
  4: "bg-primary",
} as const;

export function DashboardHeatmap({
  points,
  loading,
  error,
}: {
  points: TrendPoint[];
  loading: boolean;
  error: boolean;
}) {
  const weeks = useMemo(() => buildHeatmapWeeks(points), [points]);
  const monthLabels = useMemo(() => heatmapMonthLabels(weeks), [weeks]);
  const total = points.reduce((sum, point) => sum + point.questions, 0);

  return (
    <section className="rounded-[18px] border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">学习热力图</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            最近一年共 {total.toLocaleString("zh-CN")} 道题
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>少</span>
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span
              key={level}
              className={`h-3 w-3 rounded-[3px] ${LEVEL_CLASS[level]}`}
              aria-hidden="true"
            />
          ))}
          <span>多</span>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 h-[118px] animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      ) : error ? (
        <div className="mt-4 grid h-[118px] place-items-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
          热力图加载失败
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto pb-1">
          <div className="min-w-[720px]">
            <div className="relative ml-7 h-4">
              {monthLabels.map((item) => (
                <span
                  key={`${item.index}-${item.label}`}
                  className="absolute text-[10px] leading-4 text-muted-foreground"
                  style={{ left: `${(item.index / weeks.length) * 100}%` }}
                >
                  {item.label}
                </span>
              ))}
            </div>
            <div className="flex gap-[3px]">
              <div className="mr-1 flex w-6 flex-col justify-between py-[1px] text-[10px] text-muted-foreground">
                <span>一</span>
                <span>四</span>
                <span>日</span>
              </div>
              {weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="flex flex-col gap-[3px]">
                  {week.map((day, dayIndex) => {
                    if (!day) {
                      return (
                        <span
                          key={`${weekIndex}-${dayIndex}`}
                          className="h-3 w-3 rounded-[3px] opacity-0"
                          aria-hidden="true"
                        />
                      );
                    }
                    return (
                      <span
                        key={day.date}
                        className={`h-3 w-3 rounded-[3px] ${LEVEL_CLASS[day.level]} transition-transform hover:scale-125 motion-reduce:transition-none`}
                        title={`${day.date}：${day.questions} 道题${
                          day.questions > 0
                            ? `，正确率 ${Math.round(ratioPercent(day.accuracy))}%`
                            : ""
                        }`}
                        aria-label={`${day.date}，${day.questions} 道题`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}