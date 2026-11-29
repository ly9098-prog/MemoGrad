"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowUpToLine,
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
import { ProgressBar } from "@/components/ui/progress-bar";
import { resolveAssetUrl } from "@/lib/asset-url";
import { getQuestionTypeShortLabel } from "@/lib/question-types";
import {
  countAnswered,
  formatDuration,
  isQuestionAnswered,
  practiceModeLabel,
  questionStemText,
  type PracticeSession,
} from "@/lib/learner/practice";
import { formatKnowledgePointNames } from "@/lib/learner/knowledge-points";
import type { PracticeQuestion } from "@/lib/api/learner-types";
import { PracticeQuestionInput } from "./practice-question-input";
import {
  AnswerSheet,
  AnswerSheetLegend,
  PracticeQuestionGrid,
} from "./practice-answer-sheet";
import { useQuestionTimer } from "./practice-timer";
import {
  findScrollTarget,
  practiceQuestionDomId,
  scrollPracticeQuestionIntoView,
  scrollPracticeToTop,
} from "./practice-scroll";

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

/**
 * Tracks the question nearest the reading line. Question timings settle on
 * change, so a vertical paper still produces per-question durations without
 * forcing the learner through a carousel.
 */
function useActiveQuestionId(
  session: PracticeSession,
): [number | null, (questionId: number) => void] {
  const initialIndex = Math.min(
    Math.max(0, session.currentIndex),
    Math.max(0, session.questions.length - 1),
  );
  const [activeId, setActiveId] = useState<number | null>(
    session.questions[initialIndex]?.id ?? null,
  );
  const restoredRef = useRef(false);

  useLayoutEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const target =
      session.questions[
        Math.min(session.currentIndex, session.questions.length - 1)
      ];
    if (session.currentIndex > 0 && target) {
      scrollPracticeQuestionIntoView(target.id, "auto");
      return;
    }
    scrollPracticeToTop("[data-practice-session]", "auto");
  }, [session.currentIndex, session.questions]);

  useEffect(() => {
    let frame = 0;
    const container = findScrollTarget(
      document.getElementById(
        practiceQuestionDomId(session.questions[0]?.id ?? 0),
      ),
    );
    const update = () => {
      frame = 0;
      const bounds =
        container instanceof HTMLElement
          ? (() => {
              const rect = container.getBoundingClientRect();
              return {
                top: rect.top,
                bottom: rect.bottom,
                height: rect.height,
              };
            })()
          : { top: 0, bottom: window.innerHeight, height: window.innerHeight };
      const anchor = bounds.top + bounds.height * 0.28;
      let nextId: number | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const question of session.questions) {
        const element = document.getElementById(
          practiceQuestionDomId(question.id),
        );
        if (!element) continue;
        const rect = element.getBoundingClientRect();
        if (rect.bottom < bounds.top || rect.top > bounds.bottom) continue;
        const distance = Math.abs(rect.top - anchor);
        if (distance < bestDistance) {
          bestDistance = distance;
          nextId = question.id;
        }
      }
      if (nextId != null) {
        setActiveId((current) => (current === nextId ? current : nextId));
      }
    };
    const onScroll = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(update);
    };

    update();
    container.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      container.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, [session.questions]);

  return [activeId, setActiveId];
}

