"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, BookOpenCheck, CircleAlert,
  Clock3, ListOrdered, RotateCcw, Shuffle,
} from "lucide-react";
import type {
  DashboardReviewRiskV2,
  DashboardSubjectAnalysisV2,
  PracticeRecordItem,
  WeakTopicItem,
  WrongQuestionItem,
} from "@/lib/api/learner-types";
import { formatDurationLabel, ratioPercent } from "@/lib/learner/dashboard";
import {
  masteryStatus,
  masteryStatusLabel,
  masteryTone,
  wrongQuestionExcerpt,
} from "@/lib/learner/mistakes";
import { buildPracticeHref } from "@/lib/learner/practice";
import { StatusBadge } from "@/components/status-badge";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { LearnerSection } from "../ui/learner-ui";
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
        <p className={styles.panelNote}>学科表现加载失败</p>
      ) : items.length === 0 ? (
        <p className={styles.panelNote}>完成练习后，可在这里对比各科题量和正确率。</p>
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
                    <AnimatedNumber value={item.total_questions} format={{ maximumFractionDigits: 0 }} />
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
                      <strong className="min-w-12 font-semibold"><AnimatedNumber value={accuracy} suffix="%" format={{ maximumFractionDigits: 1 }} /></strong>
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
        <p className={styles.panelNote}>薄弱点加载失败</p>
      ) : topics.length === 0 ? (
        <p className={styles.panelNote}>近 30 天暂无薄弱点记录。继续练习后，系统会根据答题情况更新。</p>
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
                      {topic.subject_name ? `${topic.subject_name} · ` : ""}错{" "}
                      <AnimatedNumber value={topic.recent_wrong_count} format={{ maximumFractionDigits: 0 }} /> 次
                    </span>
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                  <strong className="text-base font-medium text-foreground"><AnimatedNumber value={Math.round(topic.mastery_score)} format={{ maximumFractionDigits: 0 }} /></strong>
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
        <p className={styles.panelNote}>复习风险加载失败</p>
      ) : items.every((item) => item.value === 0) && !risk.top_topics?.length ? (
        <p className={styles.panelNote}>目前没有需要重点回顾的错题。</p>
      ) : (
        <>
          <dl className="grid grid-cols-3 divide-x divide-border/60">
            {items.map((item, index) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className={index === 0 ? "pr-2" : "pl-2 sm:pl-3"}>
                  <Icon className={`h-3.5 w-3.5 ${item.tone}`} aria-hidden="true" />
                  <dd className="mt-2 text-[22px] font-medium leading-7 tabular-nums text-foreground">
                    <AnimatedNumber value={item.value} format={{ maximumFractionDigits: 0 }} />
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
                  <span className="shrink-0 tabular-nums"><AnimatedNumber value={topic.count} format={{ maximumFractionDigits: 0 }} /></span>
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
  const [selectedTab, setSelectedTab] = useState<"mistakes" | "records" | null>(null);
  const showMistakes = selectedTab ? selectedTab === "mistakes" : mistakes?.length !== 0 || !records?.length;
  return (
    <LearnerSection
      title={
        <span role="group" aria-label="学习记录" className={styles.historyTabs}>
          <button type="button" aria-pressed={showMistakes} onClick={() => setSelectedTab("mistakes")}>
            最近错题
          </button>
          <button type="button" aria-pressed={!showMistakes} onClick={() => setSelectedTab("records")}>
            练习回顾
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
  if (!records) return <p className={styles.panelNote}>练习记录加载失败</p>;
  if (!records.length) return <p className={styles.panelNote}>提交练习后，这里会显示最近的答题记录。</p>;
  const recent = records.slice(0, 30);
  const subjects = new Map<number, {
    name: string;
    count: number;
    correct: number;
    duration: number;
    timedCount: number;
    wrongIds: Set<number>;
  }>();
  for (const record of recent) {
    const subject = subjects.get(record.subject_id) ?? {
      name: record.subject_name || "未分类科目",
      count: 0,
      correct: 0,
      duration: 0,
      timedCount: 0,
      wrongIds: new Set<number>(),
    };
    subject.count += 1;
    subject.correct += Number(record.is_correct);
    if (record.used_time != null && Number.isFinite(record.used_time) && record.used_time >= 0) {
      subject.duration += record.used_time;
      subject.timedCount += 1;
    }
    if (!record.is_correct && record.question_id > 0) subject.wrongIds.add(record.question_id);
    subjects.set(record.subject_id, subject);
  }
  const correct = recent.filter((record) => record.is_correct).length;

  return (
    <div>
      <p className={styles.reviewScope}>最近 <AnimatedNumber value={recent.length} format={{ maximumFractionDigits: 0 }} /> 次答题</p>
      <dl className={styles.reviewSummary}>
        <div><dt>正确率</dt><dd><AnimatedNumber value={correct / recent.length * 100} suffix="%" format={{ maximumFractionDigits: 1 }} /></dd></div>
        <div><dt>答对</dt><dd><AnimatedNumber value={correct} format={{ maximumFractionDigits: 0 }} /><span>次</span></dd></div>
        <div><dt>答错</dt><dd><AnimatedNumber value={recent.length - correct} format={{ maximumFractionDigits: 0 }} /><span>次</span></dd></div>
      </dl>
      <ul className={styles.reviewSubjects}>
        {Array.from(subjects, ([subjectId, subject]) => (
          <li key={subjectId}>
            <div className={styles.reviewSubjectCopy}>
              <strong>{subject.name}</strong>
              <p><AnimatedNumber value={subject.count} format={{ maximumFractionDigits: 0 }} /> 次答题 · 正确率 <AnimatedNumber value={subject.correct / subject.count * 100} suffix="%" format={{ maximumFractionDigits: 1 }} /></p>
              <p>
                {subject.timedCount > 0 ? <>
                  已记录用时 {formatDurationLabel(subject.duration)}
                  {subject.timedCount < subject.count && <span>（<AnimatedNumber value={subject.timedCount} format={{ maximumFractionDigits: 0 }} /> 次有记录）</span>}
                </> : "暂无用时记录"}
              </p>
            </div>
            {subject.wrongIds.size > 0 ? (
              <PanelLink href={buildPracticeHref({
                subjectId,
                mode: "random",
                questionIds: Array.from(subject.wrongIds),
                count: subject.wrongIds.size,
                autostart: true,
                returnTo: "/dashboard",
              })}>重练 <AnimatedNumber value={subject.wrongIds.size} format={{ maximumFractionDigits: 0 }} /> 道错题</PanelLink>
            ) : (
              <PanelLink href={buildPracticeHref({ subjectId })}>继续练习</PanelLink>
            )}
          </li>
        ))}
      </ul>
    </div>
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
  if (!mistakes) return <p className={styles.panelNote}>错题加载失败</p>;
  if (mistakes.length === 0) {
    return <p className={styles.panelNote}>还没有错题。答错的题目会自动收录到错题本。</p>;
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
              {item.subject_name ? `${item.subject_name} · ` : ""}错{" "}
              <AnimatedNumber value={item.wrong_count} format={{ maximumFractionDigits: 0 }} /> 次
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
      <p className={styles.panelNote}>完成第一组练习后，工作台会显示做题量、正确率和学习趋势。</p>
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
