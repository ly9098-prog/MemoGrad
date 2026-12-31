"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleSlash,
  RotateCcw,
  X,
  XCircle,
} from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { QuestionImageList } from "@/components/questions/question-image-list";
import { QuestionAnalysis } from "@/components/questions/question-analysis";
import Link from "next/link";
import { MultiBlankQuestionOptions } from "@/components/question-options";
import { QuestionAnswerDisplay } from "@/components/questions/question-answer-display";
import { resolveQuestionBlankOptionGroups } from "@/lib/question-options";
import { OptionContent, practiceOptions } from "./practice-question-input";
import common from "./practice.module.css";
import styles from "./practice-result.module.css";
import { MiniProgram } from "../ui/mini-program";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAuthStore } from "@/lib/auth/auth-store";
import { learnerGet } from "@/lib/learner/api";
import type { PracticeKnowledgeSummary } from "@/lib/api/learner-types";
import {
  clearPendingKnowledgeRefresh,
  invalidateLearnerKnowledgeQueries,
  refreshKnowledgeSummary,
  type KnowledgeSummaryErrorKind,
} from "@/lib/learner/knowledge-practice-refresh";
import {
  buildPracticeHref,
  buildResultRows,
  computeAccuracy,
  formatDuration,
  isMultiBlankQuestion,
  practiceChoiceKeys,
  questionStemText,
  type PracticeResultRow,
  type PracticeResultState,
} from "@/lib/learner/practice";
import { getQuestionTypeShortLabel } from "@/lib/question-types";
import { findScrollTarget, scrollPracticeElementIntoView, useResetPracticeScrollOnMount } from "./practice-scroll";

type ResultFilter = "all" | PracticeResultRow["status"];
type KnowledgeSummaryView =
  | { phase: "loading" }
  | { phase: "processing"; summary: PracticeKnowledgeSummary }
  | { phase: "retrying" }
  | { phase: "ready"; summary: PracticeKnowledgeSummary }
  | { phase: "timeout" }
  | { phase: "unavailable" }
  | { phase: "error"; classification: KnowledgeSummaryErrorKind };

const STATUS = {
  correct: { label: "答对", icon: CheckCircle2 },
  wrong: { label: "答错", icon: XCircle },
  skipped: { label: "跳过", icon: CircleSlash },
};
const FILTERS: ResultFilter[] = ["all", "correct", "wrong", "skipped"];

function reviewQuestionDomId(questionId: number) {
  return `practice-review-question-${questionId}`;
}

function knowledgeSummaryErrorMessage(classification: KnowledgeSummaryErrorKind) {
  if (classification === "unauthorized") return "登录状态已失效，请重新登录后查看知识点变化。";
  if (classification === "not_found") return "未找到本次练习的汇总记录。";
  if (classification === "invalid") return "本次练习的汇总参数无效，无法读取知识点变化。";
  return "知识点汇总暂时不可用。";
}

function ReviewOptions({ row }: { row: PracticeResultRow }) {
  const { question, answer, result } = row;
  if (isMultiBlankQuestion(question)) {
    const groups = resolveQuestionBlankOptionGroups(question);
    if (groups.length) return <MultiBlankQuestionOptions groups={groups} className="mt-4" />;
  }
  const options = practiceOptions(question);
  if (!options.length) return null;
  const selected = practiceChoiceKeys(answer, question.question_type);
  const correct = practiceChoiceKeys(result?.correct_answer ?? "", question.question_type);
  const hasAnswerKey = options.some((option) => correct.has(option.key.toUpperCase()));
  return (
    <ul className={styles.options}>
      {options.map((option) => {
        const key = option.key.toUpperCase();
        const right = correct.has(key);
        const wrong = hasAnswerKey && !right && selected.has(key) && row.status === "wrong";
        return (
          <li key={option.key} data-status={right ? "correct" : wrong ? "wrong" : undefined}>
            <span className={styles.letter}>{option.key}</span>
            <OptionContent option={option} />
            {right && <Check size={18} aria-label="正确选项" />}
            {wrong && <X size={18} aria-label="误选" />}
          </li>
        );
      })}
    </ul>
  );
}

