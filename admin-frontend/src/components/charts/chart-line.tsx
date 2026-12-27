"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { cn } from "@/lib/utils";
import {
  areaPathFromPoints,
  clamp,
  formatCompactNumber,
  linePathFromPoints,
  niceScale,
  scaleFromBounds,
  toFiniteNumber,
  type ChartCurve,
  type ChartPoint,
} from "@/lib/charts/geometry";
import {
  chartIndexFromPointer,
  chartKeyboardIndex,
  chartTickAnchor,
  clampTooltipLeft,
} from "./chart-line-model";
import styles from "./chart-line.module.css";

export type ChartLineTheme = {
  grid?: string;
  axis?: string;
  surface?: string;
  tooltipBg?: string;
  tooltipBorder?: string;
  foreground?: string;
  muted?: string;
  accent?: string;
  track?: string;
  focus?: string;
};

export type ChartLineSeries = {
  key: string;
  label: string;
  color: string;
  axis?: "left" | "right";
  dashed?: string;
  width?: number;
  area?: boolean;
  format?: (value: number) => string;
};

export type ChartLineBar = {
  key: string;
  label: string;
  color?: string;
  opacity?: number;
  format?: (value: number) => string;
};

export type ChartLineProps<T extends object = Record<string, unknown>> = {
  data: readonly T[];
  index: string;
  series: readonly ChartLineSeries[];
  bars?: readonly ChartLineBar[];
  height?: number;
  curve?: ChartCurve;
  showGrid?: boolean;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showRightAxis?: boolean;
  leftDomain?: readonly [number, number];
  rightDomain?: readonly [number, number];
  yTicks?: number;
  integerLeft?: boolean;
  labelSize?: number;
  xTickEvery?: number;
  showPoints?: "none" | "last" | "all";
  showTooltip?: boolean;
  onActiveIndexChange?: (index: number | null) => void;
  formatLeft?: (value: number) => string;
  formatRight?: (value: number) => string;
  formatX?: (value: string) => string;
  formatTooltipLabel?: (value: string) => string;
  ariaLabel: string;
  ariaDescribedBy?: string;
  liveReadout?: boolean;
  theme?: ChartLineTheme;
  animate?: boolean;
  className?: string;
};

const TOOLTIP_WIDTH = 184;
const round = (value: number) => Math.round(value * 100) / 100;

function estimatedTextWidth(label: string, fontSize: number): number {
  let width = 0;
  for (const character of label) {
    width += /[\u2E80-\u9FFF\uFF00-\uFFEF]/.test(character)
      ? fontSize
      : fontSize * 0.6;
  }
  return width;
}

function readValue<T extends object>(datum: T, key: string): number | null {
  return toFiniteNumber((datum as unknown as Record<string, unknown>)[key]);
}

function readLabel<T extends object>(datum: T, index: string): string {
  const value = (datum as unknown as Record<string, unknown>)[index];
  return value == null ? "" : String(value);
}

function tooltipValue(value: number | null, format?: (value: number) => string): string {
  if (value === null) return "—";
  return format ? format(value) : formatCompactNumber(value);
}

/**
 * Shared SVG line chart for the admin and learner surfaces.
 *
 * The chart is deliberately dependency-free: geometry lives in
 * `@/lib/charts/geometry`, motion is CSS-only, and surfaces keep their own
 * card header and controls. That keeps both apps visually consistent without
 * nesting a second card inside the page shell.
 */