function PracticeSidebar({
  session,
  activeQuestionId,
  activeIndex,
  answered,
  markedCount,
  elapsed,
  modeLabel,
  submitting,
  onJump,
  onRequestSubmit,
  onRequestExit,
}: {
  session: PracticeSession;
  activeQuestionId: number | null;
  activeIndex: number;
  answered: number;
  markedCount: number;
  elapsed: number;
  modeLabel: string;
  submitting: boolean;
  onJump: (questionId: number) => void;
  onRequestSubmit: () => void;
  onRequestExit: () => void;
}) {
  const total = session.questions.length;
  const unanswered = Math.max(0, total - answered);
  const progress = total > 0 ? Math.round((answered / total) * 100) : 0;

  return (
    <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-[0_1px_2px_rgba(31,72,100,0.03)]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium text-primary">练习进度</p>
          <p className="mt-1 text-[30px] font-medium leading-none tracking-[-0.03em] tabular-nums text-foreground">
            {answered}
            <span className="text-sm font-normal text-muted-foreground">
              {" "}
              / {total}
            </span>
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">已作答</p>
        </div>
        <span className="rounded-full border border-border/70 bg-secondary/40 px-2.5 py-1 text-[11px] tabular-nums text-muted-foreground">
          标记 {markedCount}
        </span>
      </div>

      <ProgressBar
        value={progress}
        ariaLabel="练习进度"
        className="mt-3"
      />

      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-border/60 pt-4 text-[11px]">
        <div>
          <dt className="text-muted-foreground">当前题</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-foreground">
            {activeIndex + 1} / {total}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">未作答</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-foreground">
            {unanswered}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">当前题用时</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-foreground">
            {formatDuration(elapsed)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">模式</dt>
          <dd className="mt-0.5 truncate font-medium text-foreground">
            {modeLabel}
          </dd>
        </div>
      </dl>

      <div className="mt-4 border-t border-border/60 pt-4">
        <p className="text-[11px] font-medium text-muted-foreground">答题卡</p>
        <div className="mt-2">
          <AnswerSheetLegend />
        </div>
        <PracticeQuestionGrid
          session={session}
          activeQuestionId={activeQuestionId}
          onJump={onJump}
          className="mt-3"
        />
      </div>

      <Button
        type="button"
        className="mt-4 w-full"
        onClick={onRequestSubmit}
        disabled={submitting}
      >
        <Send className="h-3.5 w-3.5" aria-hidden="true" />
        {submitting ? "正在交卷…" : "交卷"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="mt-2 w-full"
        onClick={onRequestExit}
        disabled={submitting}
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        退出练习
      </Button>
      <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
        退出后进度会保存在本机草稿中，下次进入可主动选择继续。
      </p>
    </div>
  );
}

const QuestionCard = memo(function QuestionCard({
  question,
  index,
  total,
  answer,
  marked,
  active,
  submitting,
  onAnswer,
  onToggleMark,
  onActivate,
}: {
  question: PracticeQuestion;
  index: number;
  total: number;
  answer: string;
  marked: boolean;
  active: boolean;
  submitting: boolean;
  onAnswer: (questionId: number, value: string) => void;
  onToggleMark: (questionId: number) => void;
  onActivate: (questionId: number) => void;
}) {
  const answered = isQuestionAnswered(question, answer);
  const kp = formatKnowledgePointNames(question.knowledge_points, 3);

  return (
    <article
      id={practiceQuestionDomId(question.id)}
      aria-label={`第 ${index + 1} 题`}
      onFocusCapture={() => onActivate(question.id)}
      onPointerDown={() => onActivate(question.id)}
      className={`scroll-mt-36 rounded-2xl border bg-card px-5 py-5 transition-colors sm:px-6 sm:py-6 lg:scroll-mt-24 ${
        active
          ? "border-primary/30 shadow-[0_18px_40px_-34px_rgba(31,72,100,0.5)]"
          : "border-border/60"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-medium tabular-nums ${
              active
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-secondary-foreground"
            }`}
          >
            {index + 1}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[11px] leading-5 text-muted-foreground">
              <span className="font-medium text-foreground">
                {getQuestionTypeShortLabel(question.question_type)}
              </span>
              <span className="tabular-nums">
                第 {index + 1} / {total} 题
              </span>
              {answered ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  已作答
                </span>
              ) : (
                <span>未作答</span>
              )}
            </div>
            {kp ? (
              <p className="mt-0.5 truncate text-[11px] leading-5 text-muted-foreground">
                {kp}
              </p>
            ) : null}
          </div>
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

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
        <span>{answered ? "答案已保存" : "选择或填写答案后自动保存"}</span>
        <span className="tabular-nums">第 {index + 1} 题</span>
      </div>
    </article>
  );
});

export function PracticeSessionView({
  session,
  submitting,
  error,
  onAnswer,
  onToggleMark,
  onSetUsedTime,
  onBackground,
  onNavigate,
  onSubmit,
  onExit,
  onDismissError,
}: {
  session: PracticeSession;
  submitting: boolean;
  error: string | null;
  onAnswer: (questionId: number, value: string) => void;
  onToggleMark: (questionId: number) => void;
  onSetUsedTime: (questionId: number, seconds: number) => void;
  onBackground: (ms: number) => void;
  onNavigate: (index: number) => void;
  onSubmit: (current?: { questionId: number; seconds: number }) => void;
  onExit: () => void;
  onDismissError: () => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const backToTopTimerRef = useRef<number | null>(null);
  const backToTopHoldRef = useRef(false);
  const backToTopEligibleRef = useRef(false);
  const [activeQuestionId, setActiveQuestionId] =
    useActiveQuestionId(session);
  const activeIndex = Math.max(
    0,
    session.questions.findIndex((item) => item.id === activeQuestionId),
  );
  const activeQuestion = session.questions[activeIndex];
  const answered = countAnswered(session);
  const total = session.questions.length;
  const unanswered = Math.max(0, total - answered);
  const markedCount = Object.values(session.marked).filter(Boolean).length;
  const progress = total > 0 ? Math.round((answered / total) * 100) : 0;
  const { elapsed, settle: settleQuestionTimer } = useQuestionTimer({
    questionId: activeQuestion?.id ?? 0,
    onSettle: onSetUsedTime,
    onBackground,
  });

  const clearBackToTopTimer = useCallback(() => {
    if (backToTopTimerRef.current != null) {
      window.clearTimeout(backToTopTimerRef.current);
      backToTopTimerRef.current = null;
    }
  }, []);

  const scheduleBackToTopHide = useCallback(() => {
    clearBackToTopTimer();
    if (!backToTopEligibleRef.current || backToTopHoldRef.current) return;
    backToTopTimerRef.current = window.setTimeout(() => {
      backToTopTimerRef.current = null;
      if (!backToTopHoldRef.current) setShowBackToTop(false);
    }, 3_000);
  }, [clearBackToTopTimer]);

  const hideBackToTop = useCallback(() => {
    clearBackToTopTimer();
    backToTopEligibleRef.current = false;
    backToTopHoldRef.current = false;
    setShowBackToTop(false);
  }, [clearBackToTopTimer]);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-practice-session]");
    const container = findScrollTarget(root);
    const onScroll = () => {
      const top =
        container instanceof HTMLElement ? container.scrollTop : window.scrollY;
      backToTopEligibleRef.current = top > 360;
      if (!backToTopEligibleRef.current) {
        hideBackToTop();
        return;
      }
      setShowBackToTop(true);
      scheduleBackToTopHide();
    };
    onScroll();
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", onScroll);
      clearBackToTopTimer();
    };
  }, [clearBackToTopTimer, hideBackToTop, scheduleBackToTopHide]);

  useEffect(() => {
    if (activeQuestionId == null) return;
    const index = session.questions.findIndex(
      (item) => item.id === activeQuestionId,
    );
    if (index >= 0) onNavigate(index);
  }, [activeQuestionId, onNavigate, session.questions]);

  if (!activeQuestion) {
    return (
      <div className="rounded-2xl border border-border/70 bg-card p-8 text-center text-sm text-muted-foreground">
        本组没有可作答的题目。
      </div>
    );
  }

  const modeLabel = practiceModeLabel(session.mode);

  return (
    <div
      data-practice-session
      className="space-y-5 pb-24 pt-16 lg:pb-0 lg:pt-8"
    >
      <header className="fixed inset-x-0 top-16 z-20 flex min-h-16 items-center justify-between gap-3 border-b border-border/70 bg-background/95 px-4 backdrop-blur transition-[left] duration-500 ease-out motion-reduce:transition-none lg:left-[var(--admin-sidebar-width)] lg:top-0 lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-3">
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
            <p className="mt-0.5 truncate text-[11px] leading-4 text-muted-foreground">
              {modeLabel}
              <span className="mx-1.5 text-border">/</span>
              已答 {answered} · 共 {total} 题
            </p>
          </div>
        </div>
        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          <span
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 text-xs tabular-nums text-muted-foreground"
            aria-label={`当前题已用时 ${formatDuration(elapsed)}`}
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
            className="lg:hidden"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            答题卡
          </Button>
        </div>
      </header>

      <div className="flex items-center gap-3">
        <ProgressBar
          value={progress}
          ariaLabel="答题进度"
          className="h-1 flex-1"
        />
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
          已答 {answered} / {total}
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

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_292px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {session.questions.map((question, index) => (
            <QuestionCard
              key={question.id}
              question={question}
              index={index}
              total={total}
              answer={session.answers[String(question.id)] ?? ""}
              marked={Boolean(session.marked[String(question.id)])}
              active={question.id === activeQuestionId}
              submitting={submitting}
              onAnswer={onAnswer}
              onToggleMark={onToggleMark}
              onActivate={setActiveQuestionId}
            />
          ))}

          <section className="rounded-2xl border border-dashed border-border/80 bg-card px-5 py-6 text-center">
            <p className="text-sm font-medium text-foreground">已到最后一题</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              检查答题卡中的未答题，或直接交卷查看解析。
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setSheetOpen(true)}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                检查答题卡
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setConfirmOpen(true)}
                disabled={submitting}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {submitting ? "正在交卷…" : "交卷"}
              </Button>
            </div>
          </section>
        </div>

        <aside className="hidden lg:sticky lg:top-20 lg:block">
          <PracticeSidebar
            session={session}
            activeQuestionId={activeQuestionId}
            activeIndex={activeIndex}
            answered={answered}
            markedCount={markedCount}
            elapsed={elapsed}
            modeLabel={modeLabel}
            submitting={submitting}
            onJump={scrollPracticeQuestionIntoView}
            onRequestSubmit={() => setConfirmOpen(true)}
            onRequestExit={() => setExitOpen(true)}
          />
        </aside>
      </div>

      <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 rounded-xl border border-border/80 bg-card/95 p-2 shadow-[0_10px_30px_rgba(31,72,100,0.14)] backdrop-blur lg:hidden">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="tabular-nums">
                已答 {answered} / {total}
              </span>
              <span className="tabular-nums">{formatDuration(elapsed)}</span>
            </div>
            <ProgressBar
              value={progress}
              ariaLabel="答题进度（底部）"
              className="mt-1 h-1"
            />
          </div>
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
          <Button
            type="button"
            size="sm"
            onClick={() => setConfirmOpen(true)}
            disabled={submitting}
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            交卷
          </Button>
        </div>
      </div>

      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.blur();
          scrollPracticeToTop("[data-practice-session]", "smooth");
        }}
        onPointerEnter={() => {
          backToTopHoldRef.current = true;
          clearBackToTopTimer();
        }}
        onPointerLeave={() => {
          backToTopHoldRef.current = false;
          scheduleBackToTopHide();
        }}
        onFocus={() => {
          backToTopHoldRef.current = true;
          clearBackToTopTimer();
        }}
        onBlur={() => {
          backToTopHoldRef.current = false;
          scheduleBackToTopHide();
        }}
        aria-label="返回顶部"
        aria-hidden={!showBackToTop}
        tabIndex={showBackToTop ? 0 : -1}
        className={`fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] right-4 z-30 grid h-10 w-10 place-items-center rounded-full border border-border/80 bg-card/95 text-muted-foreground shadow-[0_10px_30px_-14px_rgba(31,72,100,0.5)] backdrop-blur transition-[opacity,transform,color,border-color] duration-200 motion-reduce:transition-none hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:bottom-8 lg:right-8 ${
          showBackToTop
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-1 opacity-0"
        }`}
      >
        <ArrowUpToLine className="h-4 w-4" aria-hidden="true" />
      </button>

      <AnswerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        session={session}
        activeQuestionId={activeQuestionId}
        onJump={scrollPracticeQuestionIntoView}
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
            questionId: activeQuestion.id,
            seconds:
              (session.usedTime[String(activeQuestion.id)] ?? 0) + elapsed,
          });
        }}
        onCancel={() => setConfirmOpen(false)}
      />

      <ConfirmDialog
        open={exitOpen}
        title="退出本次练习？"
        description="当前进度会保存在本机草稿中，下次进入可在开始页选择继续；退出不会交卷。"
        confirmText="退出"
        cancelText="继续练习"
        danger
        onConfirm={() => {
          if (submitting) return;
          setExitOpen(false);
          settleQuestionTimer();
          onExit();
        }}
        onCancel={() => setExitOpen(false)}
      />
    </div>
  );
}