function ReviewQuestion({ row }: { row: PracticeResultRow }) {
  const { question, result } = row;
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const analysisId = useId();
  const { icon: Icon, label } = STATUS[row.status];
  return (
    <article id={reviewQuestionDomId(question.id)} className={styles.reviewQuestion} tabIndex={-1} aria-label={`第 ${row.index + 1} 题`}>
      <h3 className={styles.questionHeading} aria-live="polite" aria-atomic="true">
        <strong>第 {row.index + 1} 题</strong>
        {getQuestionTypeShortLabel(question.question_type)}
        <span data-status={row.status}><Icon size={16} aria-hidden="true" />{label}</span>
      </h3>
      <div key={question.id}>
        <div className={styles.stem}>
          <QuestionContentRenderer
            content={question.content}
            fallbackText={questionStemText(question)}
            showTableMetadata
            preserveCodeText
          />
        </div>
        <QuestionImageList images={question.image_url} content={question.content} className="mt-3" />
        <ReviewOptions row={row} />
        {result ? (
          <>
            <dl className={styles.answers}>
              <div>
                <dt>我的答案</dt>
                <dd data-status={row.status}>
                  <QuestionAnswerDisplay questionType={question.question_type} answer={row.answer} />
                </dd>
              </div>
              <div>
                <dt>正确答案</dt>
                <dd><QuestionAnswerDisplay questionType={question.question_type} answer={result.correct_answer} /></dd>
              </div>
            </dl>
            <section className={styles.analysis}>
              <h3>
                <button
                  type="button"
                  className={styles.analysisToggle}
                  aria-expanded={analysisOpen}
                  aria-controls={analysisId}
                  onClick={() => setAnalysisOpen((open) => !open)}
                >
                  <span>答案解析</span>
                  <span className={styles.analysisToggleHint}>{analysisOpen ? "收起解析" : "展开解析"}<ChevronDown size={18} aria-hidden="true" /></span>
                </button>
              </h3>
              <div id={analysisId} className={styles.analysisDisclosure} data-open={analysisOpen} aria-hidden={!analysisOpen} inert={!analysisOpen}>
                <div className={styles.analysisClip}>
                  <div className={styles.analysisBody}>
                    <QuestionAnalysis value={result.analysis || "暂无解析"} />
                  </div>
                </div>
              </div>
            </section>
          </>
        ) : (
          <p className={styles.empty}>本题未作答，未计入正确率。</p>
        )}
      </div>
    </article>
  );
}

