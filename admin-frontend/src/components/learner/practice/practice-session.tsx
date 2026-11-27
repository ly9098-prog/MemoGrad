"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  LayoutGrid,
  Send,
  X,
} from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { resolveAssetUrl } from "@/lib/asset-url";
import { getQuestionTypeShortLabel } from "@/lib/question-types";
import {
  countAnswered,
  formatDuration,
  questionStemText,
  type PracticeSession,
} from "@/lib/learner/practice";
import type { PracticeQuestion } from "@/lib/api/learner-types";
import { PracticeQuestionInput } from "./practice-question-input";
import { AnswerSheet } from "./practice-answer-sheet";
import { useQuestionTimer } from "./practice-timer";

function LegacyQuestionImages({ question }: { question: PracticeQuestion }) {
  const urls = (question.image_url ?? [])
    .map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        const value = record.url ?? record.src ?? record.image_url;
        return typeof value === "string" ? value : "";
      }
      return "";
    })
    .filter(Boolean);
  if (urls.length === 0) return null;
  return (
    <div className="mt-3 grid gap-2">
      {urls.map((raw, index) => {
        const src = resolveAssetUrl(raw);
        if (!src) return null;
        return (
          // eslint-disable-next-line @next/next/no-img-element -- legacy question images
          <img
            key={`${raw}-${index}`}
            src={src}
            alt={`题目图片 ${index + 1}`}
            className="max-h-80 max-w-full rounded-xl border border-border/60 object-contain"
          />
        );
      })}
    </div>
  );
}

export function PracticeSessionView({
  session,
  submitting,
  error,
  onAnswer,
  onNavigate,
  onToggleMark,
  onSetUsedTime,
  onBackground,
  onSubmit,
  onExit,
  onDismissError,
}: {
  session: PracticeSession;
  submitting: boolean;
  error: string | null;
  onAnswer: (questionId: number, value: string) => void;
  onNavigate: (index: number) => void;
  onToggleMark: (questionId: number) => void;
  onSetUsedTime: (questionId: number, seconds: number) => void;
  onBackground: (ms: number) => void;
  onSubmit: (current?: { questionId: number; seconds: number }) => void;
  onExit: () => void;
  onDismissError: () => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const question = session.questions[session.currentIndex];
  const answered = countAnswered(session);
  const unanswered = Math.max(0, session.questions.length - answered);
  const elapsed = useQuestionTimer({
    questionId: question?.id ?? 0,
    onSettle: onSetUsedTime,
    onBackground,
  });

  if (!question) {
    return (
      <div className="rounded-[18px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        本组没有可作答的题目。
      </div>
    );
  }

  const isFirst = session.currentIndex === 0;
  const isLast = session.currentIndex === session.questions.length - 1;
  const marked = Boolean(session.marked[String(question.id)]);
  const answer = session.answers[String(question.id)] ?? "";
  const progress = Math.round(
    ((session.currentIndex + 1) / session.questions.length) * 100,
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setExitOpen(true)}
            disabled={submitting}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            退出
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">
              {session.subjectName || "练习"}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {session.mode === "sequential"
                ? "顺序推进"
                : session.mode === "smart"
                  ? "智能推荐"
                  : "随机挑战"}{" "}
              · 已答 {answered}/{session.questions.length}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3 text-xs tabular-nums text-muted-foreground">
            {formatDuration(elapsed)}
          </span>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            disabled={submitting}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            答题卡
          </button>
        </div>
      </header>

      <div
        role="progressbar"
        aria-label="答题进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        className="h-1.5 overflow-hidden rounded-full bg-secondary"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${progress}%` }}
        />
      </div>

      {session.sequentialProgress ? (
        <p className="text-[11px] text-muted-foreground">
          顺序进度：已完成 {session.sequentialProgress.completed_questions} /{" "}
          {session.sequentialProgress.total_questions} 题
          {session.sequentialProgress.cycle_completed ? "（本轮已完成）" : ""}
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive-light px-4 py-3 text-xs text-destructive"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="inline-flex min-h-8 items-center rounded-full px-2 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="关闭错误提示"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <section className="rounded-[18px] border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">
              {getQuestionTypeShortLabel(question.question_type)}
            </span>
            <span>第 {session.currentIndex + 1} 题</span>
            {question.knowledge_points?.length ? (
              <span className="truncate">
                {question.knowledge_points
                  .map((item) =>
                    typeof item === "string"
                      ? item
                      : item && typeof item === "object"
                        ? String(
                            (item as Record<string, unknown>).name ??
                              (item as Record<string, unknown>).knowledge_point ??
                              "",
                          )
                        : "",
                  )
                  .filter(Boolean)
                  .slice(0, 2)
                  .join(" · ")}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onToggleMark(question.id)}
            aria-pressed={marked}
            disabled={submitting}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              marked
                ? "border-warning/40 bg-warning-light text-warning-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            <Flag className="h-3 w-3" aria-hidden="true" />
            {marked ? "已标记" : "标记"}
          </button>
        </div>

        <div className="mt-4 whitespace-pre-wrap text-[15px] leading-7 text-foreground">
          <QuestionContentRenderer
            content={question.content}
            fallbackText={questionStemText(question)}
            showTableMetadata
            preserveCodeText
          />
        </div>
        <LegacyQuestionImages question={question} />

        <div className="mt-5 border-t border-border pt-4">
          <PracticeQuestionInput
            key={question.id}
            question={question}
            answer={answer}
            disabled={submitting}
            onChange={(value) => onAnswer(question.id, value)}
          />
        </div>
      </section>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card/95 p-2 shadow-[0_12px_32px_rgba(31,49,61,0.10)] backdrop-blur">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onNavigate(session.currentIndex - 1)}
            disabled={isFirst || submitting}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            上一题
          </button>
          <button
            type="button"
            onClick={() => onNavigate(session.currentIndex + 1)}
            disabled={isLast || submitting}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
          >
            下一题
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          {answer.trim() ? (
            <span className="hidden items-center gap-1 text-[11px] text-success sm:inline-flex">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              已作答
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={submitting}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {submitting ? "正在交卷…" : "交卷"}
          </button>
        </div>
      </div>

      <AnswerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        session={session}
        onNavigate={(index) => {
          if (!submitting) onNavigate(index);
        }}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="确认交卷？"
        description={
          unanswered > 0
            ? `还有 ${unanswered} 道题未作答，未答题目将计为跳过。交卷后可查看答案与解析。`
            : "交卷后可查看逐题答案解析与知识点变化。"
        }
        confirmText="交卷"
        loading={submitting}
        onConfirm={() => {
          setConfirmOpen(false);
          onSubmit({
            questionId: question.id,
            seconds: (session.usedTime[String(question.id)] ?? 0) + elapsed,
          });
        }}
        onCancel={() => setConfirmOpen(false)}
      />

      <ConfirmDialog
        open={exitOpen}
        title="退出本次练习？"
        description="当前进度会保存在本机草稿中，下次进入可继续；退出不会交卷。"
        confirmText="退出"
        cancelText="继续练习"
        danger
        onConfirm={() => {
          if (submitting) return;
          setExitOpen(false);
          onSetUsedTime(question.id, elapsed);
          onExit();
        }}
        onCancel={() => setExitOpen(false)}
      />
    </div>
  );
}