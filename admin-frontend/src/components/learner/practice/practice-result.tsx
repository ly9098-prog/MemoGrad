"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  CircleSlash,
  RotateCcw,
  Trophy,
  XCircle,
} from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { QuestionAnalysis } from "@/components/questions/question-analysis";
import { MathFormula } from "@/components/ui/math-formula";
import { StatusBadge } from "@/components/status-badge";
import { useAuthStore } from "@/lib/auth/auth-store";
import { learnerGet } from "@/lib/learner/api";
import type { PracticeKnowledgeSummary } from "@/lib/api/learner-types";
import {
  buildPracticeHref,
  buildResultRows,
  computeAccuracy,
  formatDuration,
  questionStemText,
  type PracticeResultRow,
  type PracticeResultState,
} from "@/lib/learner/practice";
import { getQuestionTypeShortLabel } from "@/lib/question-types";

type ResultFilter = "all" | "correct" | "wrong" | "skipped";

const FILTERS: Array<{ value: ResultFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "correct", label: "答对" },
  { value: "wrong", label: "答错" },
  { value: "skipped", label: "跳过" },
];

function ScoreRing({ accuracy }: { accuracy: number }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (accuracy / 100) * circumference;
  return (
    <div className="relative h-28 w-28 shrink-0" aria-hidden="true">
      <svg viewBox="0 0 104 104" className="h-full w-full -rotate-90">
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke="var(--secondary)"
          strokeWidth="9"
        />
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="text-xl font-semibold tabular-nums text-foreground">
          {Math.round(accuracy)}%
        </span>
      </div>
    </div>
  );
}

