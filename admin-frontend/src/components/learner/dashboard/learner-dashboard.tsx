"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookOpen, CalendarClock, CalendarDays, RotateCcw } from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { learnerGet } from "@/lib/learner/api";
import type {
  DashboardInsightsResponse,
  DashboardV2Response,
  PaginatedResponse,
  PracticeRecordItem,
  TrendPoint,
  WrongQuestionListResponse,
  DashboardTrendsV2,
} from "@/lib/api/learner-types";
import {
  buildDashboardTrends,
  formatCount,
  formatDurationLabel,
  formatPercent,
  greetingForHour,
  ratioPercent,
} from "@/lib/learner/dashboard";
import { chinaDateString, formatChinaClock } from "@/lib/time";
import { AnimatedNumber, NumberFlowMotionScope } from "@/components/ui/animated-number";
import { LearnerLinkButton } from "../ui/learner-ui";
import { NotificationEntry } from "../notifications/notification-entry";
import { DashboardTrend } from "./dashboard-trend";
import { DashboardHeatmap } from "./dashboard-heatmap";
import {
  NewLearnerOnboarding,
  PracticeHistory,
  ReviewRiskPanel,
  SubjectPanel,
  WeakTopicPanel,
} from "./dashboard-panels";
import { MiniProgram } from "../ui/mini-program";
import styles from "./dashboard.module.css";

function useDashboard(userId: number | null, days: 7 | 30) {
  return useQuery({
    queryKey: ["learner", userId, "dashboard-v2", days],
    queryFn: () =>
      learnerGet<DashboardV2Response>("/stats/dashboard-v2", {
        trend_days: days,
        include_growth: true,
        include_adaptive: false,
        include_yearly_summary: false,
      }),
    enabled: userId != null,
    staleTime: 30_000,
  });
}

