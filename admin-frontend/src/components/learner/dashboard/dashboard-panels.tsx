"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, BookOpen, BookOpenCheck, CircleAlert,
  Clock3, ListOrdered, RotateCcw, Shuffle,
} from "lucide-react";
import type {
  DashboardReviewRiskV2,
  DashboardSubjectAnalysisV2,
  PracticeRecordItem,
  WeakTopicItem,
  WrongQuestionItem,
} from "@/lib/api/learner-types";
import { formatCount, formatDurationLabel, formatPercent, ratioPercent } from "@/lib/learner/dashboard";
import {
  masteryStatus,
  masteryStatusLabel,
  masteryTone,
  wrongQuestionExcerpt,
} from "@/lib/learner/mistakes";
import { buildPracticeHref } from "@/lib/learner/practice";
import { formatChinaDateTime } from "@/lib/time";
import { StatusBadge } from "@/components/status-badge";
import { LearnerEmpty, LearnerLinkButton, LearnerSection } from "../ui/learner-ui";
import styles from "./dashboard.module.css";

function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      prefetch={false}
      href={href}
      className="inline-flex min-h-9 items-center gap-1 rounded text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      <ArrowRight className="h-3 w-3" aria-hidden="true" />
    </Link>
  );
}

export function SubjectPanel({
  subjects,
  loading,
}: {
  subjects?: DashboardSubjectAnalysisV2;
  loading: boolean;
}) {
  const items = subjects?.items ?? [];
  return (
    <LearnerSection
      title="学科表现"
      action={<PanelLink href="/practice">去练习</PanelLink>}
    >
      {loading ? (
        <div className="h-32 animate-pulse rounded-lg bg-secondary/60 motion-reduce:animate-none" />
      ) : !subjects ? (
        <LearnerEmpty title="学科表现加载失败" />
      ) : items.length === 0 ? (
        <LearnerEmpty title="还没有分科数据" description="完成练习后自动汇总。" />
      ) : (
        <table className={styles.subjects}>
          <thead>
            <tr>
              <th scope="col">科目</th>
              <th scope="col">累计题量<span className={styles.shortDuration}>学习用时</span></th>
              <th scope="col" className={styles.duration}>学习用时</th>
              <th scope="col">正确率</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const weakest = subjects.weakest?.subject_id === item.subject_id;
              const accuracy = ratioPercent(item.accuracy);
              const duration = item.total_duration_sec > 0 ? formatDurationLabel(item.total_duration_sec) : "—";
              return (
                <tr key={item.subject_id}>
                  <th scope="row">
                    <Link prefetch={false} href={buildPracticeHref({ subjectId: item.subject_id })}>
                      {item.subject_name || item.label || "未命名科目"}
                      <ArrowUpRight size={14} aria-hidden />
                    </Link>
                    {weakest && <span className={styles.weakest}>最需加强</span>}
                  </th>
                  <td>
                    {formatCount(item.total_questions)}
                    <span className={styles.shortDuration}>{duration}</span>
                  </td>
                  <td className={styles.duration}>{duration}</td>
                  <td>
                    <span className="flex items-center justify-end gap-3">
                      <span className={styles.meter} aria-hidden>
                        <span
                          className={weakest ? "bg-[#d58c43]" : "bg-[#388a88]"}
                          style={{ width: accuracy + "%" }}
                        />
                      </span>
                      <strong className="min-w-12 font-semibold">{formatPercent(accuracy)}</strong>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </LearnerSection>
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
    <LearnerSection
      title={<>薄弱知识点 <span className="ml-2 text-xs font-normal text-muted-foreground">近 30 天</span></>}
      action={<PanelLink href="/practice?mode=smart">智能练习</PanelLink>}
    >
      {loading ? (
        <div className="h-40 animate-pulse rounded-lg bg-secondary/60 motion-reduce:animate-none" />
      ) : error ? (
        <LearnerEmpty title="薄弱点加载失败" description="稍后重试。" />
      ) : topics.length === 0 ? (
        <LearnerEmpty title="暂无薄弱知识点" description="积累更多练习后，这里会列出优先补强的知识点。" />
      ) : (
        <ul className="divide-y divide-border/60">
          {topics.slice(0, 5).map((topic, index) => {
            const linkable = topic.subject_id != null && topic.knowledge_point_id > 0;
            const content = (
              <>
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="w-6 shrink-0 font-display text-xl text-[#597e87] italic">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {topic.name}
                    </span>
                    <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
                      {[topic.subject_name, `错 ${topic.recent_wrong_count} 次`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                  <strong className="text-base font-medium text-foreground">{Math.round(topic.mastery_score)}</strong>
                  <span className="ml-0.5 text-[10px]">分</span>
                </span>
              </>
            );
            return (
              <li key={`${topic.knowledge_point_id}-${topic.name}-${index}`}>
                {linkable ? (
                  <Link
      prefetch={false}
                    href={buildPracticeHref({
                      subjectId: topic.subject_id ?? undefined,
                      mode: "random",
                      knowledgePointId: topic.knowledge_point_id,
                      knowledgePointName: topic.name,
                      includeDescendants: true,
                    })}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-lg py-2 transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="flex min-h-11 items-center justify-between gap-3 py-2">
                    {content}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </LearnerSection>
  );
}

export function ReviewRiskPanel({
  risk,
  loading,
}: {
  risk?: DashboardReviewRiskV2;
  loading: boolean;
}) {
  const items = [
    { label: "高频遗忘", value: risk?.high_forget_count ?? 0, icon: RotateCcw, tone: "text-warning-foreground" },
    { label: "长期未掌握", value: risk?.stuck_questions ?? 0, icon: Clock3, tone: "text-destructive" },
    { label: "疑似假掌握", value: risk?.pseudo_mastered_count ?? 0, icon: CircleAlert, tone: "text-warning-foreground" },
  ];
  return (
    <LearnerSection
      title="复习风险"
      action={<PanelLink href="/mistakes">去错题本</PanelLink>}
    >
      {loading ? (
        <div className="h-28 animate-pulse rounded-lg bg-secondary/60 motion-reduce:animate-none" />
      ) : !risk ? (
        <LearnerEmpty title="复习风险加载失败" />
      ) : (
        <>
          <dl className="grid grid-cols-3 divide-x divide-border/60">
            {items.map((item, index) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className={index === 0 ? "pr-2" : "pl-2 sm:pl-3"}>
                  <Icon className={`h-3.5 w-3.5 ${item.tone}`} aria-hidden="true" />
                  <dd className="mt-2 text-[22px] font-medium leading-7 tabular-nums text-foreground">
                    {item.value}
                  </dd>
                  <dt className="mt-0.5 text-xs leading-4 text-muted-foreground">{item.label}</dt>
                </div>
              );
            })}
          </dl>
          {risk?.top_topics?.length ? (
            <ul className="mt-4 space-y-1 border-t border-border/60 pt-3">
              {risk.top_topics.slice(0, 4).map((topic) => (
                <li key={topic.topic} className="flex items-center justify-between gap-3 text-[13px] leading-7 text-muted-foreground">
                  <span className="truncate">{topic.topic}</span>
                  <span className="shrink-0 tabular-nums">{topic.count}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </LearnerSection>
  );
}

export function PracticeHistory({
  records,
  recordsLoading,
  mistakes,
  mistakesLoading,
}: {
  records?: PracticeRecordItem[];
  recordsLoading: boolean;
  mistakes?: WrongQuestionItem[];
  mistakesLoading: boolean;
}) {
  const [showMistakes, setShowMistakes] = useState(true);
  return (
    <LearnerSection
      title={
        <span role="group" aria-label="学习记录" className={styles.historyTabs}>
          <button type="button" aria-pressed={showMistakes} onClick={() => setShowMistakes(true)}>
            最近错题
          </button>
          <button type="button" aria-pressed={!showMistakes} onClick={() => setShowMistakes(false)}>
            最近练习
          </button>
        </span>
      }
      action={showMistakes
        ? <PanelLink href="/mistakes">全部错题</PanelLink>
        : <PanelLink href="/practice">继续练习</PanelLink>}
    >
      {showMistakes
        ? <RecentMistakesPanel mistakes={mistakes} loading={mistakesLoading} />
        : <RecentActivityPanel records={records} loading={recordsLoading} />}
    </LearnerSection>
  );
}

function RecentActivityPanel({ records, loading }: { records?: PracticeRecordItem[]; loading: boolean }) {
  if (loading) {
    return <div className="h-28 animate-pulse bg-secondary/60 motion-reduce:animate-none" />;
  }
  if (!records) return <LearnerEmpty title="练习记录加载失败" />;
  if (records.length === 0) {
    return (
      <LearnerEmpty
        icon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
        title="还没有练习记录"
        action={
          <LearnerLinkButton prefetch={false} href="/practice" variant="secondary" size="sm">
            开始第一次练习
          </LearnerLinkButton>
        }
      />
    );
  }
  return (
    <ul className="divide-y divide-border/60">
      {records.slice(0, 5).map((record) => (
        <li key={record.id} className="flex min-h-14 items-center justify-between gap-3 py-2 text-[13px]">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${record.is_correct ? "bg-success" : "bg-destructive"}`}
              aria-hidden="true"
            />
            <span className="truncate text-foreground">
              {record.subject_name || "题目"}
              <span className="text-muted-foreground"> · {record.is_correct ? "答对" : "答错"}</span>
            </span>
          </span>
          <time className="shrink-0 tabular-nums text-xs text-muted-foreground" dateTime={record.answered_at}>
            {formatChinaDateTime(record.answered_at, {
              year: undefined,
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </li>
      ))}
    </ul>
  );
}

function RecentMistakesPanel({
  mistakes,
  loading,
}: {
  mistakes?: WrongQuestionItem[];
  loading: boolean;
}) {
  if (loading) {
    return <div className="h-28 animate-pulse bg-secondary/60 motion-reduce:animate-none" />;
  }
  if (!mistakes) return <LearnerEmpty title="错题加载失败" />;
  if (mistakes.length === 0) {
    return <LearnerEmpty title="还没有错题" />;
  }
  return (
    <ul className="divide-y divide-border/60">
      {mistakes.slice(0, 4).map((item) => {
        const status = masteryStatus(item);
        return (
          <li key={item.id} className="py-2.5">
            <div className="flex items-start justify-between gap-3">
              <p className="line-clamp-2 min-w-0 text-sm leading-5 text-foreground">
                {wrongQuestionExcerpt(item.content, 70)}
              </p>
              <StatusBadge tone={masteryTone(status)} variant="compact">
                {masteryStatusLabel(status)}
              </StatusBadge>
            </div>
            <p className="mt-1 text-xs leading-4 text-muted-foreground">
              {[item.subject_name, `错 ${item.wrong_count} 次`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function NewLearnerOnboarding() {
  const modes = [
    { title: "随机练习", icon: Shuffle, mode: "random", description: "从所选科目随机抽题" },
    { title: "顺序推进", icon: ListOrdered, mode: "sequential", description: "按推荐章节逐步练习" },
    { title: "智能练习", icon: BookOpenCheck, mode: "smart", description: "根据掌握情况安排题目" },
  ] as const;

  return (
    <section className={styles.onboarding}>
      <h2 className="font-semibold">选择练习方式</h2>
      <div className="mt-4 divide-y divide-border border-y border-border">
        {modes.map(({ title, icon: Icon, mode, description }) => (
          <Link
      prefetch={false}
            key={mode}
            href={buildPracticeHref({ mode })}
            className="group flex items-center gap-4 py-5 transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon size={20} className="shrink-0 text-primary" aria-hidden />
            <span className="flex-1 font-medium sm:flex sm:items-center sm:gap-10">
              {title}
              <span className="mt-1 block text-sm font-normal text-muted-foreground sm:mt-0">{description}</span>
            </span>
            <ArrowRight size={16} className="text-primary motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden />
          </Link>
        ))}
      </div>
    </section>
  );
}
