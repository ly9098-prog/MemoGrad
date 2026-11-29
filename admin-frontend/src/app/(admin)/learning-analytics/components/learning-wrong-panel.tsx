"use client";

import { ChevronRight } from "lucide-react";
import { QuestionCopyControl } from "@/components/questions/question-copy-control";
import { StatusBadge } from "@/components/status-badge";
import type {
  LearningWrongQuestion,
  PaginatedResponse,
} from "@/lib/api/types";
import {
  formatLearningTimestamp,
  learningErrorTypeLabel,
  learningQuestionVersionLabel,
} from "@/lib/learning-analytics";
import { getQuestionTypeShortLabel } from "@/lib/question-types";
import { cn } from "@/lib/utils";
import styles from "../learning-analytics.module.css";
import { LearningEmpty, LearningLoading } from "./learning-detail-states";
import { LearningQuestion } from "./learning-question";

export function LearningWrongQuestions({
  data,
  loading,
  onOpenDetail,
  onCopyMessage,
}: {
  data?: PaginatedResponse<LearningWrongQuestion>;
  loading: boolean;
  onOpenDetail: (item: LearningWrongQuestion) => void;
  onCopyMessage: (message: string) => void;
}) {
  if (loading && !data) return <LearningLoading />;
  if (!data?.items.length) return <LearningEmpty text="当前筛选下没有错题" />;
  return (
    <div aria-busy={loading}>
      <div className={styles.listCountLine}>
        <span>当前筛选共 {data.total.toLocaleString("zh-CN")} 道错题</span>
        <span>
          本页 {data.items.length} 条 · 第 {data.page} / {Math.max(1, data.total_pages)} 页
        </span>
      </div>
      <div className={styles.recordList}>
        {data.items.map((item) => (
          <article
            key={item.id}
            className={cn(styles.record, styles.clickableRecord)}
            onClick={() => onOpenDetail(item)}
          >
            <div className={styles.recordMeta}>
              <StatusBadge
                tone={
                  item.is_active
                    ? item.mastered
                      ? "success"
                      : "warning"
                    : "neutral"
                }
                variant="compact"
              >
                {!item.is_active ? "已移除" : item.mastered ? "已掌握" : "未掌握"}
              </StatusBadge>
              <span>{item.question.subject_name || "科目未记录"}</span>
              <span>{getQuestionTypeShortLabel(item.question.question_type)}</span>
              <span>累计答错 {item.wrong_attempt_count} 次</span>
              <span>复习 {item.review_count} 次</span>
              <span className={styles.recordEnd}>
                {learningQuestionVersionLabel(item.question.version)}
              </span>
            </div>
            <LearningQuestion question={item.question} showAnswer={false} />
            <div className={styles.recordFoot}>
              <span>
                最近错误答案：
                <span className={styles.answerText} data-correct={false}>
                  {item.wrong_answer || "未记录"}
                </span>
              </span>
              <span>错因：{learningErrorTypeLabel(item.error_type)}</span>
              <span>最近复习：{formatLearningTimestamp(item.last_review_at)}</span>
              {item.mastered_at ? (
                <span>掌握于 {formatLearningTimestamp(item.mastered_at)}</span>
              ) : null}
              <span className={styles.recordTools}>
                <QuestionCopyControl
                  question={item.question}
                  onMessage={onCopyMessage}
                />
                <button
                  type="button"
                  className={styles.tableDetailButton}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenDetail(item);
                  }}
                >
                  查看详情
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
