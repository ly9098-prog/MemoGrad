"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Flame,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { MetricCard, MetricStrip } from "@/components/admin/management-ui";
import { useAuthStore } from "@/lib/auth/auth-store";
import { learnerGet } from "@/lib/learner/api";
import type {
  DashboardInsightsResponse,
  DashboardV2Response,
  PaginatedResponse,
  PracticeRecordItem,
  TrendPoint,
  WeakTopicItem,
  WrongQuestionListResponse,
} from "@/lib/api/learner-types";
import {
  formatCount,
  formatDurationLabel,
  formatPercent,
  greetingForHour,
  ratioPercent,
} from "@/lib/learner/dashboard";
import { DashboardTrend } from "./dashboard-trend";
import { DashboardHeatmap } from "./dashboard-heatmap";
import {
  NewLearnerOnboarding,
  RecentActivityPanel,
  RecentMistakesPanel,
  ReviewRiskPanel,
  SubjectPanel,
  WeakTopicPanel,
} from "./dashboard-panels";

type TrendPeriod = 7 | 30;

export function LearnerDashboard() {
  const learnerUser = useAuthStore((state) => state.learnerUser);
  const userId = learnerUser?.id ?? null;
  const [trendDays, setTrendDays] = useState<TrendPeriod>(7);
  const [hour, setHour] = useState<number | null>(null);

  useEffect(() => {
    setHour(new Date().getHours());
  }, []);

  const dashboard = useQuery({
    queryKey: ["learner", userId, "dashboard-v2", trendDays],
    queryFn: () =>
      learnerGet<DashboardV2Response>("/stats/dashboard-v2", {
        trend_days: trendDays,
        include_growth: true,
        include_adaptive: true,
      }),
    enabled: userId != null,
    staleTime: 30_000,
  });

  const yearly = useQuery({
    queryKey: ["learner", userId, "trends", 365],
    queryFn: () => learnerGet<TrendPoint[]>("/stats/trends", { days: 365 }),
    enabled: userId != null,
    staleTime: 5 * 60_000,
  });

  const insights = useQuery({
    queryKey: ["learner", userId, "dashboard-insights", 30],
    queryFn: () =>
      learnerGet<DashboardInsightsResponse>("/stats/dashboard-insights", {
        days: 30,
        include_subjects: false,
        include_topics: true,
      }),
    enabled: userId != null,
    staleTime: 60_000,
  });

  const records = useQuery({
    queryKey: ["learner", userId, "practice-records", 5],
    queryFn: () =>
      learnerGet<PaginatedResponse<PracticeRecordItem>>("/practice/records", {
        page: 1,
        page_size: 5,
      }),
    enabled: userId != null,
    staleTime: 30_000,
  });

  const mistakes = useQuery({
    queryKey: ["learner", userId, "recent-mistakes", 5],
    queryFn: () =>
      learnerGet<WrongQuestionListResponse>("/wrong-questions", {
        page: 1,
        page_size: 5,
      }),
    enabled: userId != null,
    staleTime: 30_000,
  });

  const overview = dashboard.data?.overview;
  const growth = dashboard.data?.growth;
  const recommendation = dashboard.data?.recommendation;
  const weakTopics: WeakTopicItem[] =
    insights.data?.weak_topic_ranking?.items ?? [];
  const isNewLearner =
    !dashboard.isLoading &&
    (overview?.total_questions ?? 0) === 0 &&
    (mistakes.data?.total ?? 0) === 0;

  const greeting = hour == null ? "你好" : greetingForHour(hour);
  const displayName =
    learnerUser?.nickname?.trim() || learnerUser?.email || "同学";

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-primary">学习工作台</p>
          <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[30px]">
            {greeting}，{displayName}
          </h1>
          <p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">
            {dashboard.isLoading
              ? "正在汇总你的学习数据…"
              : overview && overview.today_questions > 0
                ? `今天已完成 ${overview.today_questions} 道题，正确率 ${formatPercent(ratioPercent(overview.today_accuracy))}。`
                : "今天还没有练习，先从一组小题开始。"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/practice"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Target className="h-4 w-4" aria-hidden="true" />
            继续练习
          </Link>
          <Link
            href="/mistakes"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            复习错题
          </Link>
        </div>
      </header>

      {isNewLearner ? <NewLearnerOnboarding /> : null}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Flame className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
          连续学习 <strong className="text-foreground">{overview?.consecutive_days ?? 0}</strong> 天
        </span>
        {growth ? (
          <span>
            {growth.level_title || `Lv.${growth.level}`} · 等级进度{" "}
            <strong className="text-foreground">{growth.level_progress_pct}%</strong>
          </span>
        ) : null}
        {dashboard.data?.adaptive?.visible ? (
          <span>
            {dashboard.data.adaptive.interval_status_label}
            {dashboard.data.adaptive.summary
              ? ` · ${dashboard.data.adaptive.summary}`
              : ""}
          </span>
        ) : null}
      </div>

      {recommendation?.title ? (
        <section className="flex flex-col gap-3 rounded-[18px] border border-primary/20 bg-accent/55 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-card text-primary">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                {recommendation.title}
              </p>
              {recommendation.desc ? (
                <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                  {recommendation.desc}
                </p>
              ) : null}
              {recommendation.tags?.length ? (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {recommendation.tags.slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-border bg-card/80 px-2 py-0.5 text-[10px] text-muted-foreground"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <Link
            href={recommendation.cta_type === "review" ? "/mistakes" : "/practice"}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-primary/25 bg-card px-4 text-xs font-medium text-primary transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {recommendation.cta_text || "去练习"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </section>
      ) : null}

      <MetricStrip className="grid-cols-2 overflow-hidden rounded-[18px] border border-border sm:grid-cols-4">
        <MetricCard
          label="今日做题"
          value={`${formatCount(overview?.today_questions ?? 0)} 题`}
          hint={
            overview
              ? `正确率 ${formatPercent(ratioPercent(overview.today_accuracy))} · ${formatDurationLabel(overview.today_duration_sec)}`
              : "—"
          }
          icon={<Target className="h-4 w-4" aria-hidden="true" />}
          loading={dashboard.isLoading}
        />
        <MetricCard
          label="累计正确率"
          value={formatPercent(ratioPercent(overview?.accuracy ?? 0))}
          hint={`累计 ${formatCount(overview?.total_questions ?? 0)} 题`}
          icon={<Flame className="h-4 w-4" aria-hidden="true" />}
          loading={dashboard.isLoading}
        />
        <MetricCard
          label="连续学习"
          value={`${formatCount(overview?.consecutive_days ?? 0)} 天`}
          hint={growth?.streak_title || "保持每日练习"}
          icon={<Flame className="h-4 w-4" aria-hidden="true" />}
          loading={dashboard.isLoading}
        />
        <MetricCard
          label="待复习"
          value={`${formatCount(overview?.due_review_count ?? 0)} 题`}
          hint={
            overview
              ? `错题 ${formatCount(overview.wrong_question_count)} · 掌握率 ${formatPercent(ratioPercent(overview.mastery_rate))}`
              : "—"
          }
          icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
          loading={dashboard.isLoading}
        />
      </MetricStrip>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <DashboardTrend
          points={dashboard.data?.trends.points ?? []}
          previousPoints={dashboard.data?.trends.previous_points ?? []}
          days={trendDays}
          totalQuestions={dashboard.data?.trends.total_questions ?? 0}
          previousTotalQuestions={
            dashboard.data?.trends.previous_total_questions ?? 0
          }
          avgAccuracy={dashboard.data?.trends.avg_accuracy ?? 0}
          previousAvgAccuracy={
            dashboard.data?.trends.previous_avg_accuracy ?? 0
          }
          summary={dashboard.data?.trends.summary ?? ""}
          loading={dashboard.isLoading}
          error={dashboard.isError}
          onDaysChange={setTrendDays}
        />
        <WeakTopicPanel
          topics={weakTopics}
          loading={insights.isLoading}
          error={insights.isError}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <SubjectPanel
          subjects={dashboard.data?.subjects ?? null}
          loading={dashboard.isLoading}
        />
        <ReviewRiskPanel
          risk={dashboard.data?.review_risk ?? null}
          loading={dashboard.isLoading}
        />
        <RecentMistakesPanel
          mistakes={mistakes.data?.items ?? []}
          loading={mistakes.isLoading}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <RecentActivityPanel
          records={records.data?.items ?? []}
          loading={records.isLoading}
        />
        <div className="xl:col-span-2">
          <DashboardHeatmap
            points={yearly.data ?? []}
            loading={yearly.isLoading}
            error={yearly.isError}
          />
        </div>
      </div>
    </div>
  );
}