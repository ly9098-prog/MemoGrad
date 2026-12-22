"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  CircleSlash,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { QuestionImageList } from "@/components/questions/question-image-list";
import { QuestionAnalysis } from "@/components/questions/question-analysis";
import Link from "next/link";
import { MultiBlankQuestionOptions, QuestionOptions } from "@/components/question-options";
import { QuestionAnswerDisplay } from "@/components/questions/question-answer-display";
import { resolveQuestionBlankOptionGroups } from "@/lib/question-options";
import { practiceOptions } from "./practice-question-input";
import common from "./practice.module.css";
import styles from "./practice-result.module.css";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/lib/auth/auth-store";
import { learnerGet } from "@/lib/learner/api";
import type { PracticeKnowledgeSummary } from "@/lib/api/learner-types";
import {
  buildPracticeHref,
  buildResultRows,
  computeAccuracy,
  formatDuration,
  isMultiBlankQuestion,
  questionStemText,
  type PracticeResultRow,
  type PracticeResultState,
} from "@/lib/learner/practice";
import { getQuestionTypeShortLabel } from "@/lib/question-types";
import { useResetPracticeScrollOnMount } from "./practice-scroll";

type ResultFilter = "all" | "correct" | "wrong" | "skipped";

const FILTERS: Array<{ value: ResultFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "correct", label: "答对" },
  { value: "wrong", label: "答错" },
  { value: "skipped", label: "跳过" },
];

function ReviewOptions({ question }: Pick<PracticeResultRow, "question">) {
  if (isMultiBlankQuestion(question)) {
    const groups = resolveQuestionBlankOptionGroups(question);
    if (groups.length) return <MultiBlankQuestionOptions groups={groups} className="mt-4" />;
  }
  const options = practiceOptions(question);
  return options.length ? <QuestionOptions options={options} className="mt-4" /> : null;
}

