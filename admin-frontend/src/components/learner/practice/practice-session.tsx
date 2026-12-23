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
  Clock3,
  Flag,
  LayoutGrid,
  X,
} from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { QuestionImageList } from "@/components/questions/question-image-list";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import common from "./practice.module.css";
import styles from "./practice-session.module.css";
import { getQuestionTypeShortLabel } from "@/lib/question-types";
import {
  countAnswered,
  formatDuration,
  isQuestionAnswered,
  questionStemText,
  type PracticeSession,
} from "@/lib/learner/practice";
import type { PracticeQuestion } from "@/lib/api/learner-types";
import { MiniProgram } from "../ui/mini-program";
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
      const anchor = bounds.top + Math.min(192, bounds.height * 0.28);
      let nextId: number | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const question of session.questions) {
        const element = document.getElementById(
          practiceQuestionDomId(question.id),
        );
        if (!element) continue;
        const rect = element.getBoundingClientRect();
        if (rect.bottom < bounds.top || rect.top > bounds.bottom) continue;
        const distance = Math.max(rect.top - anchor, anchor - rect.bottom, 0);
        if (distance < bestDistance) {
          bestDistance = distance;
          nextId = question.id;
          if (distance === 0) break;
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
  answered,
  markedCount,
  submitting,
  onRequestSubmit,
}: {
  session: PracticeSession;
  activeQuestionId: number | null;
  answered: number;
  markedCount: number;
  submitting: boolean;
  onRequestSubmit: () => void;
}) {
  const total = session.questions.length;
  const numbersRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const numbers = numbersRef.current;
    const current = numbers?.querySelector('[aria-current="true"]');
    if (!numbers || !current) return;
    // Scroll the answer sheet only, leaving the reading position on the paper intact.
    const bounds = numbers.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.top < bounds.top) numbers.scrollTop += item.top - bounds.top - 4;
    if (item.bottom > bounds.bottom) numbers.scrollTop += item.bottom - bounds.bottom + 4;
  }, [activeQuestionId]);

  return (
    <aside className={styles.sidebar} aria-label="答题卡">
      <div className={styles.sheetHeading}>
        <h2>答题卡</h2>
        <span>已答 {answered} / {total}</span>
      </div>
      <AnswerSheetLegend />
      <div className={styles.numbers} ref={numbersRef}>
        <PracticeQuestionGrid
          session={session}
          activeQuestionId={activeQuestionId}
          onJump={scrollPracticeQuestionIntoView}
        />
      </div>
      <p>未作答 {total - answered} 题 · 已标记 {markedCount} 题</p>
      <Button type="button" onClick={onRequestSubmit} disabled={submitting}>
        {submitting ? "正在交卷…" : "交卷"}
      </Button>
      <p>退出后可在本机继续练习</p>
    </aside>
  );
}

const PaperQuestion = memo(function PaperQuestion({
  question,
  index,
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
  answer: string;
  marked: boolean;
  active: boolean;
  submitting: boolean;
  onAnswer: (questionId: number, value: string) => void;
  onToggleMark: (questionId: number) => void;
  onActivate: (questionId: number) => void;
}) {
  const answered = isQuestionAnswered(question, answer);

  return (
    <article
      id={practiceQuestionDomId(question.id)}
      aria-label={`第 ${index + 1} 题`}
      onFocusCapture={() => onActivate(question.id)}
      onPointerDown={() => onActivate(question.id)}
      className={styles.question}
      data-active={active}
    >
      <div className={styles.questionLine}>
        <h2>第 {index + 1} 题</h2>
        <span>{getQuestionTypeShortLabel(question.question_type)}</span>
        <span className={answered ? "text-success" : undefined}>{answered ? "已作答" : "未作答"}</span>
        <button
          type="button"
          onClick={() => onToggleMark(question.id)}
          aria-pressed={marked}
          disabled={submitting}
        >
          <Flag size={16} fill={marked ? "currentColor" : "none"} aria-hidden="true" />
          {marked ? "已标记" : "标记"}
        </button>
      </div>
      <div className={styles.stem}>
        <QuestionContentRenderer
          content={question.content}
          fallbackText={questionStemText(question)}
          showTableMetadata
          preserveCodeText
        />
      </div>
      <QuestionImageList
        images={question.image_url}
        content={question.content}
        className="mt-3"
      />

      <div className="mt-4">
        <PracticeQuestionInput
          key={question.id}
          question={question}
          answer={answer}
          disabled={submitting}
          onChange={(value) => onAnswer(question.id, value)}
        />
      </div>
    </article>
  );
});

