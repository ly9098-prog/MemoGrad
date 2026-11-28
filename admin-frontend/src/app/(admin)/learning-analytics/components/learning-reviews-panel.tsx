"use client";

import { StatusBadge } from "@/components/status-badge";
import type { LearningReviews } from "@/lib/api/types";
import {
  formatLearningTimestamp,
  learningQuestionVersionLabel,
} from "@/lib/learning-analytics";
import styles from "../learning-analytics.module.css";
import { LearningEmpty } from "./learning-detail-states";
import { LearningQuestion } from "./learning-question";

function ReviewMetric({
  label,
  value,
  hint,
  featured = false,
}: {
  label: string;
  value: number;
  hint: string;
  featured?: boolean;
}) {
  return (
    <div
      className={`${styles.metricCell} ${styles.reviewMetricCell}`}
      data-featured={featured}
    >
      <span className={styles.metricLabel}>{label}</span>
      <strong className={styles.metricValue}>
        {value.toLocaleString("zh-CN")}
      </strong>
      <p className={styles.metricHint}>{hint}</p>
    </div>
  );
}

export function LearningReviewsPanel({ data }: { data: LearningReviews }) {
  return (
    <div className={styles.reviewSections}>
      <div className={styles.reviewMetrics}>
        <ReviewMetric
          label="有效复习计划"
          value={data.schedule_total}
          hint="当前未掌握且活跃"
          featured
        />
        <ReviewMetric
          label="已到期"
          value={data.due_count}
          hint="下次复习时间已到"
        />
        <ReviewMetric
          label="已逾期"
          value={data.overdue_count}
          hint="早于本次查询"
        />
      </div>

      <section>
        <div className={styles.sectionHeader}>
          <div>
            <h3>当前复习队列</h3>
            <p>按下次复习时间排列</p>
          </div>
          <p>更新于 {formatLearningTimestamp(data.generated_at)}</p>
        </div>
        {data.schedules.length ? (
          <div className={styles.recordList}>
            {data.schedules.map((item) => (
              <article key={item.id} className={styles.record}>
                <div className={styles.recordMeta}>
                  <StatusBadge
                    tone={item.overdue ? "danger" : "neutral"}
                    variant="compact"
                  >
                    {item.overdue ? "逾期" : "待复习"}
                  </StatusBadge>
                  <span>下次 {formatLearningTimestamp(item.next_review_at)}</span>
                  <span>间隔 {item.interval} 天</span>
                  <span>连续记住 {item.repetitions} 次</span>
                  <span className={styles.recordEnd}>
                    {learningQuestionVersionLabel(item.question.version)}
                  </span>
                </div>
                <LearningQuestion question={item.question} showAnswer={false} />
              </article>
            ))}
          </div>
        ) : (
          <LearningEmpty text="暂无活跃复习计划" />
        )}
      </section>

      <section>
        <div className={styles.sectionHeader}>
          <div>
            <h3>最近复习历史</h3>
            <p>最近 50 次评分记录</p>
          </div>
        </div>
        {data.history.length ? (
          <>
            <ol className={`${styles.compactList} sm:hidden`}>
              {data.history.map((item) => (
                <li key={item.id} className={styles.compactReviewRow}>
                  <div className={styles.compactReviewTop}>
                    <div className="min-w-0">
                      <p className={styles.compactReviewQuestion}>
                        {item.question.content_text || `题目 #${item.question.question_id}`}
                      </p>
                      <p className={styles.userMeta}>
                        {formatLearningTimestamp(item.reviewed_at)} · 评分 {item.rating} / 5
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        item.is_correct == null
                          ? "neutral"
                          : item.is_correct
                            ? "success"
                            : "danger"
                      }
                      variant="compact"
                    >
                      {item.is_correct == null
                        ? "未知"
                        : item.is_correct
                          ? "正确"
                          : "错误"}
                    </StatusBadge>
                  </div>
                  <dl className={styles.compactReviewStats}>
                    <div>
                      <dt>掌握度</dt>
                      <dd>
                        {item.mastery_percent == null
                          ? "—"
                          : `${item.mastery_percent}%`}
                      </dd>
                    </div>
                    <div>
                      <dt>下次复习</dt>
                      <dd>{formatLearningTimestamp(item.next_review_at)}</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ol>
            <div className="hidden overflow-x-auto sm:block">
              <table className={styles.reviewTable}>
                <caption className="sr-only">
                  最近复习评分、正确结果、掌握度与下次复习时间
                </caption>
                <thead>
                  <tr>
                    {["时间", "题目", "结果", "评分", "掌握度", "下次复习"].map(
                      (label) => (
                        <th key={label} scope="col">
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.history.map((item) => (
                    <tr key={item.id}>
                      <td className="whitespace-nowrap">
                        {formatLearningTimestamp(item.reviewed_at)}
                      </td>
                      <td className="max-w-[320px]">
                        <span className="line-clamp-2">
                          {item.question.content_text ||
                            `题目 #${item.question.question_id}`}
                        </span>
                      </td>
                      <td>
                        {item.is_correct == null
                          ? "未知"
                          : item.is_correct
                            ? "正确"
                            : "错误"}
                      </td>
                      <td>{item.rating} / 5</td>
                      <td>
                        {item.mastery_percent == null
                          ? "—"
                          : `${item.mastery_percent}%`}
                      </td>
                      <td className="whitespace-nowrap">
                        {formatLearningTimestamp(item.next_review_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <LearningEmpty text="暂无已确认的复习历史" />
        )}
      </section>
    </div>
  );
}
