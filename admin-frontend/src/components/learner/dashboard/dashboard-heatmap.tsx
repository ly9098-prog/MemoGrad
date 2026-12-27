"use client";

import { memo, useMemo, useState } from "react";
import { Box, Grid2X2, RotateCcw } from "lucide-react";
import { SKYLINE_PALETTE, buildSkylineModel } from "@/lib/skyline";
import { ratioPercent } from "@/lib/learner/dashboard";
import { chinaDateString } from "@/lib/time";
import type { TrendPoint } from "@/lib/api/learner-types";
import { SkylineCanvas } from "@/components/dashboard/skyline-canvas";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { LearnerCardHeader, LearnerEmpty, LearnerSegmented } from "../ui/learner-ui";
import styles from "./dashboard.module.css";

type SkylineView = "2d" | "3d";

/**
 * Learner annual practice relief. Uses the admin dashboard's shared skyline
 * engine (same geometry, palette, drag/keyboard behaviour) with practice
 * volume as the counted unit.
 */
export const DashboardHeatmap = memo(function DashboardHeatmap({
  points,
  loading,
  error,
  hasRecentPractice,
}: {
  points: TrendPoint[];
  loading: boolean;
  error: boolean;
  hasRecentPractice: boolean;
}) {
  const [view, setView] = useState<SkylineView>("3d");
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const to = chinaDateString(0);
  const from = chinaDateString(-364);
  const model = useMemo(
    () => buildSkylineModel(points.map((point) => ({ date: point.date, count: point.questions })), from, to),
    [points, from, to],
  );
  const byDate = useMemo(() => new Map(points.map((point) => [point.date, point])), [points]);
  const selected = model.cells.find((cell) => cell.inRange && cell.date === activeDate);
  const selectedPoint = selected ? byDate.get(selected.date) : undefined;
  const hasData = model.activeDays > 0;

  return (
    <section className="flex min-w-0 flex-col">
      <LearnerCardHeader
        title="练习地形"
        className="min-h-10 items-center"
        action={hasData && (
          <LearnerSegmented
            className={styles.switches}
            ariaLabel="练习地形视角"
            value={view}
            onChange={setView}
            items={[
              { value: "2d", label: "2D", icon: <Grid2X2 size={14} aria-hidden /> },
              { value: "3d", label: "3D", icon: <Box size={14} aria-hidden /> },
            ]}
          />
        )}
      />
      {hasData ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" title={from + " 至 " + to + "（上海时间）"}>
            <span>近一年 <strong className="mx-1 text-lg font-medium text-foreground"><AnimatedNumber value={model.total} format={{ maximumFractionDigits: 0 }} /></strong> 题</span>
            <span>练习 <AnimatedNumber value={model.activeDays} format={{ maximumFractionDigits: 0 }} /> 天</span>
            <span title={model.peakDate ?? undefined}>单日最高 <AnimatedNumber value={model.peak} format={{ maximumFractionDigits: 0 }} /> 题</span>
          </div>
          <div className="relative min-h-[212px] flex-1">
            <SkylineCanvas
              cells={model.cells}
              weeks={model.weeks}
              peak={model.peak}
              view={view}
              selectedDate={activeDate}
              onPreview={setActiveDate}
              onSelect={setActiveDate}
              onClear={() => setActiveDate(null)}
              resetSignal={resetSignal}
              className={`absolute inset-0 block h-full w-full touch-pan-y rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                view === "3d" ? "cursor-grab active:cursor-grabbing" : ""
              }`}
              ariaLabel={`近一年做题量地形，${model.coveredDays} 天记录。方向键逐日查看，Home 和 End 跳到首尾日期，点按选择日期查看当天题量`}
              fallbackText="当前浏览器无法显示练习地形"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs leading-5 text-muted-foreground">
            <span aria-live="polite">
              {selected ? (
                <>
                  {selected.date} · {selected.count == null ? "未返回数据" : <><AnimatedNumber value={selected.count} format={{ maximumFractionDigits: 0 }} /> 题</>}
                  {selectedPoint && selectedPoint.questions > 0 && <> · 正确率 <AnimatedNumber value={ratioPercent(selectedPoint.accuracy)} suffix="%" format={{ maximumFractionDigits: 1 }} /></>}
                </>
              ) : view === "3d" ? "拖动旋转，点按查看每日记录" : "点按或用方向键查看每日记录"}
            </span>
            <div className="ml-auto flex min-h-8 items-center gap-3">
              <span className="flex items-center gap-1" aria-label="每日做题量由少到多">
                少
                {SKYLINE_PALETTE.map((color) => (
                  <i key={color} className="size-2.5 rounded-[2px]" style={{ backgroundColor: color }} aria-hidden />
                ))}
                多
              </span>
              {view === "3d" && (
                <button
                  type="button"
                  aria-label="复位视角"
                  title="复位视角"
                  onClick={() => setResetSignal((value) => value + 1)}
                  className="grid size-8 place-items-center rounded-lg hover:bg-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcw size={15} aria-hidden />
                </button>
              )}
            </div>
          </div>
        </>
      ) : loading ? (
        <div role="status" aria-label="正在加载年度记录" className="mt-4 min-h-[315px] animate-pulse rounded-xl bg-secondary/50 motion-reduce:animate-none" />
      ) : (
        <LearnerEmpty
          className="flex-1"
          icon={<Box size={20} aria-hidden />}
          title={error ? "练习地形加载失败" : hasRecentPractice ? "年度统计暂未更新" : "近一年还没有练习记录"}
          description={error ? undefined : "每一格代表一天，练习的题目越多，地形越高。"}
        />
      )}
    </section>
  );
});
