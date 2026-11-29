"use client";

import { useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  ChevronRight,
  Flame,
  Target,
} from "lucide-react";
import type {
  WrongQuestionStats,
  WrongQuestionTaskFlowGroup,
} from "@/lib/api/learner-types";
import {
  WRONG_REVIEW_MAX_QUESTIONS,
  WRONG_QUESTION_GROUP_META,
} from "@/lib/learner/mistakes";
import { Button } from "@/components/ui/button";
import { ProgressRing } from "@/components/ui/progress-ring";
import { LearnerSurface } from "../ui/learner-ui";

const REVIEW_COUNT_OPTIONS = [10, 20, 30, "all"] as const;
type ReviewCountOption = (typeof REVIEW_COUNT_OPTIONS)[number];

export function MistakesOverview({
  stats,
  groups,
  dueCount,
  loading,
  reviewLoading,
  onStartReview,
  onSelectGroup,
}: {
  stats: WrongQuestionStats | undefined;
  groups: WrongQuestionTaskFlowGroup[];
  dueCount: number;
  loading: boolean;
  reviewLoading: boolean;
  onStartReview: (count: number | "all") => void;
  onSelectGroup: (groupKey: string) => void;
}) {
  const total = stats?.total ?? 0;
  const unmastered = stats?.unmastered ?? 0;
  const mastered = stats?.mastered ?? 0;
  const due = dueCount;
  const highFrequency = stats?.high_frequency_count ?? 0;
  const masteryPercent =
    total > 0
      ? Math.max(0, Math.min(100, Math.round((mastered / total) * 100)))
      : 0;
  const reviewing =
    groups.find((group) => group.key === "to_consolidate")?.total ?? 0;
  const [reviewCount, setReviewCount] = useState<ReviewCountOption>(10);
  const effectiveReviewCount = Math.min(
    due,
    reviewCount === "all" ? WRONG_REVIEW_MAX_QUESTIONS : reviewCount,
  );
  const reviewCapped = due > WRONG_REVIEW_MAX_QUESTIONS;
  const canReview = due > 0 && !loading && !reviewLoading;
  const reviewActionLabel =
    reviewCount === "all"
      ? reviewCapped
        ? `开始复习 · 前 ${WRONG_REVIEW_MAX_QUESTIONS} 题`
        : `开始复习 · 全部 ${effectiveReviewCount} 题`
      : `开始复习 · ${effectiveReviewCount} 题`;

  return (
    <LearnerSurface className="p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium text-primary">今日复习</p>
          <p className="mt-1 text-[42px] font-medium leading-none tracking-[-0.04em] tabular-nums text-foreground">
            {loading ? "—" : due}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">道题到期</p>
        </div>
        <ProgressRing
          value={masteryPercent}
          size={88}
          strokeWidth={7}
          ariaLabel="错题掌握进度"
          indicatorClassName="text-success"
        >
          <p className="text-lg font-medium leading-none tabular-nums text-foreground">
            {loading ? "—" : `${masteryPercent}%`}
          </p>
          <p className="mt-1 text-[10px] leading-none text-muted-foreground">
            已掌握
          </p>
        </ProgressRing>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-border/60 pt-4 text-[11px]">
        <div>
          <dt className="text-muted-foreground">未掌握</dt>
          <dd className="mt-1 text-lg font-medium tabular-nums text-destructive">
            {unmastered}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">待巩固</dt>
          <dd className="mt-1 text-lg font-medium tabular-nums text-warning-foreground">
            {reviewing}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">已掌握</dt>
          <dd className="mt-1 text-lg font-medium tabular-nums text-success">
            {mastered}
          </dd>
        </div>
      </dl>

      <div className="mt-4 hidden border-t border-border/60 pt-4 xl:block">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-medium text-muted-foreground">
            复习顺序
          </p>
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Flame className="h-3 w-3 text-destructive" aria-hidden="true" />
            高频 {highFrequency}
          </span>
        </div>
        {loading && groups.length === 0 ? (
          <div className="mt-2 space-y-2" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="h-4 animate-pulse rounded bg-secondary/60 motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">暂无复习分组</p>
        ) : (
          <ul className="mt-1.5 space-y-0.5">
            {groups.map((group) => {
              const disabled = group.total === 0;
              return (
                <li key={group.key}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onSelectGroup(group.key)}
                    aria-label={`跳转到${group.title}`}
                    className="group -mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-secondary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
                  >
                    <span className="flex min-w-0 items-center gap-2 text-foreground">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          WRONG_QUESTION_GROUP_META[group.key]?.dot ?? "bg-border"
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={`truncate ${
                          disabled ? "text-muted-foreground/60" : ""
                        }`}
                      >
                        {group.title}
                      </span>
                    </span>
                    <span
                      className={`flex shrink-0 items-center gap-0.5 tabular-nums ${
                        disabled
                          ? "text-muted-foreground/50"
                          : "text-muted-foreground group-hover:text-primary"
                      }`}
                    >
                      {group.total}
                      {!disabled ? (
                        <ChevronRight
                          className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100"
                          aria-hidden="true"
                        />
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-4 border-t border-border/60 pt-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-medium text-muted-foreground">
            复习题数
          </p>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            共 {due} 题到期
          </span>
        </div>
        <div
          role="group"
          aria-label="选择复习题数"
          className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-secondary/35 p-1"
        >
          {REVIEW_COUNT_OPTIONS.map((option) => {
            const active = reviewCount === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => setReviewCount(option)}
                className={`min-h-8 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "bg-card text-primary shadow-[0_1px_2px_rgba(37,99,138,0.12)]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {option === "all" ? "全部" : option}
              </button>
            );
          })}
        </div>
      </div>

      <Button
        type="button"
        className="mt-3 w-full"
        onClick={() => onStartReview(reviewCount)}
        disabled={!canReview}
      >
        <CalendarClock className="h-4 w-4" aria-hidden="true" />
        {reviewLoading
          ? "正在准备复习…"
          : due > 0
            ? reviewActionLabel
            : "今日暂无到期"}
        {canReview ? (
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        ) : null}
      </Button>
      <p className="mt-2 flex items-center gap-1.5 text-[11px] leading-5 text-muted-foreground">
        <Target className="h-3 w-3" aria-hidden="true" />
        按到期优先，其次高频错题与最近新增。
      </p>
    </LearnerSurface>
  );
}
