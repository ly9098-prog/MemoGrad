"use client";

import { ChevronDown, Eye } from "lucide-react";
import { QuestionCopyControl } from "@/components/questions/question-copy-control";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import type {
  LearningPracticeGroup,
  LearningPracticeRecord,
  LearningPracticeRecordDetail,
  PaginatedResponse,
} from "@/lib/api/types";
import {
  formatDuration,
  formatLearningTimestamp,
  learningPracticeModeLabel,
  learningProjectionStateLabel,
  learningQuestionVersionLabel,
} from "@/lib/learning-analytics";
import { getQuestionTypeShortLabel } from "@/lib/question-types";
import { cn } from "@/lib/utils";
import styles from "../learning-analytics.module.css";
import { LearningEmpty, LearningError, LearningLoading } from "./learning-detail-states";
import { LearningQuestion } from "./learning-question";

export function LearningPracticeGroups({
  data,
  loading,
  expandedGroupKey,
  records,
  recordsLoading,
  recordsError,
  onToggle,
  onRetryRecords,
  onOpenDetail,
  onCopyMessage,
}: {
  data?: PaginatedResponse<LearningPracticeGroup>;
  loading: boolean;
  expandedGroupKey: string | null;
  records?: PaginatedResponse<LearningPracticeRecord>;
  recordsLoading: boolean;
  recordsError: Error | null;
  onToggle: (groupKey: string) => void;
  onRetryRecords: () => void;
  onOpenDetail: (id: number) => void;
  onCopyMessage: (message: string) => void;
}) {
  if (loading && !data) return <LearningLoading />;
  if (!data?.items.length) return <LearningEmpty text="所选范围内暂无答题记录" />;
  return (
    <div aria-busy={loading}>
      <div className={styles.listCountLine}>
        <span>当前筛选共 {data.total.toLocaleString("zh-CN")} 组练习</span>
        <span>
          本页 {data.items.length} 组 · 第 {data.page} /{" "}
          {Math.max(1, data.total_pages)} 页
        </span>
      </div>
      <div className={styles.practiceGroupList}>
        {data.items.map((item, index) => {
          const expanded = expandedGroupKey === item.group_key;
          return (
            <article key={item.group_key} className={styles.practiceGroup}>
              <button
                type="button"
                className={styles.practiceGroupToggle}
                aria-expanded={expanded}
                onClick={() => onToggle(item.group_key)}
              >
                <span className={styles.practiceGroupIndex}>
                  {String((data.page - 1) * data.page_size + index + 1).padStart(2, "0")}
                </span>
                <span className={styles.practiceGroupMain}>
                  <span className={styles.practiceGroupTitle}>
                    {item.question_count} 题 · {item.subject_name || "科目未记录"}
                  </span>
                  <span className={styles.practiceGroupSub}>
                    {formatLearningTimestamp(item.last_answered_at)} ·{" "}
                    {learningPracticeModeLabel(item.mode)}
                    {item.practice_session_id
                      ? ` · 批次 #${item.practice_session_id}`
                      : " · 历史记录"}
                  </span>
                </span>
                <span className={styles.practiceGroupStats}>
                  <span>
                    <strong>{item.correct_count}</strong> 对
                  </span>
                  <span data-tone="danger">
                    <strong>{item.wrong_count}</strong> 错
                  </span>
                  <span>
                    {item.duration_sec == null
                      ? "用时未记录"
                      : `用时 ${formatDuration(item.duration_sec)}`}
                  </span>
                </span>
                <ChevronDown
                  className={styles.practiceGroupChevron}
                  data-expanded={expanded}
                  aria-hidden="true"
                />
              </button>
              {expanded ? (
                <div className={styles.practiceGroupBody}>
                  {recordsLoading ? <LearningLoading /> : null}
                  {recordsError ? (
                    <LearningError
                      message={recordsError.message.slice(0, 200)}
                      onRetry={onRetryRecords}
                    />
                  ) : null}
                  {records && !recordsLoading ? (
                    <LearningPracticeRecords
                      data={records}
                      loading={false}
                      compact
                      onOpenDetail={onOpenDetail}
                      onCopyMessage={onCopyMessage}
                    />
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function LearningPracticeRecords({
  data,
  loading,
  onOpenDetail,
  onCopyMessage,
  compact = false,
}: {
  data?: PaginatedResponse<LearningPracticeRecord>;
  loading: boolean;
  onOpenDetail: (id: number) => void;
  onCopyMessage: (message: string) => void;
  compact?: boolean;
}) {
  if (loading && !data) return <LearningLoading />;
  if (!data?.items.length) return <LearningEmpty text="所选范围内暂无答题记录" />;
  return (
    <div aria-busy={loading}>
      {!compact ? (
        <div className={styles.listCountLine}>
          <span>当前筛选共 {data.total.toLocaleString("zh-CN")} 条记录</span>
          <span>
            本页 {data.items.length} 条 · 第 {data.page} /{" "}
            {Math.max(1, data.total_pages)} 页
          </span>
        </div>
      ) : null}
      <div className={compact ? styles.groupRecordList : styles.recordList}>
        {data.items.map((item) => (
          <article
            key={item.id}
            className={cn(styles.record, styles.clickableRecord)}
            onClick={() => onOpenDetail(item.id)}
          >
            <div className={styles.recordMeta}>
              <StatusBadge tone={item.is_correct ? "success" : "danger"} variant="compact">
                {item.is_correct ? "答对" : "答错"}
              </StatusBadge>
              <span>{formatLearningTimestamp(item.answered_at)}</span>
              <span>{item.question.subject_name || "科目未记录"}</span>
              <span>{learningPracticeModeLabel(item.mode)}</span>
              <span>{getQuestionTypeShortLabel(item.question_type)}</span>
              <span>
                {item.used_time == null
                  ? "耗时未采集"
                  : `耗时 ${formatDuration(item.used_time)}`}
              </span>
              <span className={styles.recordEnd}>
                {learningQuestionVersionLabel(item.question.version)}
              </span>
            </div>
            <LearningQuestion question={item.question} showAnswer={false} />
            <div className={styles.recordFoot}>
              <span>
                用户答案：
                <span className={styles.answerText} data-correct={item.is_correct}>
                  {item.user_answer || "空答案"}
                </span>
              </span>
              <span>同步状态：{learningProjectionStateLabel(item.projection_state)}</span>
              <span className={styles.recordTools}>
                <QuestionCopyControl
                  question={item.question}
                  onMessage={onCopyMessage}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className={`${styles.recordAction} h-8 gap-1 text-xs`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenDetail(item.id);
                  }}
                >
                  <Eye className="h-3.5 w-3.5" />
                  作答详情
                </Button>
              </span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function DetailFact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.detailFact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function LearningPracticeRecordDrawer({
  open,
  data,
  loading,
  error,
  onClose,
  onRetry,
  onCopyMessage,
}: {
  open: boolean;
  data?: LearningPracticeRecordDetail;
  loading: boolean;
  error: Error | null;
  onClose: () => void;
  onRetry: () => void;
  onCopyMessage: (message: string) => void;
}) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      ariaLabel="单次作答详情"
      title="单次作答详情"
      className="w-full max-w-[760px]"
    >
      {loading ? <LearningLoading /> : null}
      {error ? (
        <LearningError
          message={error.message.slice(0, 200)}
          onRetry={onRetry}
        />
      ) : null}
      {data ? (
        <div className="space-y-5">
          <div className="flex justify-end">
            <QuestionCopyControl
              question={data.question}
              onMessage={onCopyMessage}
            />
          </div>
          <div className={styles.recordMeta}>
            <StatusBadge tone={data.is_correct ? "success" : "danger"} variant="compact">
              {data.is_correct ? "答对" : "答错"}
            </StatusBadge>
            <span>{formatLearningTimestamp(data.answered_at)}</span>
            <span>{learningPracticeModeLabel(data.mode)}</span>
            <span>
              {data.used_time == null
                ? "耗时未采集"
                : `耗时 ${formatDuration(data.used_time)}`}
            </span>
            <span className={styles.recordEnd}>
              {learningQuestionVersionLabel(data.question.version)}
            </span>
          </div>
          <LearningQuestion question={data.question} />
          <dl className={styles.detailFacts}>
            <DetailFact label="用户答案">
              <span
                className={styles.answerText}
                data-correct={data.is_correct}
              >
                {data.user_answer || "空答案"}
              </span>
            </DetailFact>
            <DetailFact label="同步状态">
              {learningProjectionStateLabel(data.projection_state)}
            </DetailFact>
            <DetailFact label="题目版本">
              {learningQuestionVersionLabel(data.question.version)}
            </DetailFact>
            <DetailFact label="练习模式">
              {learningPracticeModeLabel(data.mode)}
            </DetailFact>
          </dl>
        </div>
      ) : null}
    </Drawer>
  );
}