function ResultRow({ row }: { row: PracticeResultRow }) {
  const [open, setOpen] = useState(false);
  const statusMeta =
    row.status === "correct"
      ? { label: "答对", icon: CheckCircle2, color: "text-success" }
      : row.status === "wrong"
        ? { label: "答错", icon: XCircle, color: "text-destructive" }
        : { label: "跳过", icon: CircleSlash, color: "text-muted-foreground" };
  const Icon = statusMeta.icon;

  return (
    <li className="transition-colors">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${statusMeta.color}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground">
              {getQuestionTypeShortLabel(row.question.question_type)}
            </span>
            <span className="tabular-nums">第 {row.index + 1} 题</span>
            <span className={statusMeta.color}>{statusMeta.label}</span>
          </span>
          {!open && <span className="mt-2 line-clamp-2 text-[15px] leading-6 text-foreground">
            {questionStemText(row.question) || "（题干渲染见下方）"}
          </span>}
        </span>
        <ArrowRight
          className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-90" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="border-t border-border/60 py-4">
          <div className="whitespace-pre-wrap text-sm leading-7 text-foreground">
            <QuestionContentRenderer
              content={row.question.content}
              fallbackText={questionStemText(row.question)}
              showTableMetadata
              preserveCodeText
            />
          </div>
          <QuestionImageList
            images={row.question.image_url}
            content={row.question.content}
            className="mt-3"
          />
          <ReviewOptions question={row.question} />
          <dl className={styles.answers}>
            <div>
              <dt className="text-[13px] text-muted-foreground">我的答案</dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {row.answer ? <QuestionAnswerDisplay questionType={row.question.question_type} answer={row.answer} /> : "未作答"}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted-foreground">正确答案</dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {row.result?.correct_answer ? (
                  <QuestionAnswerDisplay questionType={row.question.question_type} answer={row.result.correct_answer} />
                ) : (
                  "—"
                )}
              </dd>
            </div>
          </dl>
          <div className="mt-3">
            <p className="text-[13px] font-medium text-muted-foreground">解析</p>
            <div className="mt-1 text-sm leading-7 text-foreground">
              <QuestionAnalysis value={row.result?.analysis} />
            </div>
          </div>
        </div>
      ) : null}
    </li>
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
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const [filter, setFilter] = useState<ResultFilter>("all");
  const [pollCount, setPollCount] = useState(0);
  const rows = useMemo(() => buildResultRows(result), [result]);
  const counts = useMemo(
    () => ({
      correct: rows.filter((row) => row.status === "correct").length,
      wrong: rows.filter((row) => row.status === "wrong").length,
      skipped: rows.filter((row) => row.status === "skipped").length,
    }),
    [rows],
  );
  const accuracy = computeAccuracy(
    counts.correct,
    counts.correct + counts.wrong,
  );
  const wrongQuestionIds = rows
    .filter((row) => row.status === "wrong")
    .map((row) => row.question.id);
  const filteredRows =
    filter === "all" ? rows : rows.filter((row) => row.status === filter);

  const knowledge = useQuery({
    queryKey: [
      "learner",
      userId,
      "practice-knowledge",
      result.requestId,
      result.subjectId,
    ],
    queryFn: () =>
      learnerGet<PracticeKnowledgeSummary>(
        "/practice/session/knowledge-summary",
        { request_id: result.requestId },
      ),
    enabled: Boolean(userId && result.requestId),
    retry: 0,
  });
  const refetchKnowledge = knowledge.refetch;

  useEffect(() => {
    if (knowledge.data?.status !== "processing") return;
    if (pollCount >= 3) return;
    const timer = window.setTimeout(() => {
      setPollCount((count) => count + 1);
      void refetchKnowledge();
    }, 2_000);
    return () => window.clearTimeout(timer);
  }, [knowledge.data?.status, refetchKnowledge, pollCount]);

  const answered = counts.correct + counts.wrong;
  const report = knowledge.data;
  const chapter = report?.chapter;

  return (
    <div data-practice-result className={`${common.workspace} ${styles.result}`}>
      <header className={styles.heading}>
        <div>
          <h1>练习结果</h1>
          <p>{result.subjectName || "练习"} · 共 {rows.length} 题 · 用时 {formatDuration(result.durationSec)}</p>
        </div>
        <div className={styles.actions}>
          <Button variant="ghost" onClick={onExit}>{exitLabel}</Button>
          <Button onClick={onNewPractice}><RotateCcw size={16} aria-hidden="true" />再来一组</Button>
        </div>
      </header>
      <div className={styles.report}>
        <aside className={styles.summary}>
          <h2>作答正确率</h2>
          <div className={styles.score}>
            <strong>{answered ? Math.round(accuracy) + "%" : "—"}</strong>
            <span>{answered ? `已作答 ${answered} 题` : "本组未作答"}</span>
          </div>
          <div className={styles.breakdown} aria-hidden="true">
            {rows.map((row) => <span key={row.question.id} data-status={row.status} />)}
          </div>
          <dl className={styles.totals}>
            <div><dt>答对</dt><dd>{counts.correct}</dd></div>
            <div><dt>答错</dt><dd>{counts.wrong}</dd></div>
            <div><dt>跳过</dt><dd>{counts.skipped}</dd></div>
          </dl>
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
                错题重练（{wrongQuestionIds.length}）<ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
            <Link href="/mistakes">查看错题本</Link>
          </div>
          {report && report.status !== "unavailable" && (
            <section className={styles.knowledge}>
              <h2>知识点变化</h2>
              {report.status === "processing" ? (
                <p role="status">{pollCount >= 3 && !knowledge.isFetching ? "知识点仍在汇总中" : "正在汇总知识点…"}</p>
              ) : (
                <>
                  {chapter && (
                    <p>{chapter.root_name} · 掌握度 {chapter.mastery_before ?? "—"} → {chapter.mastery_after ?? "—"}
                      {chapter.mastery_delta != null && `（${chapter.mastery_delta >= 0 ? "+" : ""}${chapter.mastery_delta.toFixed(1)}）`}
                    </p>
                  )}
                  {!report.points.length ? <p>本组暂无可统计的知识点</p> : (
                    <ul>
                      {report.points.slice(0, 8).map((point) => (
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
        <section className={styles.review}>
          <div className={styles.reviewHeading}>
            <h2>逐题解析</h2>
            <div className={styles.filters} role="group" aria-label="筛选解析">
              {FILTERS.map((item) => (
                <button key={item.value} type="button" aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
                  {item.label} {item.value === "all" ? rows.length : counts[item.value]}
                </button>
              ))}
            </div>
          </div>
          {filteredRows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">当前筛选下没有题目</p>
          ) : (
            <ul className="divide-y divide-border">
              {filteredRows.map((row) => <ResultRow key={row.question.id} row={row} />)}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
