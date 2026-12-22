"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen, CalendarDays, CircleCheckBig, Flame, NotebookPen, RotateCcw, TimerReset,
} from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { learnerGet } from "@/lib/learner/api";
import type {
  DashboardInsightsResponse,
  DashboardV2Response,
  PaginatedResponse,
  PracticeRecordItem,
  TrendPoint,
  WrongQuestionListResponse,
} from "@/lib/api/learner-types";
import {
  formatCount,
  formatDurationLabel,
  formatPercent,
  greetingForHour,
  ratioPercent,
} from "@/lib/learner/dashboard";
import { chinaDateString, formatChinaClock } from "@/lib/time";
import { LearnerLinkButton } from "../ui/learner-ui";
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
import styles from "./dashboard.module.css";

function useDashboard(userId: number | null, days: 7 | 30, enabled = true) {
  return useQuery({
    queryKey: ["learner", userId, "dashboard-v2", days],
    queryFn: () =>
      learnerGet<DashboardV2Response>("/stats/dashboard-v2", {
        trend_days: days,
        include_growth: true,
        include_adaptive: true,
      }),
    enabled: userId != null && enabled,
    staleTime: 30_000,
  });
}

export function LearnerDashboard() {
  const learnerUser = useAuthStore((state) => state.learnerUser);
  const userId = learnerUser?.id ?? null;
  const [trendDays, setTrendDays] = useState<7 | 30>(7);
  const dashboard = useDashboard(userId, 7);
  const monthly = useDashboard(userId, 30, trendDays === 30);
  const trend = trendDays === 30 ? monthly : dashboard;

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

  const data = dashboard.data;
  const recommendation = data?.recommendation;
  const isNewLearner = data?.overview.total_questions === 0 && mistakes.data?.total === 0;
  const suggestion = isNewLearner
    ? "选一门科目，开始你的第一次练习。"
    : recommendation?.desc || recommendation?.title;
  const reviewMistakes = recommendation?.cta_type === "wrong" || recommendation?.cta_type === "subject";
  const displayName = learnerUser?.nickname?.trim() || learnerUser?.email || "同学";
  const today = chinaDateString();
  const calendarDate = new Date(today);
  const greeting = greetingForHour(Number(formatChinaClock().slice(0, 2)));
  const failed = [dashboard, yearly, insights, records, mistakes, ...(trendDays === 30 ? [monthly] : [])]
    .filter((query) => query.isError);

  return (
    <div className={styles.dashboard}>
      <header className={styles.welcome}>
        <div className={styles.intro}>
          <time dateTime={today} className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
            <CalendarDays size={15} aria-hidden />
            {calendarDate.toLocaleDateString("zh-CN", {
              timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric",
            })}
            <span>{calendarDate.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai", weekday: "long" })}</span>
          </time>
          <h1 className="mt-3 truncate text-[26px] leading-tight font-semibold tracking-tight sm:text-[32px]" title={displayName}>
            {greeting}，{displayName}
          </h1>
          <p className="mt-2 text-sm leading-6 text-[#415d71] text-pretty">
            {suggestion || (dashboard.isLoading ? "正在汇总学习数据…" : "从一组练习开始今天的学习。")}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <LearnerLinkButton href="/practice" className="h-11 px-5">
              <NotebookPen size={17} aria-hidden />
              开始刷题
            </LearnerLinkButton>
            {isNewLearner ? (
              <LearnerLinkButton href="/questions" variant="secondary" className="h-11">
                <BookOpen size={17} aria-hidden />浏览题库
              </LearnerLinkButton>
            ) : (
              <LearnerLinkButton href="/mistakes" variant="secondary" className="h-11">
                <RotateCcw size={17} aria-hidden />
                {reviewMistakes ? "查看错题" : "复习错题"}
              </LearnerLinkButton>
            )}
          </div>
        </div>
      </header>

      {failed.length > 0 && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl bg-warning-light px-4 py-2 text-sm text-warning-foreground">
          部分学习数据加载失败
          <button type="button" className="min-h-9 px-2 font-semibold underline underline-offset-4" onClick={() => failed.forEach((query) => void query.refetch())}>
            重新加载
          </button>
        </div>
      )}

      {isNewLearner ? <NewLearnerOnboarding /> : <DashboardStats data={data} loading={dashboard.isLoading} />}

      <div className={styles.charts}>
        <DashboardTrend
          trends={trend.data?.trends}
          days={trendDays}
          loading={trend.isLoading}
          error={trend.isError}
          onDaysChange={setTrendDays}
        />
        <DashboardHeatmap points={yearly.data ?? []} loading={yearly.isLoading} error={yearly.isError} />
      </div>

      {!isNewLearner && (
        <>
          <div className={styles.analysis}>
            <SubjectPanel subjects={data?.subjects} loading={dashboard.isLoading} />
            <WeakTopicPanel
              topics={insights.data?.weak_topic_ranking?.items ?? []}
              loading={insights.isLoading}
              error={insights.isError}
            />
            <ReviewRiskPanel risk={data?.review_risk} loading={dashboard.isLoading} />
          </div>
          <div className={styles.history}>
            <RecentMistakesPanel mistakes={mistakes.data?.items} loading={mistakes.isLoading} />
            <RecentActivityPanel records={records.data?.items} loading={records.isLoading} />
          </div>
        </>
      )}
    </div>
  );
}

