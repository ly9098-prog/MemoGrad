"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Compass, RotateCcw, Target } from "lucide-react";
import { cn } from "@/lib/utils";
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
import {
  LearnerCard,
  LearnerLinkButton,
  LearnerPageHeader,
} from "../ui/learner-ui";
import { DashboardTrend } from "./dashboard-trend";
import { DashboardHeatmap } from "./dashboard-heatmap";
import { NotificationEntry } from "../notifications/notification-entry";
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
    <div className="space-y-5">
      <LearnerPageHeader
        title={`${greeting}，${displayName}`}
        description={
          dashboard.isLoading
            ? "正在汇总你的学习数据…"
            : overview && overview.today_questions > 0
              ? `今天已完成 ${overview.today_questions} 道题，正确率 ${formatPercent(ratioPercent(overview.today_accuracy))}，用时 ${formatDurationLabel(overview.today_duration_sec)}。`
              : "今天还没有练习，先从一组小题开始。"
        }
        actions={
          <>
            <NotificationEntry />
            <LearnerLinkButton href="/practice" variant="primary">
              <Target className="h-4 w-4" aria-hidden="true" />
              开始刷题
            </LearnerLinkButton>
            <LearnerLinkButton href="/mistakes" variant="secondary">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              复习错题
            </LearnerLinkButton>
          </>
        }
      />

      {isNewLearner ? <NewLearnerOnboarding /> : null}

      {recommendation?.title ? (
        <LearnerCard className="flex flex-col gap-4 bg-[linear-gradient(120deg,#eef6fc,#ffffff_65%)] py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-primary">
              <Compass className="h-4 w-4" aria-hidden="true" />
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
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground/80">
                  {recommendation.tags.slice(0, 4).join(" · ")}
                </p>
              ) : null}
            </div>
          </div>
          <LearnerLinkButton
            href={recommendation.cta_type === "review" ? "/mistakes" : "/practice"}
            variant="secondary"
            size="sm"
            className="shrink-0 self-start sm:self-auto"
          >
            {recommendation.cta_text || "去练习"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </LearnerLinkButton>
        </LearnerCard>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12 xl:gap-5">
        <div className="min-w-0 md:col-span-2 xl:col-span-7">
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
            leading={<DashboardStats data={dashboard.data} />}
          />
        </div>

        <div className="min-w-0 md:col-span-2 xl:col-span-5 xl:row-span-2">
          <DashboardHeatmap
            points={yearly.data ?? []}
            loading={yearly.isLoading}
            error={yearly.isError}
          />
        </div>

        <div className="min-w-0 xl:col-span-4">
          <WeakTopicPanel
            topics={weakTopics}
            loading={insights.isLoading}
            error={insights.isError}
          />
        </div>
        <div className="min-w-0 xl:col-span-3">
          <SubjectPanel
            subjects={dashboard.data?.subjects ?? null}
            loading={dashboard.isLoading}
          />
        </div>
        <div className="min-w-0 xl:col-span-4">
          <ReviewRiskPanel
            risk={dashboard.data?.review_risk ?? null}
            loading={dashboard.isLoading}
          />
        </div>
        <div className="min-w-0 xl:col-span-4">
          <RecentMistakesPanel
            mistakes={mistakes.data?.items ?? []}
            loading={mistakes.isLoading}
          />
        </div>
        <div className="min-w-0 md:col-span-2 xl:col-span-4">
          <RecentActivityPanel
            records={records.data?.items ?? []}
            loading={records.isLoading}
          />
        </div>
      </div>
    </div>
  );
}

function DashboardStats({ data }: { data?: DashboardV2Response }) {
  const overview = data?.overview;
  const growth = data?.growth;
  const progress = Math.min(100, Math.max(0, growth?.level_progress_pct ?? 0));
  const items = [
    {
      label: "今日做题",
      value: formatCount(overview?.today_questions ?? 0),
      unit: "题",
      hint: overview
        ? `正确率 ${formatPercent(ratioPercent(overview.today_accuracy))} · ${formatDurationLabel(overview.today_duration_sec)}`
        : "—",
    },
    {
      label: "累计正确率",
      value: formatPercent(ratioPercent(overview?.accuracy ?? 0)),
      unit: "",
      hint: `累计 ${formatCount(overview?.total_questions ?? 0)} 题`,
    },
    {
      label: "连续学习",
      value: formatCount(overview?.consecutive_days ?? 0),
      unit: "天",
      hint: "保持每日练习",
    },
    {
      label: "待复习",
      value: formatCount(overview?.due_review_count ?? 0),
      unit: "题",
      hint: overview
        ? `错题 ${formatCount(overview.wrong_question_count)} · 掌握率 ${formatPercent(ratioPercent(overview.mastery_rate))}`
        : "—",
    },
  ];

  return (
    <div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
        {items.map((item, index) => (
          <div
            key={item.label}
            className={cn(
              "min-w-0",
              index % 2 === 1 && "border-l border-border/60 pl-4",
              index > 0 && "sm:border-l sm:border-border/60 sm:pl-4",
            )}
          >
            <p className="text-[11px] leading-4 text-muted-foreground">{item.label}</p>
            <p className="mt-1.5 flex items-baseline gap-1">
              <span className="text-[30px] font-medium leading-none tracking-[-0.035em] tabular-nums text-foreground sm:text-[32px]">
                {item.value}
              </span>
              {item.unit ? (
                <span className="text-xs text-muted-foreground">{item.unit}</span>
              ) : null}
            </p>
            <p className="mt-2 min-h-8 text-[11px] leading-4 text-muted-foreground">
              {item.hint}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-5 flex items-center gap-3 border-t border-border/60 pt-3 text-[11px] leading-4 text-muted-foreground">
        <span className="shrink-0">
          {growth ? growth.level_title || `等级 ${growth.level}` : "等级进度"}
        </span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${progress}%` }}
          />
        </span>
        <span className="shrink-0 tabular-nums text-foreground">{progress}%</span>
      </div>
    </div>
  );
}