export function LearnerDashboard() {
  const learnerUser = useAuthStore((state) => state.learnerUser);
  const userId = learnerUser?.id ?? null;
  const [trendDays, setTrendDays] = useState<7 | 30>(7);
  const dashboard = useDashboard(userId, 7);

  const yearly = useQuery({
    queryKey: ["learner", userId, "trends", 365],
    queryFn: () => learnerGet<TrendPoint[]>("/stats/trends", { days: 365 }),
    enabled: userId != null,
    staleTime: 5 * 60_000,
  });

  const insights = useQuery({
    queryKey: ["learner", userId, "dashboard-weak-topics"],
    queryFn: async () => {
      const data = await learnerGet<DashboardInsightsResponse>("/stats/dashboard-insights", {
        include_subjects: false,
        include_topics: true,
      });
      return data.weak_topic_ranking ?? null;
    },
    enabled: userId != null,
    staleTime: 60_000,
  });

  const hasAnnualPractice = yearly.data?.some((point) => point.questions > 0);
  const recentTrends = dashboard.data?.trends;
  const trends: DashboardTrendsV2 | undefined = useMemo(() => {
    if (yearly.data && hasAnnualPractice) return buildDashboardTrends(yearly.data, trendDays, chinaDateString());
    return trendDays === 7 ? recentTrends : undefined;
  }, [yearly.data, hasAnnualPractice, recentTrends, trendDays]);

  const records = useQuery({
    queryKey: ["learner", userId, "practice-records", 30],
    queryFn: () =>
      learnerGet<PaginatedResponse<PracticeRecordItem>>("/practice/records", {
        page: 1,
        page_size: 30,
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
  const hasPractice = hasAnnualPractice || Boolean(recentTrends?.total_questions);
  const isNewLearner = data?.overview.total_questions === 0
    && (mistakes.data?.total ?? data.overview.wrong_question_count) === 0
    && !records.data?.items.length
    && !hasPractice;
  const showInactiveYear = yearly.isSuccess && !hasPractice;
  const suggestion = isNewLearner
    ? "选一门科目，开始你的第一次练习。"
    : recommendation?.desc || recommendation?.title;
  const reviewMistakes = recommendation?.cta_type === "wrong" || recommendation?.cta_type === "subject";
  const displayName = learnerUser?.nickname?.trim() || learnerUser?.email || "同学";
  const today = chinaDateString();
  const calendarDate = new Date(today);
  const greeting = greetingForHour(Number(formatChinaClock().slice(0, 2)));
  const failed = [dashboard, yearly, insights, records, mistakes]
    .filter((query) => query.isError);

  return (
    <NumberFlowMotionScope enabled={false}>
    <div className={styles.dashboard}>
      <div className={styles.topline}>
        <time dateTime={today} className={styles.date}>
          <CalendarDays size={15} aria-hidden />
          {calendarDate.toLocaleDateString("zh-CN", {
            timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric",
          })}
          <span>{calendarDate.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai", weekday: "long" })}</span>
        </time>
        <MiniProgram prominent />
      </div>
      <header className={styles.welcome}>
        <div className={styles.intro}>
          <h1 className="truncate" title={displayName}>
            {greeting}，{displayName}
          </h1>
          <p className="mt-3 text-[15px] leading-6 text-pretty text-muted-foreground">
            {suggestion || (dashboard.isLoading ? "正在汇总学习数据…" : "从一组练习开始今天的学习。")}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <NotificationEntry />
            <LearnerLinkButton prefetch={false} href="/practice" className="h-11 gap-4 rounded-full px-6">
              开始刷题 <ArrowRight size={17} aria-hidden />
            </LearnerLinkButton>
            {!isNewLearner && (data?.overview.due_review_count ?? 0) > 0 ? (
              <LearnerLinkButton
                prefetch={false}
                href="/mistakes/review?autostart=1"
                variant="secondary"
                className="h-11 rounded-full px-4"
              >
                <CalendarClock size={17} aria-hidden />今日复习 {data?.overview.due_review_count}
              </LearnerLinkButton>
            ) : null}
            {isNewLearner ? (
              <LearnerLinkButton prefetch={false} href="/questions" variant="ghost" className="h-11 rounded-full px-3 text-primary">
                <BookOpen size={17} aria-hidden />浏览题库
              </LearnerLinkButton>
            ) : (
              <LearnerLinkButton prefetch={false} href="/mistakes" variant="ghost" className="h-11 rounded-full px-3 text-primary">
                <RotateCcw size={17} aria-hidden />
                {reviewMistakes ? "查看错题" : "复习错题"}
              </LearnerLinkButton>
            )}
          </div>
        </div>
        {!isNewLearner && (
          <NumberFlowMotionScope enabled>
            <DashboardStats data={data} loading={dashboard.isLoading} />
          </NumberFlowMotionScope>
        )}
      </header>

      {failed.length > 0 && (
        <div role="alert" className="flex items-center justify-between gap-3 bg-warning-light px-4 py-2 text-sm text-warning-foreground">
          部分学习数据加载失败
          <button type="button" className="min-h-9 px-2 font-semibold underline underline-offset-4" onClick={() => failed.forEach((query) => void query.refetch())}>
            重新加载
          </button>
        </div>
      )}

      {isNewLearner ? <NewLearnerOnboarding /> : (
        <>
          {showInactiveYear ? (
            <section className={styles.inactiveYear}>
              <h2>学习趋势</h2>
              <p className={styles.panelNote}>近一年没有练习记录。完成一组练习后，可查看每日题量和正确率。</p>
            </section>
          ) : (
            <div className={`${styles.journal} ${styles.charts}`}>
              <DashboardTrend
                trends={trends}
                days={trendDays}
                loading={!trends && (dashboard.isLoading || yearly.isLoading)}
                error={!trends && yearly.isError}
                onDaysChange={setTrendDays}
              />
              <DashboardHeatmap
                points={yearly.data ?? []}
                loading={yearly.isLoading}
                error={yearly.isError}
                hasRecentPractice={Boolean(recentTrends?.total_questions)}
              />
            </div>
          )}
          <div className={styles.journal}>
            <SubjectPanel subjects={data?.subjects} loading={dashboard.isLoading} />
            <WeakTopicPanel
              topics={insights.data?.items ?? []}
              loading={insights.isLoading}
              error={insights.isError}
            />
            <PracticeHistory
              mistakes={mistakes.data?.items}
              mistakesLoading={mistakes.isLoading}
              records={records.data?.items}
              recordsLoading={records.isLoading}
            />
            <ReviewRiskPanel risk={data?.review_risk} loading={dashboard.isLoading} />
          </div>
        </>
      )}
    </div>
    </NumberFlowMotionScope>
  );
}

function DashboardStats({ data, loading }: { data?: DashboardV2Response; loading: boolean }) {
  const overview = data?.overview;
  const growth = data?.growth;
  const progress = Math.min(100, Math.max(0, growth?.level_progress_pct ?? 0));
  const items: Array<{
    label: string;
    value: number | null;
    unit?: string;
    suffix?: string;
    format: { maximumFractionDigits: number };
    hint?: ReactNode;
  }> = [
    {
      label: "今日做题",
      value: overview?.today_questions ?? null,
      unit: "题",
      format: { maximumFractionDigits: 0 },
      hint: overview?.today_questions
        ? `正确率 ${formatPercent(ratioPercent(overview.today_accuracy))} · ${formatDurationLabel(overview.today_duration_sec)}`
        : "今天还没有练习",
    },
    {
      label: "累计正确率",
      value: overview ? (overview.total_questions ? ratioPercent(overview.accuracy) : null) : null,
      suffix: "%",
      format: { maximumFractionDigits: 1 },
      hint: `累计完成 ${formatCount(overview?.total_questions ?? 0)} 题`,
    },
    {
      label: "连续学习",
      value: overview?.consecutive_days ?? null,
      unit: "天",
      format: { maximumFractionDigits: 0 },
      hint: growth ? (
        <span className="flex flex-wrap items-center gap-1.5">
          {growth.level_title || `等级 ${growth.level}`}
          <span className={`${styles.levelBar} h-1 w-10 overflow-hidden rounded-full bg-[#d2e3e7]`}>
            <span className="block h-full rounded-full bg-[#238673]" style={{ width: `${progress}%` }} />
          </span>
          <span><span className="sr-only">等级进度</span>{progress}%</span>
        </span>
      ) : null,
    },
    {
      label: "待复习",
      value: overview?.due_review_count ?? null,
      unit: "题",
      format: { maximumFractionDigits: 0 },
      hint: overview?.wrong_question_count
        ? `错题 ${formatCount(overview.wrong_question_count)} · 掌握率 ${formatPercent(ratioPercent(overview.mastery_rate))}`
        : "暂无错题",
    },
  ];

  return (
    <dl className={styles.stats} aria-label="学习概览" aria-busy={loading}>
      {items.map(({ label, value, unit, suffix, format, hint }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className={styles.statValue}>
            {value === null
              ? "—"
              : <AnimatedNumber value={value} suffix={suffix} format={format} fallback="—" />}
            {value !== null && unit && <span>{unit}</span>}
          </dd>
          <dd className={styles.statHint}>
            {overview && hint}
          </dd>
        </div>
      ))}
    </dl>
  );
}