function DashboardStats({ data, loading }: { data?: DashboardV2Response; loading: boolean }) {
  const overview = data?.overview;
  const growth = data?.growth;
  const progress = Math.min(100, Math.max(0, growth?.level_progress_pct ?? 0));
  const items = [
    {
      label: "今日做题",
      icon: NotebookPen,
      color: "bg-[#e6f1ff] text-[#326fbb]",
      value: formatCount(overview?.today_questions ?? 0),
      unit: "题",
      hint: overview?.today_questions
        ? `正确率 ${formatPercent(ratioPercent(overview.today_accuracy))} · ${formatDurationLabel(overview.today_duration_sec)}`
        : "今天还没有练习",
    },
    {
      label: "累计正确率",
      icon: CircleCheckBig,
      color: "bg-[#e0f6ef] text-[#11816c]",
      value: overview?.total_questions ? formatPercent(ratioPercent(overview.accuracy)) : "—",
      hint: `累计完成 ${formatCount(overview?.total_questions ?? 0)} 题`,
    },
    {
      label: "连续学习",
      icon: Flame,
      color: "bg-[#fff0dc] text-[#cb691a]",
      value: formatCount(overview?.consecutive_days ?? 0),
      unit: "天",
      hint: growth ? (
        <span className="flex items-center gap-2">
          {growth.level_title || `等级 ${growth.level}`}
          <span className={`${styles.levelBar} h-1.5 max-w-20 min-w-5 flex-1 overflow-hidden rounded-full bg-secondary`}>
            <span className="block h-full rounded-full bg-[#ed9a46]" style={{ width: `${progress}%` }} />
          </span>
          <span><span className="sr-only">等级进度</span>{progress}%</span>
        </span>
      ) : null,
    },
    {
      label: "待复习",
      icon: TimerReset,
      color: "bg-[#f0ebff] text-[#7555be]",
      value: formatCount(overview?.due_review_count ?? 0),
      unit: "题",
      hint: overview?.wrong_question_count
        ? `错题 ${formatCount(overview.wrong_question_count)} 道 · 掌握率 ${formatPercent(ratioPercent(overview.mastery_rate))}`
        : "暂无错题",
    },
  ];

  return (
    <dl className={styles.stats} aria-label="学习概览" aria-busy={loading}>
      {items.map(({ label, icon: Icon, color, value, unit, hint }) => (
        <div key={label} className={styles.stat}>
          <dt className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted-foreground">
            {label}
            <span className={`grid size-9 place-items-center rounded-xl ${color}`}>
              <Icon size={19} aria-hidden />
            </span>
          </dt>
          <dd className={`${styles.statValue} mt-1 text-[30px] leading-9 font-semibold tracking-tight sm:text-[34px]`}>
            {overview ? value : "—"}
            {overview && unit && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{unit}</span>}
          </dd>
          <dd className={`${styles.statHint} mt-1.5 min-h-5 text-xs leading-5 text-muted-foreground`}>
            {overview && hint}
          </dd>
        </div>
      ))}
    </dl>
  );
}
