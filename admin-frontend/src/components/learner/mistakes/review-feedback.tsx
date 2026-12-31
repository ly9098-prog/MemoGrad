"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Layers, XCircle } from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { QuestionImageList } from "@/components/questions/question-image-list";
import { QuestionAnalysis } from "@/components/questions/question-analysis";
import { QuestionAnswerDisplay } from "@/components/questions/question-answer-display";
import { Button } from "@/components/ui/button";
import { learnerGet } from "@/lib/learner/api";
import type {
  ReviewGradeResult,
  ReviewQuestion,
  ReviewVariantsResponse,
} from "@/lib/api/learner-types";
import {
  buildVariantPracticeHref,
  formatReviewNextDate,
  reviewGradeSummary,
  reviewStageLabel,
} from "@/lib/learner/review";

function VariantPanel({ question }: { question: ReviewQuestion }) {
  const query = useQuery({
    queryKey: ["review-variants", question.question_id],
    queryFn: () =>
      learnerGet<ReviewVariantsResponse>(
        `/review/questions/${question.question_id}/variants`,
        { limit: 3 },
      ),
    staleTime: 60_000,
  });

  if (query.isLoading) {
    return <p className="mt-3 text-xs text-muted-foreground">正在查找同知识点变式…</p>;
  }
  if (query.isError) {
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        变式暂时加载失败，不影响本次复习结果。
      </p>
    );
  }
  const variants = query.data?.variants ?? [];
  if (variants.length === 0) {
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        暂无合适的同知识点变式；原复习任务仍按本次结果安排。
      </p>
    );
  }
  return (
    <div className="mt-3 grid gap-2">
      {variants.map((variant) => {
        const href = buildVariantPracticeHref(variant);
        return (
          <div
            key={variant.question_id}
            className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-secondary/25 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="truncate text-xs text-foreground">{variant.stem}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {variant.knowledge_points.join(" · ") || "同知识点"}
              </p>
            </div>
            {href ? (
              <Link
                href={href}
                className="shrink-0 text-xs font-medium text-primary hover:underline"
              >
                练变式
              </Link>
            ) : (
              <span className="shrink-0 text-[11px] text-muted-foreground">暂不可练</span>
            )}
          </div>
        );
      })}
      <p className="text-[11px] text-muted-foreground">
        变式会进入普通练习，不重复消耗本组复习任务。
      </p>
    </div>
  );
}

function FeedbackCard({
  result,
  question,
  index,
  answer,
}: {
  result: ReviewGradeResult;
  question: ReviewQuestion | undefined;
  index: number;
  answer: string;
}) {
  const [showVariants, setShowVariants] = useState(false);
  const correct = result.success && result.is_correct;
  const failed = !result.success;
  const stage = result.success
    ? reviewStageLabel(result.review_stage || question?.review_stage)
    : "";
  return (
    <article className="border-b border-border/60 px-5 py-5 last:border-b-0 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          {correct ? (
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
          ) : (
            <XCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
          )}
          第 {index + 1} 题
          {stage ? (
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
              {stage}
            </span>
          ) : null}
          {question?.priority_reason ? (
            <span className="text-[11px] font-normal text-muted-foreground">
              {question.priority_reason}
            </span>
          ) : null}
        </div>
        <span className={failed ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {failed
            ? "本题未计入，刷新后可重做"
            : correct
              ? "答对"
              : "答错，已加入下次巩固"}
        </span>
      </header>

      {failed ? (
        <p className="mt-3 rounded-xl border border-destructive/25 bg-destructive-light px-3 py-2 text-xs text-destructive">
          {result.error || "本题未能提交，请刷新任务后重试。"}
        </p>
      ) : (
        <>
          {question ? (
            <>
              <div className="mt-3 text-sm leading-6 text-foreground">
                <QuestionContentRenderer
                  content={question.content}
                  fallbackText={question.stem}
                  showTableMetadata
                  preserveCodeText
                />
              </div>
              <QuestionImageList
                images={question.image_url}
                content={question.content}
                className="mt-3"
              />
            </>
          ) : null}
          <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">我的答案</dt>
              <dd className="mt-1 text-foreground">
                <QuestionAnswerDisplay
                  questionType={question?.question_type ?? ""}
                  answer={answer}
                />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">正确答案</dt>
              <dd className="mt-1 text-foreground">
                <QuestionAnswerDisplay
                  questionType={question?.question_type ?? ""}
                  answer={result.correct_answer}
                />
              </dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-muted-foreground">
            {result.mastered ? (
              <span>已自动巩固，不再进入到期队列</span>
            ) : (
              <>
                <span>下次复习：{formatReviewNextDate(result.next_review_at)}</span>
                <span>建议间隔：{result.interval_after} 天</span>
              </>
            )}
            <span>复习阶段：{stage || reviewStageLabel(question?.review_stage)}</span>
            <span>参考掌握度：{result.mastery_percent}%（阶段映射，非记忆概率）</span>
          </div>
          <details className="mt-3 rounded-xl border border-border/60 bg-secondary/20">
            <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-foreground">
              查看解析
            </summary>
            <div className="border-t border-border/60 px-3 py-3">
              <QuestionAnalysis value={result.analysis || "暂无解析"} compact />
            </div>
          </details>
          {question && result.success ? (
            <div className="mt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowVariants((value) => !value)}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                {showVariants ? "收起同知识点变式" : "同知识点变式"}
              </Button>
              {showVariants ? <VariantPanel question={question} /> : null}
            </div>
          ) : null}
        </>
      )}
    </article>
  );
}

