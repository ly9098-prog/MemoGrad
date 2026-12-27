"use client";

import { memo, useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import type { DashboardDailyPoint } from "@/lib/api/types";
import { springPressHandlers } from "@/components/motion/spring-press";
import { ChartLine } from "@/components/charts/chart-line";
import { numberValue } from "@/lib/dashboard-utils";
import { AnimatedDigits } from "./animated-digits";
import styles from "../dashboard-workspace.module.css";

type Period = "7d" | "30d";

function formatAxis(value: number) {
  return value.toLocaleString("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
}

function percent(value: number) {
  return value.toFixed(1) + "%";
}

export const DashboardTrendChart = memo(function DashboardTrendChart({
  data,
  loading,
  error,
  period,
  onPeriodChange,
}: {
  data?: DashboardDailyPoint[];
  loading?: boolean;
  error?: boolean;
  period: Period;
  onPeriodChange: (period: Period) => void;
}) {
  const [view, setView] = useState<"users" | "answers">("users");
  const users = view === "users";
  const rows = (data ?? []).map((row) => ({
    ...row,
    accuracy: row.practice_answers > 0 ? row.practice_correct / row.practice_answers * 100 : null,
  }));
  const ready = rows.length > 0 && rows.every((row) => users
    ? Number.isFinite(row.practice_users) && Number.isFinite(row.users_new)
    : Number.isFinite(row.practice_answers) && Number.isFinite(row.practice_correct));
  const total = (key: "practice_users" | "practice_answers" | "practice_correct" | "users_new") =>
    rows.reduce((sum, row) => sum + row[key], 0);
  const answers = total("practice_answers");
  const hasActivity = users ? total("practice_users") > 0 || total("users_new") > 0 : answers > 0;
  const peakKey = users ? "practice_users" : "practice_answers";
  const peak = rows.reduce<DashboardDailyPoint | undefined>((highest, row) =>
    !highest || row[peakKey] > highest[peakKey] ? row : highest, undefined);

  return (
    <section aria-labelledby="dashboard-trend-title">
      <header className={styles.panelHeader}>
        <h2 id="dashboard-trend-title">学习趋势</h2>
        <div className={styles.trendControls}>
          <div className={styles.segmented} role="group" aria-label="趋势内容">
            <button type="button" onClick={() => setView("users")} aria-pressed={users}>用户</button>
            <button type="button" onClick={() => setView("answers")} aria-pressed={!users}>答题</button>
          </div>
          <div className={styles.segmented} role="group" aria-label="趋势周期">
            {(["7d", "30d"] as const).map((item) => (
              <button
                type="button"
                key={item}
                onClick={() => onPeriodChange(item)}
                aria-pressed={period === item}
                {...springPressHandlers()}
              >
                {item === "7d" ? "7 天" : "30 天"}
              </button>
            ))}
          </div>
        </div>
      </header>
      {loading ? (
        <div className={styles.chartState} role="status">正在加载学习趋势…</div>
      ) : !ready || !hasActivity ? (
        <div className={styles.chartState} role={error ? "alert" : "status"}>
          <ChartNoAxesCombined size={24} aria-hidden />
          {error ? "趋势加载失败，请刷新重试" : !ready ? "当前周期暂无可用统计" : (
            <span>近 {period === "7d" ? 7 : 30} 天{users ? "无人刷题，也没有新增用户" : "没有答题记录"}</span>
          )}
        </div>
      ) : (
        <>
          <div className={styles.trendSummary} data-view={view}>
            <span>
              {users ? "日均刷题人数" : "累计答题量"}
              <strong>
                <AnimatedDigits value={users ? (total("practice_users") / rows.length).toFixed(1) : numberValue(answers)} />
              </strong>
            </span>
            <span>
              {users ? "累计新增用户" : "整体正确率"}
              <strong>
                <AnimatedDigits
                  value={users ? numberValue(total("users_new")) : answers ? percent(total("practice_correct") / answers * 100) : "--"}
                />
              </strong>
            </span>
          </div>
          <ChartLine
            data={rows}
            index="date"
            series={users ? [
              { key: "practice_users", label: "刷题人数", color: "var(--dash-chart-users)", width: 2.6, area: true },
              { key: "users_new", label: "新增用户", color: "var(--dash-chart-questions)", width: 2, dashed: "6 4" },
            ] : [
              { key: "accuracy", label: "正确率", color: "var(--dash-chart-questions)", axis: "right", width: 2.4, format: percent },
            ]}
            bars={users ? [] : [
              { key: "practice_answers", label: "答题量", color: "var(--dash-chart-users)", opacity: 0.64 },
            ]}
            rightDomain={users ? undefined : [0, 100]}
            formatRight={(value) => value + "%"}
            height={202}
            showPoints={period === "7d" || !users ? "all" : "last"}
            formatLeft={formatAxis}
            formatX={(value) => value.slice(5)}
            formatTooltipLabel={(value) => value}
            ariaLabel={(users ? "每日刷题人数与新增用户" : "每日答题量与正确率") + "，使用左右方向键查看日期"}
            theme={{ grid: "var(--dash-line)", axis: "var(--dash-muted)", track: "transparent" }}
          />
          <div className={styles.chartCaption}>
            <span>{users ? "刷题人数按日去重" : "正确率按答对题数占比计算"}</span>
            {peak && peak[peakKey] > 0 && (
              <span>
                单日最高{" "}
                <strong>
                  <AnimatedDigits value={numberValue(peak[peakKey])} /> {users ? "人" : "题"}
                </strong>{" "}
                · {peak.date.slice(5)}
              </span>
            )}
          </div>
          {error && <p className={styles.inlineWarning}>更新失败，当前显示上次读取的趋势</p>}
        </>
      )}
    </section>
  );
});