export function PracticeSessionView({
  session,
  modeLabel,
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
  modeLabel: string;
  submitting: boolean;
  error: string | null;
  onAnswer: (questionId: number, value: string) => void;
  onToggleMark: (questionId: number) => void;
  onSetUsedTime: (questionId: number, seconds: number) => void;
  onBackground: (ms: number) => void;
  onNavigate: (index: number) => void;
  onSubmit: (current?: { questionId: number; seconds: number }) => void;
  onExit: (current?: { questionId: number; seconds: number }) => void;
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
  const { elapsed } = useQuestionTimer({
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

  const seconds = (session.usedTime[String(activeQuestion.id)] ?? 0) + elapsed;

  return (
    <div data-practice-session className={`${common.workspace} ${styles.paper}`}>
      <header className={styles.toolbar}>
        <div className={styles.toolbarContent}>
          <Button type="button" variant="ghost" onClick={() => setExitOpen(true)} disabled={submitting}>
            <ArrowLeft size={16} aria-hidden="true" />退出
          </Button>
          <h1>{session.subjectName || "练习"}</h1>
          <span className={styles.mode}>{modeLabel}</span>
          <span className={styles.timer} aria-label={`当前题已用时 ${formatDuration(seconds)}`}>
            <Clock3 size={16} aria-hidden="true" />
            当前题 {formatDuration(seconds)}
          </span>
          <MiniProgram compact />
        </div>
        <ProgressBar value={progress} ariaLabel="答题进度" className="h-1 rounded-none" />
        {error && (
          <div role="alert" className={styles.error}>
            <span>{error}</span>
            <button type="button" onClick={onDismissError} aria-label="关闭错误提示"><X size={16} /></button>
          </div>
        )}
      </header>
      <div className={styles.spread}>
        <div className={styles.questions}>
          {session.sequentialProgress && (
            <p className={styles.chapter}>
              顺序进度 · 已完成 {session.sequentialProgress.completed_questions} / {session.sequentialProgress.total_questions} 题
              {session.sequentialProgress.cycle_completed ? "（本轮已完成）" : ""}
            </p>
          )}
          {session.questions.map((question, index) => (
            <PaperQuestion
              key={question.id}
              question={question}
              index={index}
              answer={session.answers[String(question.id)] ?? ""}
              marked={Boolean(session.marked[String(question.id)])}
              active={question.id === activeQuestionId}
              submitting={submitting}
              onAnswer={onAnswer}
              onToggleMark={onToggleMark}
              onActivate={setActiveQuestionId}
            />
          ))}
        </div>
        <PracticeSidebar
          session={session}
          activeQuestionId={activeQuestionId}
          answered={answered}
          markedCount={markedCount}
          submitting={submitting}
          onRequestSubmit={() => setConfirmOpen(true)}
        />
      </div>

      <div className={styles.mobileBar}>
        <div>
          <p>已答 {answered} / {total}</p>
          <span>当前题 {formatDuration(seconds)}</span>
        </div>
        <Button variant="secondary" onClick={() => setSheetOpen(true)} disabled={submitting}>
          <LayoutGrid size={16} aria-hidden="true" />答题卡
        </Button>
        <Button onClick={() => setConfirmOpen(true)} disabled={submitting}>
          {submitting ? "正在交卷…" : "交卷"}
        </Button>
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
        className={styles.backToTop}
      >
        <ArrowUpToLine className="h-5 w-5" aria-hidden="true" />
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
            seconds,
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
          onExit({
            questionId: activeQuestion.id,
            seconds,
          });
        }}
        onCancel={() => setExitOpen(false)}
      />
    </div>
  );
}