function ResultRow({ row }: { row: PracticeResultRow }) {
  const [open, setOpen] = useState(false);
  const statusMeta =
    row.status === "correct"
      ? { label: "答对", tone: "success" as const, icon: CheckCircle2 }
      : row.status === "wrong"
        ? { label: "答错", tone: "danger" as const, icon: XCircle }
        : { label: "跳过", tone: "neutral" as const, icon: CircleSlash };
  const Icon = statusMeta.icon;

  return (
    <li className="rounded-xl border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon
          className={`mt-0.5 h-4 w-4 shrink-0 ${
            row.status === "correct"
              ? "text-success"
              : row.status === "wrong"
                ? "text-destructive"
                : "text-muted-foreground"
          }`}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span className="rounded-full bg-secondary px-2 py-0.5">
              {getQuestionTypeShortLabel(row.question.question_type)}
            </span>
            <span>第 {row.index + 1} 题</span>
            <StatusBadge tone={statusMeta.tone} variant="compact">
              {statusMeta.label}
            </StatusBadge>
          </span>
          <span className="mt-1.5 line-clamp-2 block text-sm leading-6 text-foreground">
            {questionStemText(row.question) || "（题干渲染见下方）"}
          </span>
        </span>
        <ArrowRight
          className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
            open ? "rotate-90" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="border-t border-border px-4 py-4">
          <div className="whitespace-pre-wrap text-sm leading-7 text-foreground">
            <QuestionContentRenderer
              content={row.question.content}
              fallbackText={questionStemText(row.question)}
              showTableMetadata
              preserveCodeText
            />
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-secondary/35 px-3 py-2">
              <dt className="text-[11px] text-muted-foreground">我的答案</dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {row.answer ? <MathFormula text={row.answer} /> : "未作答"}
              </dd>
            </div>
            <div className="rounded-lg border border-border bg-secondary/35 px-3 py-2">
              <dt className="text-[11px] text-muted-foreground">正确答案</dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {row.result?.correct_answer ? (
                  <MathFormula text={row.result.correct_answer} />
                ) : (
                  "—"
                )}
              </dd>
            </div>
          </dl>
          <div className="mt-3">
            <p className="text-[11px] font-medium text-muted-foreground">解析</p>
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

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-5">
        <div>
          <p className="text-xs font-medium text-primary">练习结果</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-foreground sm:text-[30px]">
            本组完成
          </h1>
          <p className="mt-2 text-[13px] text-muted-foreground">
            {result.subjectName || "练习"} · 用时 {formatDuration(result.durationSec)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onNewPractice}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            再来一组
          </button>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {exitLabel}
          </button>
        </div>
      </header>

      <section className="flex flex-col gap-5 rounded-[18px] border border-border bg-card p-5 sm:flex-row sm:items-center">
        <ScoreRing accuracy={accuracy} />
        <span className="sr-only">本组正确率 {Math.round(accuracy)}%</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Trophy className="h-4 w-4 text-primary" aria-hidden="true" />
            {accuracy >= 80
              ? "状态不错，继续保持"
              : accuracy >= 60
                ? "基础还可以，重点看错题"
                : "先弄懂错题，再练一组"}
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center sm:max-w-md">
            {[
              { label: "答对", value: counts.correct, tone: "text-success" },
              { label: "答错", value: counts.wrong, tone: "text-destructive" },
              { label: "跳过", value: counts.skipped, tone: "text-muted-foreground" },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-secondary/45 px-2 py-2">
                <dd className={`text-lg font-semibold tabular-nums ${item.tone}`}>
                  {item.value}
                </dd>
                <dt className="mt-0.5 text-[11px] text-muted-foreground">
                  {item.label}
                </dt>
              </div>
            ))}
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            {wrongQuestionIds.length > 0 ? (
              <Link
                href={buildPracticeHref({
                  subjectId: result.subjectId,
                  mode: "random",
                  count: wrongQuestionIds.length,
                  questionIds: wrongQuestionIds,
                  autostart: true,
                  returnTo: "/practice",
                })}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-primary/25 bg-accent px-4 text-xs font-medium text-accent-foreground transition-colors hover:bg-accent/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                错题重练（{wrongQuestionIds.length}）
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            <Link
              href="/mistakes"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              查看错题本
            </Link>
          </div>
        </div>
      </section>

      {knowledge.data && knowledge.data.status !== "unavailable" ? (
        <section className="rounded-[18px] border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">知识点变化</h2>
          {knowledge.data.status === "processing" ? (
            <p className="mt-2 text-xs text-muted-foreground">
              正在汇总本组知识点影响…（最多重试 3 次）
            </p>
          ) : (
            <>
              {knowledge.data.chapter ? (
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  {knowledge.data.chapter.root_name}：掌握度{" "}
                  {knowledge.data.chapter.mastery_before ?? "—"} →{" "}
                  {knowledge.data.chapter.mastery_after ?? "—"}
                  {knowledge.data.chapter.mastery_delta != null
                    ? `（${knowledge.data.chapter.mastery_delta >= 0 ? "+" : ""}${knowledge.data.chapter.mastery_delta.toFixed(1)}）`
                    : ""}
                </p>
              ) : null}
              {knowledge.data.points.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  本组题目暂未关联可统计的知识点。
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {knowledge.data.points.slice(0, 8).map((point) => (
                    <li
                      key={point.knowledge_point_id}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <span className="min-w-0 truncate text-foreground">
                        {point.name}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {point.mastery_before ?? "—"} → {point.mastery_after ?? "—"}
                        {point.mastery_delta != null ? (
                          <span
                            className={
                              point.mastery_delta >= 0
                                ? "ml-1 text-success"
                                : "ml-1 text-destructive"
                            }
                          >
                            {point.mastery_delta >= 0 ? "+" : ""}
                            {point.mastery_delta.toFixed(1)}
                          </span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-foreground">逐题解析</h2>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((item) => {
              const count =
                item.value === "all"
                  ? rows.length
                  : item.value === "correct"
                    ? counts.correct
                    : item.value === "wrong"
                      ? counts.wrong
                      : counts.skipped;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={filter === item.value}
                  onClick={() => setFilter(item.value)}
                  className={`min-h-8 rounded-full border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    filter === item.value
                      ? "border-primary/35 bg-accent text-accent-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {item.label} {count}
                </button>
              );
            })}
          </div>
        </div>
        {filteredRows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
            当前筛选下没有题目。
          </p>
        ) : (
          <ul className="space-y-2">
            {filteredRows.map((row) => (
              <ResultRow key={row.question.id} row={row} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}