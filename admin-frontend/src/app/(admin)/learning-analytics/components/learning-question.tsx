"use client";

import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { QuestionOptions } from "@/components/question-options";
import { normalizeQuestionOptions } from "@/lib/question-options";
import type { LearningQuestionSnapshot } from "@/lib/api/types";
import { learningQuestionVersionLabel } from "@/lib/learning-analytics";
import styles from "../learning-analytics.module.css";

export function LearningQuestion({
  question,
  showAnswer = true,
}: {
  question: LearningQuestionSnapshot;
  showAnswer?: boolean;
}) {
  if (!question.available) {
    return (
      <div className="border-y border-dashed border-border py-3 text-xs text-muted-foreground">
        历史题目版本已不可读取，未用当前题面替代。
      </div>
    );
  }
  const options = normalizeQuestionOptions(question.options ?? null);
  return (
    <div className="space-y-2">
      <div className={styles.questionBody}>
        <QuestionContentRenderer
          content={question.content}
          fallbackText={question.content_text ?? ""}
          showTableMetadata
        />
      </div>
      {options.length ? (
        <QuestionOptions options={options} layout="inline" />
      ) : null}
      {showAnswer ? (
        <>
          <dl className={styles.detailFacts}>
            <Detail label="题目答案">
              <span className="whitespace-pre-wrap break-words font-medium">
                {question.answer ?? "—"}
              </span>
            </Detail>
            <Detail label="题目版本">
              {learningQuestionVersionLabel(question.version)}
            </Detail>
          </dl>
          {question.analysis ? (
            <div className={styles.analysisBlock}>
              <p className={styles.analysisLabel}>解析</p>
              <p className={`${styles.analysisText} whitespace-pre-wrap`}>
                {question.analysis}
              </p>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={styles.detailFact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