export function PracticeResultView({
  result,
  exitLabel = "返回工作台",
  onNewPractice,
  onExit,
}: {
  result: PracticeResultState;
  exitLabel?: string;
  onNewPractice: () => void;
  onExit: () => void;
}) {
  useResetPracticeScrollOnMount("[data-practice-result]");
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const [knowledgeState, setKnowledgeState] = useState<KnowledgeSummaryView>({ phase: "loading" });
  const [knowledgeCheck, setKnowledgeCheck] = useState(0);
  const settledKnowledgeRequestRef = useRef<string | null>(null);
  const rows = useMemo(() => buildResultRows(result), [result]);
  const [filter, setFilter] = useState<ResultFilter>("all");
  const [previewMode, setPreviewMode] = useState<"question" | "vertical">(() => {
    if (typeof window === "undefined") return "question";
    try {
      return window.localStorage.getItem("practice-result-preview") === "vertical" ? "vertical" : "question";
    } catch {
      return "question";
    }
  });
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(
    () => rows.findIndex((row) => row.status === "wrong"),
  );
  const counts = useMemo(
    () => ({
      all: rows.length,
      correct: rows.filter((row) => row.status === "correct").length,
      wrong: rows.filter((row) => row.status === "wrong").length,
      skipped: rows.filter((row) => row.status === "skipped").length,
    }),
    [rows],
  );
  const answered = counts.correct + counts.wrong;
  const accuracy = computeAccuracy(counts.correct, answered);
  const wrongQuestionIds = rows
    .filter((row) => row.status === "wrong")
    .map((row) => row.question.id);
  const filteredRows =
    filter === "all" ? rows : rows.filter((row) => row.status === filter);

  const position = Math.max(0, filteredRows.findIndex((row) => row.index === selectedIndex));
  const current = filteredRows[position];

  const activeNumber = useRef<HTMLButtonElement>(null);
  const review = useRef<HTMLElement>(null);
  const reviewHeading = useRef<HTMLDivElement>(null);
  const [navigationTarget, setNavigationTarget] = useState<{ questionId: number; behavior: ScrollBehavior } | null>(null);

  useLayoutEffect(() => {
    const heading = reviewHeading.current;
    const panel = review.current;
    if (!heading || !panel) return;
    const updateOffset = () => {
      const sticky = window.getComputedStyle(heading).position === "sticky";
      panel.style.setProperty("--review-scroll-offset", `${sticky ? heading.getBoundingClientRect().height + 16 : 64}px`);
    };
    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(heading);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!navigationTarget) return;
    const element = document.getElementById(reviewQuestionDomId(navigationTarget.questionId));
    scrollPracticeElementIntoView(element, navigationTarget.behavior);
  }, [navigationTarget]);

  // Keep the selected number visible without scrolling the surrounding report.
  useLayoutEffect(() => {
    const button = activeNumber.current;
    const grid = button?.parentElement;
    if (!button || !grid) return;
    const bottom = button.offsetTop + button.offsetHeight;
    if (button.offsetTop < grid.scrollTop) grid.scrollTop = button.offsetTop;
    if (bottom > grid.scrollTop + grid.clientHeight) grid.scrollTop = bottom - grid.clientHeight;
  }, [current, filter]);

  function selectQuestion(row: PracticeResultRow) {
    if (previewMode === "vertical") {
      setNavigationTarget({ questionId: row.question.id, behavior: "smooth" });
    } else {
      const element = current && document.getElementById(reviewQuestionDomId(current.question.id));
      if (element) {
        const container = findScrollTarget(element);
        const viewport = container instanceof HTMLElement
          ? container.getBoundingClientRect()
          : { top: 0, bottom: window.innerHeight };
        const heading = reviewHeading.current;
        const sticky = heading && window.getComputedStyle(heading).position === "sticky";
        const visibleTop = sticky ? Math.max(viewport.top, heading.getBoundingClientRect().bottom) : viewport.top;
        const questionTop = element.getBoundingClientRect().top;
        // A visible question should change in place. Only leave a deep analysis
        // position when its question heading is outside the reading area.
        if (questionTop < visibleTop || questionTop > viewport.bottom - 80) {
          setNavigationTarget({ questionId: row.question.id, behavior: "instant" });
        }
      }
    }
    setSelectedIndex(row.index);
  }

  function changePreviewMode(mode: "question" | "vertical") {
    setPreviewMode(mode);
    try {
      window.localStorage.setItem("practice-result-preview", mode);
    } catch {
      // A storage restriction must not prevent switching the current view.
    }
  }

  useEffect(() => {
    if (!userId || !result.requestId) return;
    const controller = new AbortController();
    void refreshKnowledgeSummary({
      signal: controller.signal,
      fetchSummary: (signal) => learnerGet<PracticeKnowledgeSummary>(
        "/practice/session/knowledge-summary",
        { request_id: result.requestId },
        { signal },
      ),
      onProgress: (progress) => {
        if (controller.signal.aborted) return;
        setKnowledgeState(progress.phase === "retrying"
          ? { phase: "retrying" }
          : { phase: "processing", summary: progress.summary });
      },
    }).then(async (outcome) => {
      if (controller.signal.aborted || outcome.kind === "cancelled") return;
      if (outcome.kind === "ready") {
        setKnowledgeState({ phase: "ready", summary: outcome.summary });
        if (settledKnowledgeRequestRef.current === result.requestId) return;
        settledKnowledgeRequestRef.current = result.requestId;
        await invalidateLearnerKnowledgeQueries(queryClient, userId);
        clearPendingKnowledgeRefresh(result.requestId);
        return;
      }
      if (outcome.kind === "unavailable") {
        setKnowledgeState({ phase: "unavailable" });
        if (settledKnowledgeRequestRef.current === result.requestId) return;
        settledKnowledgeRequestRef.current = result.requestId;
        await invalidateLearnerKnowledgeQueries(queryClient, userId);
        clearPendingKnowledgeRefresh(result.requestId);
        return;
      }
      if (outcome.kind === "timeout") {
        setKnowledgeState({ phase: "timeout" });
        return;
      }
      setKnowledgeState({ phase: "error", classification: outcome.classification });
      if (outcome.classification !== "network" && outcome.classification !== "server") {
        clearPendingKnowledgeRefresh(result.requestId);
      }
    });
    return () => controller.abort();
  }, [knowledgeCheck, queryClient, result.requestId, userId]);

  function recheckKnowledge() {
    setKnowledgeState({ phase: "loading" });
    setKnowledgeCheck((value) => value + 1);
  }
  const readyKnowledge = knowledgeState.phase === "ready" ? knowledgeState.summary : null;

  return (
    <div data-practice-result className={`${common.workspace} ${styles.result}`}>
      <header className={styles.heading}>
        <div>
          <h1>练习结果</h1>
          <p>{result.subjectName || "练习"} · 共 {rows.length} 题 · 用时 {formatDuration(result.durationSec)}<MiniProgram compact /></p>
        </div>
        <div className={styles.actions}>
          <Button variant="ghost" onClick={() => setExitConfirmOpen(true)}>{exitLabel}</Button>
          <Button onClick={onNewPractice}><RotateCcw size={16} aria-hidden="true" />再来一组</Button>
        </div>
      </header>
      <div className={styles.report}>
        <aside className={styles.summary}>
          <div className={styles.score}>
            <strong className={styles.scoreValue} aria-label="作答正确率">{answered ? Math.round(accuracy) + "%" : "—"}</strong>
            <div>
              <h2>作答正确率</h2>
              <p>{answered ? `已作答 ${answered} 题，答对 ${counts.correct} 题` : "本组未作答"}</p>
            </div>
          </div>
          <div className={styles.filters} role="group" aria-label="筛选解析">
            {FILTERS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={filter === item}
                onClick={() => {
                  setFilter(item);
                  setSelectedIndex(current?.index ?? 0);
                }}
              >
                {item === "all" ? "全部" : STATUS[item].label} {counts[item]}
              </button>
            ))}
          </div>
          <nav className={styles.numbers} aria-label="题号导航">
            {filteredRows.map((row) => (
              <button
                key={row.index}
                ref={row === current ? activeNumber : null}
                type="button"
                data-status={row.status}
                aria-label={`第 ${row.index + 1} 题，${STATUS[row.status].label}`}
                aria-current={row === current ? "true" : undefined}
                onClick={() => selectQuestion(row)}
              >
                {row.index + 1}
              </button>
            ))}
          </nav>
          <div className={styles.links}>
            {wrongQuestionIds.length > 0 && (
              <Link href={buildPracticeHref({
                subjectId: result.subjectId,
                mode: "random",
                count: wrongQuestionIds.length,
                questionIds: wrongQuestionIds,
                autostart: true,
                returnTo: "/practice",
              })}>
                重练 {wrongQuestionIds.length} 道错题 <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
            <Link href="/mistakes">查看错题本</Link>
          </div>
          {knowledgeState.phase !== "unavailable" && (
            <section className={styles.knowledge}>
              <h2>知识点变化</h2>
              {knowledgeState.phase === "loading" && (
                <p role="status">正在读取知识点变化…</p>
              )}
              {knowledgeState.phase === "processing" && (
                <p role="status">
                  正在汇总知识点
                  {knowledgeState.summary.projection_pending_count > 0
                    ? `（剩余 ${knowledgeState.summary.projection_pending_count} 条）`
                    : ""}
                  …
                </p>
              )}
              {knowledgeState.phase === "retrying" && (
                <p role="status">知识点汇总暂时中断，正在重试…</p>
              )}
              {knowledgeState.phase === "timeout" && (
                <>
                  <p role="status">知识点仍在汇总中</p>
                  <Button size="sm" variant="secondary" onClick={recheckKnowledge}>重新检查</Button>
                </>
              )}
              {knowledgeState.phase === "error" && (
                knowledgeState.classification === "network"
                || knowledgeState.classification === "server" ? (
                  <>
                    <p role="alert">知识点汇总暂时没有加载成功。</p>
                    <Button size="sm" variant="secondary" onClick={recheckKnowledge}>重新检查</Button>
                  </>
                ) : (
                  <p role="alert">{knowledgeSummaryErrorMessage(knowledgeState.classification)}</p>
                )
              )}
              {readyKnowledge && (
                <>
                  {readyKnowledge.chapter && (
                    <p>{readyKnowledge.chapter.root_name} · 掌握度 {readyKnowledge.chapter.mastery_before ?? "—"} → {readyKnowledge.chapter.mastery_after ?? "—"}
                      {readyKnowledge.chapter.mastery_delta != null && `（${readyKnowledge.chapter.mastery_delta >= 0 ? "+" : ""}${readyKnowledge.chapter.mastery_delta.toFixed(1)}）`}
                    </p>
                  )}
                  {!readyKnowledge.points.length ? <p>本组暂无可统计的知识点</p> : (
                    <ul>
                      {readyKnowledge.points.slice(0, 8).map((point) => (
                        <li key={point.knowledge_point_id}>
                          <span>{point.name}</span>
                          <span>{point.mastery_before ?? "—"} → {point.mastery_after ?? "—"}
                            {point.mastery_delta != null && (
                              <span className={point.mastery_delta >= 0 ? "ml-2 text-success" : "ml-2 text-destructive"}>
                                {point.mastery_delta >= 0 ? "+" : ""}{point.mastery_delta.toFixed(1)}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}
        </aside>
        <section ref={review} id="practice-review" className={`${styles.review} ${previewMode === "vertical" ? styles.vertical : ""}`}>
          <div ref={reviewHeading} className={styles.reviewHeading}>
            <h2>逐题解析</h2>
            <div className={styles.previewSwitch} data-active-mode={previewMode} role="group" aria-label="练习结果预览方式">
              <button type="button" aria-pressed={previewMode === "question"} onClick={() => changePreviewMode("question")}>逐题切换</button>
              <button type="button" aria-pressed={previewMode === "vertical"} onClick={() => changePreviewMode("vertical")}>纵向浏览</button>
            </div>
            {current && (
              <div className={styles.pager} data-hidden={previewMode === "vertical"} aria-hidden={previewMode === "vertical"} inert={previewMode === "vertical"}>
                <button type="button" disabled={position === 0} onClick={() => selectQuestion(filteredRows[position - 1])}>
                  <ChevronLeft size={16} aria-hidden="true" />上一题
                </button>
                <button type="button" disabled={position === filteredRows.length - 1} onClick={() => selectQuestion(filteredRows[position + 1])}>
                  下一题<ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
          {(previewMode === "vertical" ? filteredRows : current ? [current] : []).map((row) => (
            <div className={styles.reviewItem} key={row.question.id}><ReviewQuestion row={row} /></div>
          ))}
          {!current && (
            <p className={styles.empty}>当前筛选下没有题目</p>
          )}
        </section>
      </div>
      <ConfirmDialog open={exitConfirmOpen} title="退出练习结果？" description="将返回练习入口。" confirmText={exitLabel} onConfirm={() => { setExitConfirmOpen(false); onExit(); }} onCancel={() => setExitConfirmOpen(false)} />
    </div>
  );
}