export function ReviewFeedback({
  results,
  questions,
  answers,
  remainingAfter,
  busy,
  needsRefresh,
  onContinue,
  onRefresh,
}: {
  results: ReviewGradeResult[];
  questions: ReviewQuestion[];
  answers: Record<number, string>;
  remainingAfter: number;
  busy: boolean;
  needsRefresh: boolean;
  onContinue: () => void;
  onRefresh: () => void;
}) {
  const questionById = new Map(questions.map((question) => [question.question_id, question]));
  const summary = reviewGradeSummary({
    total: results.length,
    correct_count: results.filter((item) => item.success && item.is_correct).length,
    wrong_count: results.filter((item) => item.success && !item.is_correct).length,
    results,
  });
  return (
    <div>
      <div className="border-b border-border/60 px-5 py-5 sm:px-6">
        <h2 className="text-[15px] font-semibold text-foreground">本组复盘</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          答对 {summary.correct} 道，答错 {summary.wrong} 道
          {summary.failed > 0 ? `，${summary.failed} 道需要刷新后重做` : ""}。
          未作答的题会留在待复习队列，不会丢失。
        </p>
        {remainingAfter > 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            今日还剩 {remainingAfter} 道待复习，可继续下一组。
          </p>
        ) : (
          <p className="mt-2 text-xs text-success">今日复习任务已全部完成。</p>
        )}
        {needsRefresh ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-foreground/25 bg-warning-light px-3 py-2.5 text-xs text-warning-foreground">
            <span>部分题目版本或任务状态已变化，请刷新后领取最新任务；已成功题目不会重复计入。</span>
            <Button type="button" variant="secondary" size="sm" onClick={onRefresh} disabled={busy}>
              刷新任务
            </Button>
          </div>
        ) : null}
      </div>
      {results.map((result, index) => (
        <FeedbackCard
          key={`${result.schedule_id}-${result.occurrence_seq}`}
          result={result}
          question={questionById.get(result.question_id)}
          index={index}
          answer={answers[result.question_id] ?? ""}
        />
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 px-5 py-4 sm:px-6">
        <Link href="/mistakes" className="text-xs text-muted-foreground hover:text-foreground">
          返回错题本
        </Link>
        <Button type="button" onClick={needsRefresh ? onRefresh : onContinue} disabled={busy}>
          {busy
            ? "正在整理下一组…"
            : needsRefresh
              ? "刷新任务"
              : remainingAfter > 0
                ? "继续下一组"
                : "查看今日结果"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