export function ChartLine<T extends object>({
  data,
  index,
  series,
  bars = [],
  height = 220,
  curve = "smooth",
  showGrid = true,
  showXAxis = true,
  showYAxis = true,
  showRightAxis = true,
  leftDomain,
  rightDomain,
  yTicks = 4,
  integerLeft = true,
  labelSize = 11,
  xTickEvery,
  showPoints = "last",
  showTooltip = true,
  onActiveIndexChange,
  formatLeft,
  formatRight,
  formatX,
  formatTooltipLabel,
  ariaLabel,
  ariaDescribedBy,
  liveReadout = true,
  theme,
  animate = true,
  className,
}: ChartLineProps<T>) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tooltipId = `${uid}-tooltip`;
  const chartRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<number | null>(null);
  const [width, setWidth] = useState(0);
  const [activeState, setActiveState] = useState<number | null>(null);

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
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const leftSeries = series.filter((item) => (item.axis ?? "left") === "left");
  const rightSeries = series.filter((item) => item.axis === "right");
  const count = data.length;
  const tickCount = Math.max(1, Math.round(yTicks));
  const formatLeftValue = formatLeft ?? formatCompactNumber;
  const formatRightValue = formatRight ?? formatCompactNumber;
  const formatXValue = formatX ?? ((value: string) => value);
  const formatTooltipValue = formatTooltipLabel ?? formatXValue;

  const leftValues = [
    ...leftSeries.flatMap((item) => data.map((datum) => readValue(datum, item.key))),
    ...bars.flatMap((bar) => data.map((datum) => readValue(datum, bar.key))),
  ].filter((value): value is number => value !== null);
  const rightValues = rightSeries
    .flatMap((item) => data.map((datum) => readValue(datum, item.key)))
    .filter((value): value is number => value !== null);

  const leftScale = leftDomain
    ? scaleFromBounds(leftDomain[0], leftDomain[1], tickCount)
    : niceScale(
        leftValues.length ? Math.min(...leftValues) : 0,
        leftValues.length ? Math.max(...leftValues) : 1,
        tickCount,
        { integer: integerLeft },
      );
  const rightScale = rightSeries.length
    ? rightDomain
      ? scaleFromBounds(rightDomain[0], rightDomain[1], tickCount)
      : niceScale(0, rightValues.length ? Math.max(...rightValues) : 1, tickCount, {
          integer: false,
        })
    : null;

  const axisHeight = showXAxis ? 26 : 0;
  const svgHeight = height + axisHeight;
  const labels = data.map((datum) => formatXValue(readLabel(datum, index)));
  const leftTickLabels = leftScale.ticks.map(formatLeftValue);
  const rightTickLabels = rightScale ? rightScale.ticks.map(formatRightValue) : [];
  const padLeft = showYAxis
    ? Math.max(labelSize, ...leftTickLabels.map((label) => estimatedTextWidth(label, labelSize)))
      + 14
    : 6;
  const padRight =
    showRightAxis && rightScale
      ? Math.max(
          labelSize,
          ...rightTickLabels.map((label) => estimatedTextWidth(label, labelSize)),
        ) + 14
      : 12;
  const plotWidth = Math.max(width - padLeft - padRight, 1);
  const plotTop = 10;
  const plotBottom = height;

  const yLeft = (value: number) =>
    round(
      plotTop
        + (1 - (value - leftScale.min) / Math.max(1e-9, leftScale.max - leftScale.min))
          * (plotBottom - plotTop),
    );
  const yRight = (value: number) =>
    rightScale
      ? round(
          plotTop
            + (1 - (value - rightScale.min) / Math.max(1e-9, rightScale.max - rightScale.min))
              * (plotBottom - plotTop),
        )
      : plotBottom;
  const xAt = (position: number) =>
    round(count <= 1 ? padLeft + plotWidth / 2 : padLeft + (position / (count - 1)) * plotWidth);

  const baselineLeft = yLeft(clamp(0, leftScale.min, leftScale.max));
  const baselineRight = rightScale
    ? yRight(clamp(0, rightScale.min, rightScale.max))
    : plotBottom;

  const lineModels = series.map((item) => {
    const useRight = item.axis === "right" && rightScale !== null;
    const yFor = useRight ? yRight : yLeft;
    const points: ChartPoint[] = data.map((datum, position) => {
      const value = readValue(datum, item.key);
      return { x: xAt(position), y: value === null ? null : yFor(value) };
    });
    const areaId = `${uid}-area-${item.key.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    return {
      item,
      points,
      areaId,
      line: linePathFromPoints(points, curve),
      area: item.area
        ? areaPathFromPoints(points, useRight ? baselineRight : baselineLeft, curve)
        : "",
    };
  });

  const barWidth = bars.length
    ? Math.min(18, Math.max(4, (plotWidth / Math.max(count, 1)) * 0.5))
    : 0;
  const barGap = bars.length > 1 ? 2 : 0;
  const barGroupWidth = bars.length * barWidth + Math.max(0, bars.length - 1) * barGap;
  const barOffset = (position: number) =>
    -barGroupWidth / 2 + barWidth / 2 + position * (barWidth + barGap);

  const pointMarks: Array<{
    key: string;
    color: string;
    x: number;
    y: number;
    halo: boolean;
  }> = [];
  if (showPoints !== "none") {
    for (const model of lineModels) {
      if (showPoints === "all") {
        model.points.forEach((point, position) => {
          if (point.y !== null) {
            pointMarks.push({
              key: `${model.item.key}-${position}`,
              color: model.item.color,
              x: point.x,
              y: point.y,
              halo: false,
            });
          }
        });
      } else {
        let lastPosition = -1;
        model.points.forEach((point, position) => {
          if (point.y !== null) lastPosition = position;
        });
        const point = lastPosition >= 0 ? model.points[lastPosition] : null;
        const y = point?.y ?? null;
        if (point && y !== null) {
          pointMarks.push({
            key: `${model.item.key}-last`,
            color: model.item.color,
            x: point.x,
            y,
            halo: true,
          });
        }
      }
    }
  }

  const maxLabelWidth = Math.max(
    labelSize,
    ...labels.map((label) => estimatedTextWidth(label, labelSize)),
  );
  const every =
    xTickEvery ??
    Math.max(1, Math.ceil((count * (maxLabelWidth + 16)) / Math.max(plotWidth, 1)));
  const xTickIndices: number[] = [];
  if (count > 0) {
    for (let position = 0; position < count; position += every) {
      xTickIndices.push(position);
    }
    const last = count - 1;
    if (xTickIndices[xTickIndices.length - 1] !== last) {
      if (last - xTickIndices[xTickIndices.length - 1] < every) xTickIndices.pop();
      xTickIndices.push(last);
    }
  }

  // Replay only when the window or series set changes, not on every 15s data
  // refresh or on emphasis reordering in the admin summary strip.
  const revealKey = `${count}:${labels[0] ?? ""}:${labels[count - 1] ?? ""}:${series
    .map((item) => item.key)
    .sort()
    .join(",")}:${bars
    .map((bar) => bar.key)
    .sort()
    .join(",")}`;

  const active = activeState !== null && activeState >= 0 && activeState < count ? activeState : null;
  const activeX = active === null ? 0 : xAt(active);
  const activeMarks =
    active === null
      ? []
      : lineModels.flatMap((model) => {
          const point = model.points[active];
          const y = point?.y ?? null;
          return point && y !== null
            ? [{ key: model.item.key, color: model.item.color, x: point.x, y }]
            : [];
        });
  const activeDatum = active === null ? null : data[active];
  const tooltipRows =
    activeDatum === null
      ? []
      : [
          ...bars.map((bar) => ({
            key: `bar:${bar.key}`,
            label: bar.label,
            color: bar.color ?? "var(--primary)",
            value: readValue(activeDatum, bar.key),
            format: bar.format,
          })),
          ...series.map((item) => ({
            key: `line:${item.key}`,
            label: item.label,
            color: item.color,
            value: readValue(activeDatum, item.key),
            format: item.format,
          })),
        ];
  const tooltipLeft = clampTooltipLeft(activeX, width, TOOLTIP_WIDTH);
  const liveText =
    activeDatum === null
      ? ""
      : `${formatTooltipValue(readLabel(activeDatum, index))}：${tooltipRows
          .map((row) => `${row.label} ${tooltipValue(row.value, row.format)}`)
          .join("，")}`;
  const describedBy =
    [ariaDescribedBy, showTooltip && active !== null ? tooltipId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  const tracking = showTooltip || onActiveIndexChange !== undefined;

  const reportActive = (next: number | null) => {
    if (activeRef.current === next) return;
    activeRef.current = next;
    setActiveState(next);
    onActiveIndexChange?.(next);
  };

  const inspect = (event: PointerEvent<SVGSVGElement>) => {
    if (count === 0 || width <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const localX = ((event.clientX - rect.left) / rect.width) * width;
    reportActive(chartIndexFromPointer(localX, padLeft, plotWidth, count));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!tracking) return;
    const next = chartKeyboardIndex(event.key, active, count);
    if (next === undefined) return;
    event.preventDefault();
    reportActive(next);
  };

  const style = {
    "--chart-grid": theme?.grid ?? "var(--border)",
    "--chart-axis": theme?.axis ?? "var(--muted-foreground)",
    "--chart-surface": theme?.surface ?? "var(--card)",
    "--chart-tooltip-bg": theme?.tooltipBg ?? "var(--card)",
    "--chart-tooltip-border": theme?.tooltipBorder ?? "var(--border)",
    "--chart-foreground": theme?.foreground ?? "var(--foreground)",
    "--chart-muted": theme?.muted ?? "var(--muted-foreground)",
    "--chart-accent": theme?.accent ?? "var(--primary)",
    "--chart-track": theme?.track ?? "var(--secondary)",
    "--chart-focus": theme?.focus ?? "var(--ring)",
  } as CSSProperties;

  return (
    <div className={cn(styles.wrap, className)} style={style}>
      <div
        ref={chartRef}
        role={tracking ? "group" : undefined}
        aria-label={tracking ? ariaLabel : undefined}
        aria-describedby={describedBy}
        tabIndex={tracking ? 0 : undefined}
        className={styles.chart}
        style={{ height: svgHeight }}
        onKeyDown={onKeyDown}
        onBlur={() => reportActive(null)}
      >
        {width > 0 && count > 0 ? (
          <svg
            width={width}
            height={svgHeight}
            className={styles.svg}
            aria-hidden="true"
            onPointerMove={(event) => {
              if (event.pointerType === "mouse") inspect(event);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") reportActive(null);
            }}
            onPointerUp={(event) => {
              if (event.pointerType !== "mouse") inspect(event);
            }}
          >
            <defs>
              {lineModels
                .filter((model) => model.area)
                .map((model) => (
                  <linearGradient
                    key={model.areaId}
                    id={model.areaId}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor={model.item.color} stopOpacity={0.18} />
                    <stop offset="100%" stopColor={model.item.color} stopOpacity={0} />
                  </linearGradient>
                ))}
            </defs>

            {showGrid
              ? leftScale.ticks.map((tick) => (
                  <line
                    key={`grid-${tick}`}
                    x1={padLeft}
                    x2={width - padRight}
                    y1={yLeft(tick)}
                    y2={yLeft(tick)}
                    className={styles.gridLine}
                  />
                ))
              : null}

            {showYAxis
              ? leftScale.ticks.map((tick) => (
                  <text
                    key={`left-${tick}`}
                    x={padLeft - 10}
                    y={yLeft(tick) + 3.5}
                    textAnchor="end"
                    fontSize={labelSize}
                    className={styles.axisText}
                  >
                    {formatLeftValue(tick)}
                  </text>
                ))
              : null}

            {showRightAxis && rightScale
              ? rightScale.ticks.map((tick) => (
                  <text
                    key={`right-${tick}`}
                    x={width - padRight + 10}
                    y={yRight(tick) + 3.5}
                    textAnchor="start"
                    fontSize={labelSize}
                    className={styles.axisText}
                  >
                    {formatRightValue(tick)}
                  </text>
                ))
              : null}

            {showXAxis
              ? xTickIndices.map((position) => (
                  <text
                    key={`x-${position}`}
                    x={xAt(position)}
                    y={height + 19}
                    textAnchor={chartTickAnchor(position, count)}
                    fontSize={labelSize}
                    className={styles.axisText}
                  >
                    {labels[position]}
                  </text>
                ))
              : null}

            <g key={revealKey} className={animate ? styles.animate : undefined}>
              {bars.map((bar, barIndex) => (
                <g key={bar.key}>
                  {data.map((datum, position) => {
                    const value = readValue(datum, bar.key);
                    const x = xAt(position) + barOffset(barIndex);
                    const barHeight =
                      value !== null && value > 0 ? Math.max(0, baselineLeft - yLeft(value)) : 0;
                    return (
                      <g key={`${bar.key}-${position}`}>
                        <rect
                          x={x - barWidth / 2}
                          y={plotTop}
                          width={barWidth}
                          height={Math.max(0, plotBottom - plotTop)}
                          rx={Math.min(6, barWidth / 2)}
                          className={styles.barTrack}
                        />
                        {barHeight > 0 ? (
                          <rect
                            x={x - barWidth / 2}
                            y={baselineLeft - barHeight}
                            width={barWidth}
                            height={barHeight}
                            rx={Math.min(6, barWidth / 2)}
                            fill={bar.color ?? "var(--primary)"}
                            opacity={bar.opacity ?? 0.22}
                            className={styles.bar}
                          />
                        ) : null}
                      </g>
                    );
                  })}
                </g>
              ))}

              {lineModels.map((model) =>
                model.area ? (
                  <path
                    key={`area-${model.item.key}`}
                    d={model.area}
                    fill={`url(#${model.areaId})`}
                    className={styles.area}
                  />
                ) : null,
              )}

              {lineModels.map((model) =>
                model.line ? (
                  <path
                    key={`line-${model.item.key}`}
                    d={model.line}
                    fill="none"
                    stroke={model.item.color}
                    strokeWidth={model.item.width ?? 2}
                    strokeDasharray={model.item.dashed}
                    pathLength={model.item.dashed ? undefined : 1}
                    className={cn(
                      styles.line,
                      model.item.dashed ? styles.fade : styles.draw,
                    )}
                  />
                ) : null,
              )}

              {pointMarks.map((mark) => (
                <g key={mark.key} className={styles.pointMark}>
                  {mark.halo ? (
                    <circle cx={mark.x} cy={mark.y} r={6} fill={mark.color} opacity={0.14} />
                  ) : null}
                  <circle
                    cx={mark.x}
                    cy={mark.y}
                    r={3.2}
                    fill="var(--chart-surface)"
                    stroke={mark.color}
                    strokeWidth={1.8}
                  />
                </g>
              ))}
            </g>

            {active !== null ? (
              <g pointerEvents="none">
                <rect
                  x={Math.max(padLeft, activeX - 10)}
                  y={plotTop}
                  width={Math.min(20, width - padRight - Math.max(padLeft, activeX - 10))}
                  height={Math.max(0, plotBottom - plotTop)}
                  className={styles.selectionBand}
                />
                <line
                  x1={activeX}
                  x2={activeX}
                  y1={plotTop}
                  y2={plotBottom}
                  className={styles.selectionLine}
                />
                {activeMarks.map((mark) => (
                  <circle
                    key={`active-${mark.key}`}
                    cx={mark.x}
                    cy={mark.y}
                    r={4}
                    fill={mark.color}
                    stroke="var(--chart-surface)"
                    strokeWidth={2}
                  />
                ))}
              </g>
            ) : null}
          </svg>
        ) : null}

        {showTooltip && active !== null ? (
          <div
            id={tooltipId}
            role="tooltip"
            className={styles.tooltip}
            style={{ left: tooltipLeft, width: TOOLTIP_WIDTH, transform: "translateX(-50%)" }}
          >
            <p className={styles.tooltipTitle}>
              {formatTooltipValue(readLabel(data[active], index))}
            </p>
            {tooltipRows.map((row) => (
              <p key={row.key} className={styles.tooltipRow}>
                <span>
                  <i className={styles.dot} style={{ background: row.color }} />
                  {row.label}
                </span>
                <strong>{tooltipValue(row.value, row.format)}</strong>
              </p>
            ))}
          </div>
        ) : null}

        {liveReadout && tracking ? (
          <span className={styles.srOnly} aria-live="polite" aria-atomic="true">
            {liveText}
          </span>
        ) : null}
      </div>
    </div>
  );
}
