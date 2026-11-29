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
import { QuestionAnalysis } from "@/components/questions/question-analysis";
import { MathFormula } from "@/components/ui/math-formula";
import { Button } from "@/components/ui/button";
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
import {
  LearnerLinkButton,
  LearnerPageHeader,
  LearnerSection,
  LearnerSegmented,
  LearnerSurface,
} from "../ui/learner-ui";
import { useResetPracticeScrollOnMount } from "./practice-scroll";

type ResultFilter = "all" | "correct" | "wrong" | "skipped";

const FILTERS: Array<{ value: ResultFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "correct", label: "答对" },
  { value: "wrong", label: "答错" },
  { value: "skipped", label: "跳过" },
];

function ScoreRing({ accuracy }: { accuracy: number }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (accuracy / 100) * circumference;
  return (
    <div className="relative h-[104px] w-[104px] shrink-0" aria-hidden="true">
      <svg viewBox="0 0 104 104" className="h-full w-full -rotate-90">
        <circle cx="52" cy="52" r={radius} fill="none" stroke="var(--secondary)" strokeWidth="7" />
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="text-[22px] font-medium tabular-nums tracking-[-0.02em] text-foreground">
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
      ? { label: "答对", tone: "success" as const, icon: CheckCircle2, color: "text-success" }
      : row.status === "wrong"
        ? { label: "答错", tone: "danger" as const, icon: XCircle, color: "text-destructive" }
        : { label: "跳过", tone: "neutral" as const, icon: CircleSlash, color: "text-muted-foreground" };
  const Icon = statusMeta.icon;

  return (
    <li className="transition-colors">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${statusMeta.color}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">
              {getQuestionTypeShortLabel(row.question.question_type)}
            </span>
            <span className="tabular-nums">第 {row.index + 1} 题</span>
            <span className={statusMeta.color}>{statusMeta.label}</span>
          </span>
          <span className="mt-1 line-clamp-2 block text-[13px] leading-6 text-foreground">
            {questionStemText(row.question) || "（题干渲染见下方）"}
          </span>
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
          <dl className="mt-4 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-secondary/35 px-3 py-2">
              <dt className="text-[11px] text-muted-foreground">我的答案</dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {row.answer ? <MathFormula text={row.answer} /> : "未作答"}
              </dd>
            </div>
            <div className="rounded-lg bg-secondary/35 px-3 py-2">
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

  return (
    <div data-practice-result className="space-y-5">
      <LearnerPageHeader
        eyebrow="练习结果"
        title="本组完成"
        description={`${result.subjectName || "练习"} · 用时 ${formatDuration(result.durationSec)}`}
        actions={
          <>
            <Button type="button" onClick={onNewPractice}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              再来一组
            </Button>
            <Button type="button" variant="secondary" onClick={onExit}>
              {exitLabel}
            </Button>
          </>
        }
      />

      <LearnerSurface>
        <LearnerSection>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <ScoreRing accuracy={accuracy} />
          <span className="sr-only">本组正确率 {Math.round(accuracy)}%</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">
              {accuracy >= 80
                ? "状态不错，继续保持"
                : accuracy >= 60
                  ? "基础还可以，重点看错题"
                  : "先弄懂错题，再练一组"}
            </p>
            <dl className="mt-3 grid max-w-md grid-cols-3 divide-x divide-border/60 text-center">
              {[
                { label: "答对", value: counts.correct, tone: "text-success" },
                { label: "答错", value: counts.wrong, tone: "text-destructive" },
                { label: "跳过", value: counts.skipped, tone: "text-muted-foreground" },
              ].map((item, index) => (
                <div key={item.label} className={index === 0 ? "pr-2" : "px-2"}>
                  <dd className={`text-[22px] font-medium leading-7 tabular-nums ${item.tone}`}>
                    {item.value}
                  </dd>
                  <dt className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{item.label}</dt>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {wrongQuestionIds.length > 0 ? (
                <LearnerLinkButton
                  href={buildPracticeHref({
                    subjectId: result.subjectId,
                    mode: "random",
                    count: wrongQuestionIds.length,
                    questionIds: wrongQuestionIds,
                    autostart: true,
                    returnTo: "/practice",
                  })}
                  variant="secondary"
                  size="sm"
                >
                  错题重练（{wrongQuestionIds.length}）
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </LearnerLinkButton>
              ) : null}
              <LearnerLinkButton href="/mistakes" variant="ghost" size="sm">
                查看错题本
              </LearnerLinkButton>
            </div>
          </div>
          </div>
        </LearnerSection>

        {knowledge.data && knowledge.data.status !== "unavailable" ? (
          <LearnerSection
            title="知识点变化"
            description="本组作答对知识点掌握度的影响"
            className="border-t border-border/60"
          >
          {knowledge.data.status === "processing" ? (
            <p className="text-xs text-muted-foreground">
              正在汇总本组知识点影响…（最多重试 3 次）
            </p>
          ) : (
            <>
              {knowledge.data.chapter ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  {knowledge.data.chapter.root_name}：掌握度{" "}
                  <strong className="font-medium tabular-nums text-foreground">
                    {knowledge.data.chapter.mastery_before ?? "—"} → {knowledge.data.chapter.mastery_after ?? "—"}
                  </strong>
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
                <ul className="mt-2 divide-y divide-border/60">
                  {knowledge.data.points.slice(0, 8).map((point) => (
                    <li
                      key={point.knowledge_point_id}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <span className="min-w-0 truncate text-foreground">{point.name}</span>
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
          </LearnerSection>
        ) : null}

        <LearnerSection className="border-t border-border/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">逐题解析</h2>
          <LearnerSegmented
            ariaLabel="筛选解析"
            value={filter}
            onChange={(value) => setFilter(value)}
            items={FILTERS.map((item) => ({
              value: item.value,
              label: `${item.label} ${item.value === "all" ? rows.length : counts[item.value]}`,
            }))}
          />
        </div>
        {filteredRows.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            当前筛选下没有题目。
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border/60">
            {filteredRows.map((row) => (
              <ResultRow key={row.question.id} row={row} />
            ))}
          </ul>
        )}
        </LearnerSection>
      </LearnerSurface>
    </div>
  );
}
