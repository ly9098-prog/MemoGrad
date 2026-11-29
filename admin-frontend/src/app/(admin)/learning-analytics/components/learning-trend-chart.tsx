"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { LearningDailyPoint } from "@/lib/api/types";
import { formatPercent } from "@/lib/learning-analytics";
import { clamp, niceScale } from "@/lib/charts/geometry";
import { LearningEmpty } from "./learning-detail-states";
import {
  formatLearningLongDate,
  formatLearningShortDate,
  learningTrendPeakIndex,
  learningTrendTickIndices,
} from "./learning-trend-chart-model";
import styles from "./learning-trend-chart.module.css";

const PLOT_HEIGHT = 190;
const AXIS_HEIGHT = 28;
const PAD_TOP = 22;
const PAD_RIGHT = 14;

export function LearningTrendChart({ data }: { data: LearningDailyPoint[] }) {
  const titleId = useId();
  const chartRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const peakIndex = learningTrendPeakIndex(data);
  const selectedIndex =
    activeIndex !== null && activeIndex >= 0 && activeIndex < data.length
      ? activeIndex
      : peakIndex;
  const selected = selectedIndex >= 0 ? data[selectedIndex] : null;
  const answeredTotal = data.reduce((sum, item) => sum + item.answered, 0);
  const correctTotal = data.reduce((sum, item) => sum + item.correct, 0);
  const scale = niceScale(
    0,
    Math.max(1, ...data.map((item) => item.answered)),
    3,
    { integer: true },
  );
  const padLeft =
    Math.max(10, ...scale.ticks.map((tick) => String(tick).length * 6)) + 10;
  const plotWidth = Math.max(1, width - padLeft - PAD_RIGHT);
  const plotBottom = PLOT_HEIGHT;
  const plotHeight = plotBottom - PAD_TOP;
  const slotWidth = plotWidth / Math.max(data.length, 1);
  const barWidth = Math.min(16, Math.max(3, slotWidth * 0.5));
  const xAt = (index: number) => padLeft + slotWidth * (index + 0.5);
  const yAt = (value: number) =>
    PAD_TOP +
    (1 - clamp(value, 0, scale.max) / Math.max(scale.max, 1)) * plotHeight;
  const tickIndices = learningTrendTickIndices(
    data.length,
    width < 420 ? 3 : width < 720 ? 4 : 5,
  );
  const selectedTop = selected ? yAt(selected.answered) : plotBottom;
  const liveText = selected
    ? `${formatLearningLongDate(selected.date)}，提交 ${selected.answered} 次，答对 ${selected.correct} 次，正确率 ${formatPercent(selected.accuracy)}`
    : "暂无每日答题数据";

  useEffect(() => {
    const element = chartRef.current;
    if (!element) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = Math.round(element.getBoundingClientRect().width);
        setWidth((current) => (current === next ? current : next));
      });
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const inspect = (event: PointerEvent<SVGSVGElement>) => {
    if (data.length === 0 || width <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const localX = ((event.clientX - rect.left) / rect.width) * width;
    const ratio = clamp((localX - padLeft) / Math.max(plotWidth, 1), 0, 1);
    const next = Math.min(data.length - 1, Math.floor(ratio * data.length));
    setActiveIndex(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (data.length === 0) return;
    let next: number | null | undefined;
    if (event.key === "ArrowRight") {
      next = Math.min(data.length - 1, selectedIndex + 1);
    } else if (event.key === "ArrowLeft") {
      next = Math.max(0, selectedIndex - 1);
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = data.length - 1;
    } else if (event.key === "Escape") {
      next = null;
    }
    if (next === undefined) return;
    event.preventDefault();
    setActiveIndex(next);
  };

  if (data.length === 0) {
    return <LearningEmpty text="所选范围内暂无答题记录" />;
  }

  return (
    <section className={styles.chartSection} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.srOnly}>
        每日答题趋势
      </h2>
      <header className={styles.readout}>
        <div>
          <div
            key={selected?.date}
            className={styles.selectedValue}
            data-changed={activeIndex !== null}
          >
            <strong>{selected?.answered ?? 0}</strong>
            <span>次提交</span>
          </div>
          <div className={styles.selectedMeta}>
            <strong>{selected ? formatLearningLongDate(selected.date) : "暂无"}</strong>
            <span>答对 {selected?.correct ?? 0}</span>
            <span>正确率 {formatPercent(selected?.accuracy ?? 0)}</span>
          </div>
        </div>
        <div className={styles.legend} aria-label="柱形图图例">
          <span>
            <i className={styles.legendCorrect} aria-hidden="true" />
            答对
          </span>
          <span>
            <i className={styles.legendOther} aria-hidden="true" />
            答错或未判定
          </span>
          <span>
            窗口合计 {answeredTotal.toLocaleString("zh-CN")} 次 ·{" "}
            {formatPercent(answeredTotal ? correctTotal / answeredTotal : 0)}
          </span>
        </div>
      </header>

      <div
        ref={chartRef}
        role="group"
        tabIndex={0}
        className={styles.chartFocus}
        aria-label="每日答题趋势。使用左右方向键切换日期，Home 和 End 跳到首尾，Escape 回到峰值。"
        onKeyDown={onKeyDown}
        onBlur={() => setActiveIndex(null)}
      >
        {width > 0 ? (
          <svg
            width={width}
            height={PLOT_HEIGHT + AXIS_HEIGHT}
            className={styles.svg}
            aria-hidden="true"
            onPointerMove={(event) => {
              if (event.pointerType === "mouse") inspect(event);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setActiveIndex(null);
            }}
            onPointerUp={(event) => {
              if (event.pointerType !== "mouse") inspect(event);
            }}
          >
            {scale.ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={width - PAD_RIGHT}
                  y1={yAt(tick)}
                  y2={yAt(tick)}
                  className={styles.grid}
                />
                <text
                  x={padLeft - 8}
                  y={yAt(tick) + 3}
                  textAnchor="end"
                  className={styles.axisLabel}
                >
                  {tick}
                </text>
              </g>
            ))}

            {data.map((item, index) => {
              const x = xAt(index);
              const totalHeight =
                item.answered > 0 ? plotBottom - yAt(item.answered) : 0;
              const correctHeight =
                item.answered > 0
                  ? totalHeight * clamp(item.correct / item.answered, 0, 1)
                  : 0;
              const otherHeight = Math.max(0, totalHeight - correctHeight);
              const isActive = index === selectedIndex;
              return (
                <g
                  key={item.date}
                  className={`${styles.barGroup} ${styles.grow}`}
                  data-active={isActive}
                  data-empty={item.answered === 0}
                  style={{ animationDelay: `${Math.min(index * 12, 240)}ms` }}
                >
                  {item.answered === 0 ? (
                    <circle
                      cx={x}
                      cy={plotBottom - 1}
                      r={1.5}
                      className={styles.emptyBar}
                    />
                  ) : (
                    <>
                      <rect
                        x={x - barWidth / 2}
                        y={plotBottom - totalHeight}
                        width={barWidth}
                        height={totalHeight}
                        rx={Math.min(4, barWidth / 2)}
                        className={styles.barOther}
                      />
                      {correctHeight > 0 ? (
                        <rect
                          x={x - barWidth / 2}
                          y={plotBottom - correctHeight}
                          width={barWidth}
                          height={correctHeight}
                          rx={Math.min(4, barWidth / 2)}
                          className={styles.barCorrect}
                        />
                      ) : null}
                      {otherHeight > 0 && correctHeight > 0 ? (
                        <rect
                          x={x - barWidth / 2}
                          y={plotBottom - totalHeight}
                          width={barWidth}
                          height={otherHeight}
                          rx={Math.min(4, barWidth / 2)}
                          className={styles.barOther}
                        />
                      ) : null}
                    </>
                  )}
                </g>
              );
            })}

            {selected && selected.answered > 0 ? (
              <g pointerEvents="none">
                <line
                  x1={padLeft}
                  x2={width - PAD_RIGHT}
                  y1={selectedTop}
                  y2={selectedTop}
                  className={styles.referenceLine}
                />
                <circle
                  cx={width - PAD_RIGHT}
                  cy={selectedTop}
                  r={3.5}
                  className={styles.referenceDot}
                />
              </g>
            ) : null}

            {tickIndices.map((index) => (
              <text
                key={data[index].date}
                x={xAt(index)}
                y={PLOT_HEIGHT + 18}
                textAnchor={
                  index === 0 ? "start" : index === data.length - 1 ? "end" : "middle"
                }
                className={styles.axisLabel}
              >
                {formatLearningShortDate(data[index].date)}
              </text>
            ))}
          </svg>
        ) : (
          <div style={{ height: PLOT_HEIGHT + AXIS_HEIGHT }} />
        )}
        <span className={styles.srOnly} aria-live="polite" aria-atomic="true">
          {liveText}
        </span>
      </div>
    </section>
  );
}
