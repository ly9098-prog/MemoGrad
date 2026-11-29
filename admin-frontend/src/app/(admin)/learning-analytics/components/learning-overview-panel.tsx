"use client";

import type { LearningOverview } from "@/lib/api/types";
import { formatDuration, formatPercent } from "@/lib/learning-analytics";
import styles from "../learning-analytics.module.css";
import { LearningEmpty } from "./learning-detail-states";
import { LearningTrendChart } from "./learning-trend-chart";

function OverviewMetric({
  label,
  value,
  hint,
  featured = false,
  compact = false,
}: {
  label: string;
  value: string;
  hint: string;
  featured?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={styles.metricCell} data-featured={featured}>
      <span className={styles.metricLabel}>{label}</span>
      <strong className={styles.metricValue} data-compact={compact}>
        {value}
      </strong>
      <p className={styles.metricHint}>{hint}</p>
    </div>
  );
}

export function LearningOverviewPanel({ data }: { data: LearningOverview }) {
  return (
    <div>
      <div className={styles.overviewMetrics}>
        <OverviewMetric
          label="提交次数"
          value={data.practice_count.toLocaleString("zh-CN")}
          hint={`覆盖 ${data.unique_question_count.toLocaleString("zh-CN")} 道题`}
          featured
        />
        <OverviewMetric
          label="正确率"
          value={formatPercent(data.accuracy)}
          hint={`答对 ${data.correct_count.toLocaleString("zh-CN")} 次`}
        />
        <OverviewMetric
          label="有效耗时"
          value={formatDuration(data.valid_duration_sec)}
          hint={`${data.valid_duration_samples.toLocaleString("zh-CN")} 个有效样本`}
          compact
        />
        <OverviewMetric
          label="当前错题"
          value={data.current_unmastered_wrong_count.toLocaleString("zh-CN")}
          hint="账号当前未掌握"
        />
        <OverviewMetric
          label="当前待复习"
          value={data.current_due_review_count.toLocaleString("zh-CN")}
          hint="截至本次查询"
        />
      </div>

      <div className={styles.overviewMain}>
        <section aria-label="每日答题节奏">
          <div className={styles.sectionHeader}>
            <h3>答题节奏</h3>
          </div>
          <LearningTrendChart data={data.daily} />
        </section>

        <section className={styles.subjectSection} aria-labelledby="learning-subjects-title">
          <div className={styles.sectionHeader}>
            <div>
              <h3 id="learning-subjects-title">分科表现</h3>
              <p>按提交次数排序</p>
            </div>
          </div>
          {data.subjects.length ? (
            <ol className={styles.subjectList}>
              {data.subjects.map((item) => (
                <li
                  key={`${item.subject_id}-${item.subject_name}`}
                  className={styles.subjectRow}
                >
                  <span className={styles.subjectName}>{item.subject_name}</span>
                  <span className={styles.subjectNumbers}>
                    <strong className={styles.subjectAccuracy}>
                      {formatPercent(item.accuracy)}
                    </strong>
                    <span className={styles.subjectCount}>
                      {item.correct} / {item.answered} 次
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <LearningEmpty text="所选范围内暂无分科数据" />
          )}
        </section>
      </div>
    </div>
  );
}
