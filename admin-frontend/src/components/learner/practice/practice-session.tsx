"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Flag,
  LayoutGrid,
  Send,
  X,
} from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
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
            className="max-h-80 max-w-full rounded-lg border border-border/60 object-contain"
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
      <div className="rounded-2xl border border-border/70 bg-card p-8 text-center text-sm text-muted-foreground">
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
  const modeLabel =
    session.mode === "sequential"
      ? "顺序推进"
      : session.mode === "smart"
        ? "智能推荐"
        : "随机挑战";

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExitOpen(true)}
            disabled={submitting}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            退出
          </Button>
          <div className="min-w-0 border-l border-border/70 pl-3">
            <p className="truncate text-sm font-semibold text-foreground">
              {session.subjectName || "练习"}
            </p>
            <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
              {modeLabel}
              <span className="mx-1.5 text-border">/</span>
              已答 {answered} · 共 {session.questions.length} 题
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 text-xs tabular-nums text-muted-foreground"
            aria-label={`本题已用时 ${formatDuration(elapsed)}`}
          >
            <Clock3 className="h-3 w-3" aria-hidden="true" />
            {formatDuration(elapsed)}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setSheetOpen(true)}
            disabled={submitting}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            答题卡
          </Button>
        </div>
      </header>

      <div className="flex items-center gap-3">
        <div
          role="progressbar"
          aria-label="答题进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="h-1 flex-1 overflow-hidden rounded-full bg-secondary"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
          {session.currentIndex + 1} / {session.questions.length}
        </span>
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
            className="inline-flex min-h-7 items-center rounded px-1.5 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="关闭错误提示"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <section className="rounded-2xl border border-border/70 bg-card px-5 py-5 shadow-[0_1px_2px_rgba(31,72,100,0.04)] sm:px-7 sm:py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[11px] leading-5 text-muted-foreground">
            <span className="font-medium text-foreground">
              {getQuestionTypeShortLabel(question.question_type)}
            </span>
            <span className="tabular-nums">第 {session.currentIndex + 1} 题</span>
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
          <Button
            type="button"
            variant={marked ? "success" : "ghost"}
            size="sm"
            onClick={() => onToggleMark(question.id)}
            aria-pressed={marked}
            disabled={submitting}
          >
            <Flag className="h-3 w-3" aria-hidden="true" />
            {marked ? "已标记" : "标记"}
          </Button>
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

        <div className="mt-5 border-t border-border/70 pt-4">
          <PracticeQuestionInput
            key={question.id}
            question={question}
            answer={answer}
            disabled={submitting}
            onChange={(value) => onAnswer(question.id, value)}
          />
        </div>
      </section>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-card/95 p-2 shadow-[0_10px_30px_rgba(31,72,100,0.10)] backdrop-blur">
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onNavigate(session.currentIndex - 1)}
            disabled={isFirst || submitting}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            上一题
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onNavigate(session.currentIndex + 1)}
            disabled={isLast || submitting}
          >
            下一题
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {answer.trim() ? (
            <span className="hidden items-center gap-1 text-[11px] text-success sm:inline-flex">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              已作答
            </span>
          ) : null}
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setConfirmOpen(true)}
            disabled={submitting}
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {submitting ? "正在交卷…" : "交卷"}
          </Button>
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