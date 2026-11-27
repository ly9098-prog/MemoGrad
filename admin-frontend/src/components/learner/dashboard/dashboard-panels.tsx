"use client";

import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CircleAlert,
  Clock3,
  Flame,
  RotateCcw,
} from "lucide-react";
import type {
  DashboardReviewRiskV2,
  DashboardSubjectAnalysisV2,
  PracticeRecordItem,
  WeakTopicItem,
  WrongQuestionItem,
} from "@/lib/api/learner-types";
import { formatPercent, ratioPercent } from "@/lib/learner/dashboard";
import {
  masteryStatus,
  masteryStatusLabel,
  masteryTone,
  wrongQuestionExcerpt,
} from "@/lib/learner/mistakes";
import { buildPracticeHref } from "@/lib/learner/practice";
import { formatChinaDateTime } from "@/lib/time";
import { StatusBadge } from "@/components/status-badge";

function Panel({
  title,
  description,
  action,
  children,
  className = "",
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[18px] border border-border bg-card p-5 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {description ? (
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-24 place-items-center rounded-xl border border-dashed border-border px-4 text-center text-xs leading-5 text-muted-foreground">
      {children}
    </div>
  );
}

export function SubjectPanel({
  subjects,
  loading,
}: {
  subjects: DashboardSubjectAnalysisV2 | null;
  loading: boolean;
}) {
  const items = subjects?.items ?? [];
  if (loading) {
    return (
      <Panel title="学科表现">
        <div className="h-32 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      </Panel>
    );
  }
  return (
    <Panel
      title="学科表现"
      description="按科目统计做题量与正确率"
      action={
        <Link
          href="/practice"
          className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          去练习 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      {items.length === 0 ? (
        <EmptyHint>还没有分科数据，完成练习后自动汇总。</EmptyHint>
      ) : (
        <ul className="space-y-4">
          {items.map((item) => {
            const weakest =
              subjects?.weakest?.subject_id === item.subject_id;
            const accuracy = ratioPercent(item.accuracy);
            return (
              <li key={item.subject_id}>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium text-foreground">
                      {item.subject_name || item.label || item.subject_code}
                    </span>
                    {weakest ? (
                      <StatusBadge tone="warning" variant="compact">
                        最需加强
                      </StatusBadge>
                    ) : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.total_questions} 题 · {formatPercent(accuracy)}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary">
                  <span
                    className={`block h-full rounded-full ${
                      weakest ? "bg-warning" : "bg-primary"
                    }`}
                    style={{ width: `${accuracy}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export function WeakTopicPanel({
  topics,
  loading,
  error,
}: {
  topics: WeakTopicItem[];
  loading: boolean;
  error: boolean;
}) {
  return (
    <Panel
      title="薄弱知识点"
      description="近 30 天掌握度较低的知识点"
      action={
        <Link
          href="/practice?mode=smart"
          className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          智能练习 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      ) : error ? (
        <EmptyHint>薄弱点加载失败，稍后重试。</EmptyHint>
      ) : topics.length === 0 ? (
        <EmptyHint>积累更多练习后，这里会列出优先补强的知识点。</EmptyHint>
      ) : (
        <ul className="divide-y divide-border">
          {topics.slice(0, 5).map((topic, index) => {
            const linkable =
              topic.subject_id != null && topic.knowledge_point_id > 0;
            const content = (
              <>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">
                    {topic.name}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {topic.subject_name || "未分科"} · 近期错题{" "}
                    {topic.recent_wrong_count} 次
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {Math.round(topic.mastery_score)}
                  <span className="text-[10px]"> 分</span>
                </span>
              </>
            );
            return (
              <li key={`${topic.knowledge_point_id}-${topic.name}-${index}`}>
                {linkable ? (
                  <Link
                    href={buildPracticeHref({
                      subjectId: topic.subject_id ?? undefined,
                      mode: "random",
                      knowledgePointId: topic.knowledge_point_id,
                      includeDescendants: true,
                    })}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-1 py-2 text-xs transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-1 py-2 text-xs">
                    {content}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export function ReviewRiskPanel({
  risk,
  loading,
}: {
  risk: DashboardReviewRiskV2 | null;
  loading: boolean;
}) {
  const items = [
    {
      label: "高频遗忘",
      value: risk?.high_forget_count ?? 0,
      icon: RotateCcw,
      tone: "text-warning-foreground",
    },
    {
      label: "长期未掌握",
      value: risk?.stuck_questions ?? 0,
      icon: Clock3,
      tone: "text-destructive",
    },
    {
      label: "疑似假掌握",
      value: risk?.pseudo_mastered_count ?? 0,
      icon: CircleAlert,
      tone: "text-warning-foreground",
    },
  ];
  return (
    <Panel
      title="复习风险"
      description="基于间隔重复与错题掌握度"
      action={
        <Link
          href="/mistakes"
          className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          去错题本 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      {loading ? (
        <div className="h-28 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-2">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-xl border border-border bg-secondary/35 px-3 py-3"
                >
                  <Icon
                    className={`h-4 w-4 ${item.tone}`}
                    aria-hidden="true"
                  />
                  <dd className="mt-2 text-lg font-semibold tabular-nums text-foreground">
                    {item.value}
                  </dd>
                  <dt className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                    {item.label}
                  </dt>
                </div>
              );
            })}
          </dl>
          {risk?.top_topics?.length ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {risk.top_topics.slice(0, 4).map((topic) => (
                <span
                  key={topic.topic}
                  className="rounded-full border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground"
                >
                  {topic.topic} · {topic.count}
                </span>
              ))}
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}

export function RecentActivityPanel({
  records,
  loading,
}: {
  records: PracticeRecordItem[];
  loading: boolean;
}) {
  return (
    <Panel title="最近练习" description="最近答过的题">
      {loading ? (
        <div className="h-28 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      ) : records.length === 0 ? (
        <EmptyHint>
          <span className="inline-flex flex-col items-center gap-2">
            <BookOpen className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            还没有练习记录
            <Link
              href="/practice"
              className="text-primary underline underline-offset-4"
            >
              开始第一次练习
            </Link>
          </span>
        </EmptyHint>
      ) : (
        <ul className="divide-y divide-border">
          {records.slice(0, 5).map((record) => (
            <li
              key={record.id}
              className="flex min-h-11 items-center justify-between gap-3 py-2 text-xs"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    record.is_correct ? "bg-success" : "bg-destructive"
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate text-foreground">
                  {record.subject_name || record.subject_code || "题目"}{" "}
                  <span className="text-muted-foreground">
                    · {record.is_correct ? "答对" : "答错"}
                  </span>
                </span>
              </span>
              <time
                className="shrink-0 text-[11px] text-muted-foreground"
                dateTime={record.answered_at}
              >
                {formatChinaDateTime(record.answered_at, {
                  month: "2-digit",
                  day: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function RecentMistakesPanel({
  mistakes,
  loading,
}: {
  mistakes: WrongQuestionItem[];
  loading: boolean;
}) {
  return (
    <Panel
      title="最近错题"
      description="从错题本继续巩固"
      action={
        <Link
          href="/mistakes"
          className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          全部错题 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      {loading ? (
        <div className="h-28 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      ) : mistakes.length === 0 ? (
        <EmptyHint>还没有错题，保持这个状态。</EmptyHint>
      ) : (
        <ul className="divide-y divide-border">
          {mistakes.slice(0, 4).map((item) => {
            const status = masteryStatus(item);
            return (
              <li key={item.id} className="py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="line-clamp-2 min-w-0 text-xs leading-5 text-foreground">
                    {wrongQuestionExcerpt(item.content, 70)}
                  </p>
                  <StatusBadge tone={masteryTone(status)} variant="compact">
                    {masteryStatusLabel(status)}
                  </StatusBadge>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {item.subject_name || "未分科"} · 错 {item.wrong_count} 次
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export function NewLearnerOnboarding() {
  return (
    <section className="rounded-[18px] border border-border bg-card p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-accent text-primary">
          <Flame className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-foreground">
            开始你的第一次练习
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-6 text-muted-foreground">
            选择科目与模式，完成一组题后这里会生成学习趋势、薄弱知识点和复习提醒。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/practice"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              开始刷题
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/questions"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              浏览题库
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}