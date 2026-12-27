"use client";

import { Box, Grid2X2, RotateCcw } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DashboardDailyPoint } from "@/lib/api/types";
import { SKYLINE_PALETTE } from "@/lib/skyline";
import { SkylineCanvas } from "@/components/dashboard/skyline-canvas";
import { AnimatedDigits } from "./animated-digits";
import { RecordDialog } from "./record-dialog";
import { buildActivityModel, type ActivityMetric } from "./activity-model";
import styles from "../dashboard-workspace.module.css";

type View = "2d" | "3d";
const POINTER_QUERY = "(hover: hover) and (pointer: fine)";

function subscribePointer(callback: () => void) {
  const query = window.matchMedia(POINTER_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

export const ActivitySkyline = memo(function ActivitySkyline({
  data, today, from, to, loading, error,
}: {
  data?: DashboardDailyPoint[];
  today?: DashboardDailyPoint;
  from: string;
  to: string;
  loading: boolean;
  error?: boolean;
}) {
  const [metric, setMetric] = useState<ActivityMetric>("practice_answers");
  const [view, setView] = useState<View>("3d");
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [recordDate, setRecordDate] = useState<string | null>(null);
  const [recordsExpanded, setRecordsExpanded] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const finePointer = useSyncExternalStore(subscribePointer, () => window.matchMedia(POINTER_QUERY).matches, () => false);
  const model = useMemo(() => {
    // Reuse the short window's current day when the annual cache is older.
    const rows = today && data ? data.map((row) => row.date === today.date ? today : row) : data;
    return buildActivityModel(rows ?? [], from, to, metric);
  }, [data, today, from, to, metric]);
  const recordsExpandedRef = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const pinnedDateRef = useRef<string | null>(null);
  const selected = model.cells.find((cell) => cell.inRange && cell.date === activeDate);
  const answers = metric === "practice_answers";
  const unit = answers ? "题" : "人";
  const label = answers ? "答题量" : "刷题人数";
  const hasData = model.coveredDays > 0;
  const summary = answers || !hasData ? model.total : model.total / model.coveredDays;
  const formatted = hasData ? summary.toLocaleString("zh-CN", { maximumFractionDigits: 1 }) : "--";

  const revealRecord = useCallback((date: string) => {
    if (!recordsExpandedRef.current) return;
    const table = tableRef.current;
    const row = table?.querySelector<HTMLTableRowElement>(`tr[data-date="${date}"]`);
    if (!table || !row) return;
    const bounds = table.getBoundingClientRect();
    const rowBounds = row.getBoundingClientRect();
    table.scrollTop += rowBounds.top - bounds.top - (table.clientHeight - rowBounds.height) / 2;
  }, []);

  const commitDate = useCallback((date: string) => {
    pinnedDateRef.current = date;
    setActiveDate(date);
    setRecordDate(date);
    revealRecord(date);
  }, [revealRecord]);

  const changeRecordsExpanded = (expanded: boolean) => {
    recordsExpandedRef.current = expanded;
    setRecordsExpanded(expanded);
  };

  useEffect(() => {
    if (!recordsExpanded || !pinnedDateRef.current) return;
    const frame = requestAnimationFrame(() => revealRecord(pinnedDateRef.current!));
    return () => cancelAnimationFrame(frame);
  }, [recordsExpanded, revealRecord]);

  const clearSelection = useCallback(() => {
    pinnedDateRef.current = null;
    setActiveDate(null);
    setRecordDate(null);
  }, []);

  return (
    <section className={styles.activityPanel} aria-labelledby="dashboard-activity-title">
      <header className={styles.panelHeader}>
        <div><h2 id="dashboard-activity-title">年度刷题活动</h2><p className={styles.panelSubtitle}>近 365 天</p></div>
        {model.activeDays > 0 && <div className={styles.segmented} role="group" aria-label="活动图视角">
          <button type="button" aria-pressed={view === "2d"} onClick={() => setView("2d")} aria-label="切换为 2D 热力图"><Grid2X2 size={16} />2D</button>
          <button type="button" aria-pressed={view === "3d"} onClick={() => setView("3d")} aria-label="切换为 3D 活动图"><Box size={16} />3D</button>
        </div>}
      </header>
      {Boolean(data?.length) && <div className={styles.activityTopline}>
        <div className={styles.activityTotal}>
          <span>{answers ? "累计答题" : "日均刷题"}</span>
          <strong>
            <AnimatedDigits value={formatted} metricKey={`activity:${metric}`} />
          </strong><span>{unit}</span>
        </div>
        <div className={styles.textSwitch} role="group" aria-label="活动统计内容">
          <button type="button" aria-pressed={metric === "practice_answers"} onClick={() => setMetric("practice_answers")}>答题量</button>
          <button type="button" aria-pressed={metric === "practice_users"} onClick={() => setMetric("practice_users")}>刷题人数</button>
        </div>
      </div>}
      {loading && !hasData ? <div className={styles.chartState} role="status">正在读取年度活动记录</div> : !model.activeDays ? (
        <div className={styles.chartState} role={error ? "alert" : "status"}>
          <Grid2X2 size={24} aria-hidden />
          {error ? "活动记录加载失败，请刷新重试" : hasData ? `已统计的 ${model.coveredDays} 天内没有刷题记录` : "暂无年度统计数据"}
        </div>
      ) : (
        <>
          <div className={styles.activityRange}><span>{from} — {to}</span><span>{answers ? "按提交次数统计" : "同一用户每天只计一次"}</span></div>
          <div className={styles.skylineStage} data-view={view}>
            <SkylineCanvas
              cells={model.cells}
              weeks={model.weeks}
              peak={model.peak}
              view={view}
              selectedDate={activeDate}
              onPreview={(date) => setActiveDate(date ?? recordDate)}
              onSelect={commitDate}
              onClear={clearSelection}
              resetSignal={resetSignal}
              className={styles.skylineCanvas}
              ariaLabel={`近一年${label}，${model.coveredDays}天记录。方向键逐日查看，Home 和 End 跳到首尾日期，点按选择日期后可查看每日记录`}
              fallbackText="当前浏览器无法显示活动图，请查看下方每日记录"
            />
          </div>
          <div id="dashboard-activity-selection" className={styles.skylineReadout} aria-live="polite" aria-atomic="true">
            <span>{selected ? selected.date : "选择日期查看记录"}</span>
            <strong>
              {selected
                ? selected.count == null
                  ? "未返回数据"
                  : <AnimatedDigits value={`${selected.count.toLocaleString("zh-CN")} ${unit}`} />
                : "—"}
            </strong>
          </div>
          <div className={styles.activityFoot}>
            <span>
              <strong><AnimatedDigits value={model.activeDays} format={{ maximumFractionDigits: 0 }} /></strong> 天有答题<span className={styles.activityDivider}>/</span>
              {model.peakDate ? (
                <button
                  type="button"
                  className={styles.peakButton}
                  aria-label={`查看单日最高记录：${model.peakDate}，${model.peak.toLocaleString("zh-CN")}${unit}`}
                  aria-haspopup="dialog"
                  aria-expanded={recordsExpanded}
                  aria-controls={recordsExpanded ? "dashboard-activity-records-panel" : undefined}
                  onClick={(event) => {
                    if (!model.peakDate) return;
                    event.currentTarget.focus({ preventScroll: true });
                    changeRecordsExpanded(true);
                    commitDate(model.peakDate);
                  }}
                >
                  单日最高 <strong><AnimatedDigits value={model.peak} format={{ maximumFractionDigits: 0 }} /></strong> {unit} · {model.peakDate.slice(5)}
                </button>
              ) : <>单日最高 <strong><AnimatedDigits value={model.peak} format={{ maximumFractionDigits: 0 }} /></strong> {unit}</>}
            </span>
            <div className={styles.heatLegend} aria-label="颜色由浅到深表示每日刷题活动由少到多"><span>少</span>{SKYLINE_PALETTE.map((color) => <i key={color} style={{ backgroundColor: color }} />)}<span>多</span></div>
          </div>
          {finePointer ? <div className={styles.activityHint} data-visible={view === "3d"} inert={view !== "3d"} aria-hidden={view !== "3d"}>
            <span>拖动旋转 · 双击复位</span>
            <button type="button" onClick={() => setResetSignal((value) => value + 1)} aria-label="复位活动图视角"><RotateCcw size={16} />复位</button>
          </div> : null}
          {error ? <p className={styles.inlineWarning} role="status">更新失败，当前保留上次读取的活动记录</p> : null}
          {model.coveredDays < 365 ? <p className={styles.inlineWarning}>仅统计已返回的 {model.coveredDays} 天记录</p> : null}
        </>
      )}
    {hasData && <RecordDialog
      id="dashboard-activity-records-panel"
      label={label + "每日记录"}
      meta={`${model.coveredDays} 天数据`}
      open={recordsExpanded}
      onOpenChange={changeRecordsExpanded}
      onReady={() => { if (pinnedDateRef.current) revealRecord(pinnedDateRef.current); }}
    >
            <div id="dashboard-activity-records" ref={tableRef} className={styles.activityTable} tabIndex={0} role="region" aria-label="年度活动每日记录">
              <table>
                <caption className="sr-only">年度活动每日记录</caption>
                <thead><tr><th scope="col">日期</th><th scope="col">{label}</th></tr></thead>
                <tbody>{model.cells.filter((cell) => cell.inRange).map((cell) => (
                  <tr key={cell.date} data-date={cell.date} data-selected={recordDate === cell.date}>
                    <th scope="row">{cell.date}{recordDate === cell.date ? <span className="sr-only">，已选日期</span> : null}</th>
                    <td>{cell.count == null ? "未返回数据" : `${cell.count.toLocaleString("zh-CN")} ${unit}`}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
    </RecordDialog>}
    </section>
  );
});
