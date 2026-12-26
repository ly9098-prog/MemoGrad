"use client";

import { useMemo, useState, type CSSProperties } from "react";
import type { DailyTrendPoint } from "@/lib/api/types";
import { springPressHandlers } from "@/components/motion/spring-press";
import { ChartLine } from "@/components/charts/chart-line";
import { RecordDialog } from "./record-dialog";
import { AnimatedDigits } from "./animated-digits";
import {
  AI_TREND_METRICS,
  formatAiTrendValue,
  getAiTrendValue,
  getAiTrendWindow,
  type AiTrendMetric,
  type AiTrendPeriod,
} from "./ai-overview-data";
import styles from "./ai-overview.module.css";

const METRIC_COLORS: Record<AiTrendMetric, string> = {
  calls: "var(--dash-chart-users)",
  tokens: "var(--dash-chart-imports)",
  success: "var(--dash-chart-questions)",
  latency: "var(--admin-warning, #96601f)",
};

export function AiTrendChart({
  trends,
  loading,
  unavailable = false,
}: {
  trends?: DailyTrendPoint[];
  loading: boolean;
  unavailable?: boolean;
}) {
  const [metric, setMetric] = useState<AiTrendMetric>("calls");
  const [period, setPeriod] = useState<AiTrendPeriod>(7);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [recordsExpanded, setRecordsExpanded] = useState(false);
  const data = useMemo(() => getAiTrendWindow(trends, period), [period, trends]);
  const rows = useMemo(
    () => data.map((point) => ({ date: point.date, value: getAiTrendValue(point, metric) })),
    [data, metric],
  );
  const values = rows
    .map((row) => row.value)
    .filter((value): value is number => value !== null);
  const selected = selectedIndex !== null && selectedIndex < data.length ? selectedIndex : null;
  const selectedPoint = selected === null ? null : data[selected];
  const metricMeta = AI_TREND_METRICS.find((item) => item.key === metric)!;
  const metricColor = METRIC_COLORS[metric];
  const isCount = metric === "calls" || metric === "tokens";
  const periodValue = values.length === 0
    ? null
    : isCount
      ? values.reduce((sum, value) => sum + value, 0)
      : Math.max(...values);
  const inspectedPoint = selectedPoint ?? data.at(-1);
  const inspectedValue = inspectedPoint ? getAiTrendValue(inspectedPoint, metric) : null;
  const hasSamples = values.length > 0;
  const axisFormat = (value: number) =>
    metric === "success"
      ? `${value.toFixed(0)}%`
      : value.toLocaleString("zh-CN", {
          notation: "compact",
          maximumFractionDigits: metric === "latency" ? 2 : 0,
        });

  return (
    <section className={styles.trend} aria-labelledby="dashboard-ai-trend-title" style={{ "--ai-chart-color": metricColor } as CSSProperties}>
      <div className={styles.trendHeader}>
        <div>
          <h3 id="dashboard-ai-trend-title">调用趋势</h3>
        </div>
        <div className={styles.controls}>
          <div className={styles.segmented} role="group" aria-label="AI 趋势指标" data-segments="4" data-active={AI_TREND_METRICS.findIndex((item) => item.key === metric)}>
            {AI_TREND_METRICS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={metric === item.key}
                onClick={() => {
                  setMetric(item.key);
                  setSelectedIndex(null);
                }}
                {...springPressHandlers()}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className={styles.segmented} role="group" aria-label="AI 趋势周期" data-active={period === 7 ? 0 : 1}>
            {([7, 30] as const).map((nextPeriod) => (
              <button
                key={nextPeriod}
                type="button"
                aria-pressed={period === nextPeriod}
                onClick={() => {
                  setPeriod(nextPeriod);
                  setSelectedIndex(null);
                }}
                {...springPressHandlers()}
              >
                {nextPeriod} 天
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.trendSummary}>
        <p className={styles.readout} aria-live="polite">
          <span>{inspectedPoint?.date ?? "—"} · {metricMeta.label}</span>
          <strong><AnimatedDigits value={formatAiTrendValue(inspectedValue, metric)} /></strong>
          {inspectedPoint && inspectedValue === null && <small>无有效调用样本</small>}
        </p>
        <p className={styles.trendContext}>
          <span>{period} 天{isCount ? "合计" : "最高"}</span>
          <strong><AnimatedDigits value={formatAiTrendValue(periodValue, metric)} /></strong>
        </p>
      </div>

      <div className={styles.chartWrap}>
        {loading && data.length === 0 ? (
          <div className={styles.chartState} data-loading="true" role="status">正在加载趋势…</div>
        ) : unavailable ? (
          <div className={styles.chartState} role="status">趋势数据暂不可用，请通过工作台刷新重试。</div>
        ) : data.length === 0 ? (
          <div className={styles.chartState} role="status">暂无趋势数据。</div>
        ) : !hasSamples ? (
          <div className={styles.chartState} role="status">所选周期暂无可计算{metricMeta.label}的调用样本。</div>
        ) : (
          <ChartLine
            key={`${metric}-${period}`}
            data={rows}
            index="date"
            series={[
              {
                key: "value",
                label: metricMeta.label,
                color: metricColor,
                width: 2.2,
                area: true,
                format: (value) => formatAiTrendValue(value, metric),
              },
            ]}
            height={142}
            leftDomain={metric === "success" ? [0, 100] : undefined}
            integerLeft={metric !== "latency"}
            formatLeft={axisFormat}
            formatX={(value) => value}
            showPoints="last"
            onActiveIndexChange={(index) => setSelectedIndex(index)}
            ariaLabel={`${metricMeta.label}趋势图，可用左右方向键浏览数据点`}
            ariaDescribedBy="dashboard-ai-trend-hint"
            liveReadout={false}
            theme={{
              grid: "var(--dash-line)",
              axis: "var(--dash-faint)",
              surface: "var(--dash-surface)",
              tooltipBg: "var(--dash-surface)",
              tooltipBorder: "var(--dash-line)",
              foreground: "var(--dash-ink)",
              muted: "var(--dash-muted)",
              accent: metricColor,
            }}
          />
        )}
      </div>

      <p id="dashboard-ai-trend-hint" className="sr-only">点按图表查看数值；键盘左右浏览，Home/End 跳转，Escape 清除选择。无调用时成功率与耗时显示 --。</p>
      <RecordDialog
        id="dashboard-ai-records-panel"
        label="每日调用明细"
        meta={`${data.length} 天数据`}
        open={recordsExpanded}
        onOpenChange={setRecordsExpanded}
      >
        <div className={styles.tableScroll} role="region" aria-label="AI 趋势数据表" tabIndex={0}>
          <table>
            <caption className="sr-only">AI {period} 天趋势数据</caption>
            <thead>
              <tr><th scope="col">日期</th><th scope="col">调用</th><th scope="col">Token</th><th scope="col">成功率</th><th scope="col">耗时</th></tr>
            </thead>
            <tbody>
              {data.map((point, index) => (
                <tr key={point.date} data-selected={selected === index}>
                  <th scope="row">{point.date}</th>
                  <td>{formatAiTrendValue(getAiTrendValue(point, "calls"), "calls")}</td>
                  <td>{formatAiTrendValue(getAiTrendValue(point, "tokens"), "tokens")}</td>
                  <td>{formatAiTrendValue(getAiTrendValue(point, "success"), "success")}</td>
                  <td>{formatAiTrendValue(getAiTrendValue(point, "latency"), "latency")}</td>
                </tr>
              ))}
              {data.length === 0 && <tr><td colSpan={5}>暂无可用趋势数据</td></tr>}
            </tbody>
          </table>
        </div>
      </RecordDialog>
    </section>
  );
}
