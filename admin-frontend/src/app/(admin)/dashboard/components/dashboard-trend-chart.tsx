"use client";

import { useMemo, useState } from "react";
import type { DashboardDailyPoint } from "@/lib/api/types";
import { springPressHandlers } from "@/components/motion/spring-press";
import { ChartLine, type ChartLineSeries } from "@/components/charts/chart-line";
import { AnimatedDigits } from "./animated-digits";
import styles from "../dashboard-workspace.module.css";

type Period = "7d" | "30d";
type SeriesKey = "users" | "questions" | "imports" | "audits";

interface SeriesState {
  users: boolean;
  questions: boolean;
  imports: boolean;
  audits: boolean;
}

interface SeriesMeta {
  key: SeriesKey;
  dataKey: keyof DashboardDailyPoint;
  label: string;
  color: string;
}

const SERIES: SeriesMeta[] = [
  { key: "users", dataKey: "users_new", label: "新增用户", color: "var(--dash-chart-users)" },
  { key: "questions", dataKey: "questions_new", label: "新增题目", color: "var(--dash-chart-questions)" },
  { key: "imports", dataKey: "imports_new", label: "导入批次", color: "var(--dash-chart-imports)" },
  { key: "audits", dataKey: "audits_total", label: "审计事件", color: "var(--dash-chart-audits)" },
];

function formatDateTick(value: string) {
  const parts = value.split("-");
  if (parts.length !== 3) return value;
  return `${parts[1]}-${parts[2]}`;
}

function formatCount(value: number) {
  return value.toLocaleString("zh-CN");
}

function formatAxis(value: number) {
  return value.toLocaleString("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
}

function safeNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function DashboardTrendChart({
  data,
  loading,
  error,
  period,
  onPeriodChange,
}: {
  data?: DashboardDailyPoint[] | null;
  loading?: boolean;
  error?: boolean;
  period: Period;
  onPeriodChange: (period: Period) => void;
}) {
  const [series, setSeries] = useState<SeriesState>({
    users: true,
    questions: true,
    imports: true,
    audits: true,
  });
  const [focusKey, setFocusKey] = useState<SeriesKey>("questions");
  const rows = useMemo(() => data ?? [], [data]);
  const chartRows = useMemo(
    () =>
      rows.map((row) => ({
        date: row.date,
        users: safeNumber(row.users_new),
        questions: safeNumber(row.questions_new),
        imports: safeNumber(row.imports_new),
        audits: safeNumber(row.audits_total),
      })),
    [rows],
  );
  const hasData = rows.length > 0;
  const visibleSeries = SERIES.filter((item) => series[item.key]);
  const primary = visibleSeries.find((item) => item.key === focusKey) ?? visibleSeries[0];

  const totals = useMemo(
    () =>
      Object.fromEntries(
        SERIES.map((meta) => [
          meta.key,
          rows.reduce((sum, row) => sum + safeNumber(row[meta.dataKey]), 0),
        ]),
      ) as Record<SeriesKey, number>,
    [rows],
  );

  const peakIndex = primary
    ? rows.reduce(
        (highest, row, index) =>
          safeNumber(row[primary.dataKey]) > safeNumber(rows[highest]?.[primary.dataKey])
            ? index
            : highest,
        0,
      )
    : 0;
  const periodLabel = period === "7d" ? "近 7 天" : "近 30 天";
  const chartSeries: ChartLineSeries[] = [...visibleSeries]
    .sort(
      (first, second) =>
        Number(first.key === primary?.key) - Number(second.key === primary?.key),
    )
    .map((meta) => ({
      key: meta.key,
      label: meta.label,
      color: meta.color,
      width: meta.key === primary?.key ? 2.6 : 1.6,
      area: meta.key === primary?.key,
      dashed:
        meta.key === "imports" ? "6 5" : meta.key === "audits" ? "2 4" : undefined,
      format: formatCount,
    }));

  return (
    <section className={styles.trendPanel} aria-labelledby="dashboard-trend-title">
      <header className={styles.panelHeader}>
        <div>
          <h2 id="dashboard-trend-title" className={styles.panelTitle}>运营趋势</h2>
          <p className={styles.panelSubtitle}>用户、题目、导入与审计的每日新增</p>
        </div>

        <div className={styles.periodSwitch} role="group" aria-label="趋势周期">
          {(["7d", "30d"] as Period[]).map((item) => (
            <button
              type="button"
              key={item}
              onClick={() => onPeriodChange(item)}
              className={styles.periodButton}
              data-active={period === item}
              aria-pressed={period === item}
              {...springPressHandlers()}
            >
              {item === "7d" ? "7 天" : "30 天"}
            </button>
          ))}
        </div>
      </header>

      <div className={styles.analysisBody}>
        <div className={styles.summaryGrid} role="group" aria-label={`${periodLabel}趋势摘要`}>
          {SERIES.map((item, index) => {
            const value = hasData ? formatCount(totals[item.key]) : "--";
            return (
              <button
                key={item.key}
                type="button"
                className={styles.summaryStat}
                data-disabled={!series[item.key]}
                data-primary={primary?.key === item.key}
                style={{ color: item.color }}
                aria-label={`${item.label}，${periodLabel}累计${loading ? "加载中" : value}`}
                aria-pressed={series[item.key]}
                onClick={() => {
                  if (!series[item.key]) setFocusKey(item.key);
                  setSeries((current) => ({ ...current, [item.key]: !current[item.key] }));
                }}
                {...springPressHandlers()}
              >
                <span><i className={styles.seriesSample} data-series={item.key} style={{ color: item.color }} />{item.label}</span>
                <strong aria-label={loading ? "--" : value}>
                  {loading ? "--" : <AnimatedDigits key={`${period}-${value}`} value={value} baseDelay={20 + index * 30} metricKey={`summary:${period}:${item.key}`} />}
                </strong>
              </button>
            );
          })}
        </div>
        <div className={styles.analysisChart}>
          {primary && hasData && !loading ? <div className={styles.chartCaption}>
            <span>每日新增</span>
            <span>{primary.label}峰值 <strong>{formatCount(safeNumber(rows[peakIndex]?.[primary.dataKey]))}</strong> · {formatDateTick(rows[peakIndex]?.date ?? "")}</span>
          </div> : null}
          {loading ? (
            <div className={styles.chartLoading} aria-label="正在加载运营趋势" />
          ) : hasData && visibleSeries.length > 0 ? (
            <ChartLine
              data={chartRows}
              index="date"
              series={chartSeries}
              height={198}
              showPoints="last"
              formatLeft={formatAxis}
              formatX={formatDateTick}
              formatTooltipLabel={(value) => value}
              ariaLabel="每日新增趋势图，使用左右方向键查看日期，Escape 关闭提示"
              theme={{
                grid: "var(--dash-line)",
                axis: "var(--dash-faint)",
                surface: "var(--dash-surface)",
                tooltipBg: "var(--dash-surface)",
                tooltipBorder: "var(--dash-line)",
                foreground: "var(--dash-ink)",
                muted: "var(--dash-muted)",
                accent: "var(--dash-blue)",
              }}
            />
          ) : (
            <div className={styles.chartState} role={error ? "alert" : "status"}>{hasData ? "选择上方任一序列查看趋势" : error ? "趋势加载失败，请刷新重试" : "当前周期暂无趋势记录"}</div>
          )}
          {error && hasData ? <p className={styles.inlineWarning}>更新失败，当前显示上次读取的趋势</p> : null}
        </div>
      </div>
    </section>
  );
}
