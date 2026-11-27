"use client";

import { useMemo, useState } from "react";
import { Box, Grid2X2, Mountain } from "lucide-react";
import { SKYLINE_PALETTE, buildSkylineModel } from "@/lib/skyline";
import { chinaDateString } from "@/lib/time";
import type { TrendPoint } from "@/lib/api/learner-types";
import { SkylineCanvas } from "@/components/dashboard/skyline-canvas";
import { LearnerCard, LearnerCardHeader, LearnerSegmented } from "../ui/learner-ui";

type SkylineView = "2d" | "3d";

/**
 * Learner annual practice relief. Uses the admin dashboard's shared skyline
 * engine (same geometry, palette, drag/keyboard behaviour) with practice
 * volume as the counted unit.
 */
export function DashboardHeatmap({
  points,
  loading,
  error,
}: {
  points: TrendPoint[];
  loading: boolean;
  error: boolean;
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
  const hasData = model.coveredDays > 0;

  return (
    <LearnerCard className="flex h-full flex-col bg-[linear-gradient(160deg,#f3f9fd,#ffffff_58%)]">
      <LearnerCardHeader
        title="练习地形"
        description="近一年 · 每一格是一天，做题量堆成地形"
        action={
          <LearnerSegmented
            ariaLabel="练习地形视角"
            value={view}
            onChange={setView}
            items={[
              { value: "2d", label: "2D", icon: <Grid2X2 className="h-3.5 w-3.5" aria-hidden="true" /> },
              { value: "3d", label: "3D", icon: <Box className="h-3.5 w-3.5" aria-hidden="true" /> },
            ]}
          />
        }
      />
      <div className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <strong className="text-[40px] font-medium leading-[1.05] tracking-[-0.035em] tabular-nums text-foreground">
          {hasData ? model.total.toLocaleString("zh-CN") : "—"}
        </strong>
        <span className="text-xs text-muted-foreground">道题 · 全年</span>
      </div>

      {loading && !hasData ? (
        <div className="mt-3 min-h-[280px] flex-1 animate-pulse rounded-xl bg-secondary/50 motion-reduce:animate-none" role="status" aria-label="正在读取年度练习记录" />
      ) : error ? (
        <div className="mt-3 grid min-h-[280px] flex-1 place-items-center text-xs text-muted-foreground">
          练习地形加载失败，稍后重试
        </div>
      ) : !hasData ? (
        <div className="mt-3 grid min-h-[280px] flex-1 place-items-center text-center text-xs leading-5 text-muted-foreground">
          <span className="inline-flex flex-col items-center gap-2">
            <Mountain className="h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
            完成练习后，这里会生长出你的年度地形
          </span>
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-5 text-muted-foreground">
            <span className="tabular-nums">{from} — {to}</span>
            <span>按上海自然日统计</span>
          </div>
          <div className="relative mt-1 min-h-[280px] flex-1">
            <SkylineCanvas
              cells={model.cells}
              weeks={model.weeks}
              peak={model.peak}
              view={view}
              selectedDate={activeDate}
              onPreview={(date) => setActiveDate(date)}
              onSelect={(date) => setActiveDate(date)}
              onClear={() => setActiveDate(null)}
              resetSignal={resetSignal}
              className={`block h-full w-full touch-pan-y rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                view === "3d" ? "cursor-grab active:cursor-grabbing" : ""
              }`}
              ariaLabel={`近一年做题量地形，${model.coveredDays} 天记录。方向键逐日查看，Home 和 End 跳到首尾日期，点按选择日期查看当天题量`}
              fallbackText="当前浏览器无法显示练习地形"
            />
          </div>
          <div className="grid min-h-7 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-xs leading-5 text-muted-foreground">
            <span>{selected ? selected.date : "选择日期查看当天记录"}</span>
            <strong className="font-medium tabular-nums text-foreground">
              {selected
                ? selected.count == null
                  ? "未返回数据"
                  : `${selected.count.toLocaleString("zh-CN")} 道题${
                      selectedPoint && selected.count > 0
                        ? ` · 正确率 ${Math.round(selectedPoint.accuracy * 100)}%`
                        : ""
                    }`
                : "—"}
            </strong>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-5 text-muted-foreground">
            <span>
              <strong className="font-medium text-foreground">{model.activeDays}</strong> 天有练习
              <span className="mx-2 text-border">/</span>
              单日最高 <strong className="font-medium text-foreground">{model.peak.toLocaleString("zh-CN")}</strong> 道题
              {model.peakDate ? ` · ${model.peakDate.slice(5)}` : ""}
            </span>
            <span className="flex items-center gap-1" aria-label="颜色由浅到深表示每日做题量由少到多">
              <span className="mr-1">少</span>
              {SKYLINE_PALETTE.map((color) => (
                <i key={color} className="h-[9px] w-[9px] rounded-[2px]" style={{ backgroundColor: color }} aria-hidden="true" />
              ))}
              <span className="ml-1">多</span>
            </span>
          </div>
          <div className="mt-2 flex min-h-7 items-center justify-between gap-2 text-[11px] leading-5 text-muted-foreground/80">
            <span className="hidden sm:inline">拖动旋转 · 双击复位 · 方向键逐日查看</span>
            <button
              type="button"
              onClick={() => setResetSignal((value) => value + 1)}
              className="inline-flex min-h-7 items-center gap-1 rounded px-1 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              复位视角
            </button>
          </div>
        </>
      )}
    </LearnerCard>
  );
}