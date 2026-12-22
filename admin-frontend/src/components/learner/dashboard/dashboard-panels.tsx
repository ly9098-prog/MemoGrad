"use client";

import Link from "next/link";
import {
  ArrowRight, BookOpen, BookOpenCheck, BrainCircuit, ChartColumn, CircleAlert,
  Clock3, History, ListOrdered, NotebookTabs, RotateCcw, Shuffle, Target,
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
import {
  LearnerCard,
  LearnerCardHeader,
  LearnerEmpty,
  LearnerLinkButton,
} from "../ui/learner-ui";

function PanelCard({
  title,
  description,
  action,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <LearnerCard className="h-full">
      <LearnerCardHeader className="items-baseline" title={title} description={description} action={action} />
      <div className="mt-4">{children}</div>
    </LearnerCard>
  );
}

function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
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
    <PanelCard
      title={<><ChartColumn size={19} aria-hidden />学科表现</>}
      description="累计做题量与正确率"
      action={<PanelLink href="/practice">去练习</PanelLink>}
    >
      {loading ? (
        <div className="h-32 animate-pulse rounded-lg bg-secondary/60 motion-reduce:animate-none" />
      ) : !subjects ? (
        <LearnerEmpty title="学科表现加载失败" />
      ) : items.length === 0 ? (
        <LearnerEmpty title="还没有分科数据" description="完成练习后自动汇总。" />
      ) : (
        <ul className="space-y-5">
          {items.map((item) => {
            const weakest = subjects?.weakest?.subject_id === item.subject_id;
            const accuracy = ratioPercent(item.accuracy);
            return (
              <li key={item.subject_id}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="truncate font-medium text-foreground">
                      {item.subject_name || item.label || "未命名科目"}
                    </span>
                    {weakest ? (
                      <span className="shrink-0 text-[11px] text-warning-foreground">最需加强</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.total_questions} 题
                    <span className="mx-1.5 text-border">/</span>
                    <span className="font-medium text-foreground">{formatPercent(accuracy)}</span>
                  </span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-secondary">
                  <span
                    className={`block h-full rounded-full ${weakest ? "bg-[#e5a354]" : "bg-[#5796c8]"}`}
                    style={{ width: `${accuracy}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </PanelCard>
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
    <PanelCard
      title={<><Target size={19} aria-hidden />薄弱知识点</>}
      description="近 30 天掌握度较低的知识点"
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
                  <span className="w-4 shrink-0 text-xs font-semibold tabular-nums text-primary">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {topic.name}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                      {[topic.subject_name, `错 ${topic.recent_wrong_count} 次`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                  <strong className="font-medium text-foreground">{Math.round(topic.mastery_score)}</strong>
                  <span className="ml-0.5 text-[10px]">分</span>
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
    </PanelCard>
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
    <PanelCard
      title={<><BrainCircuit size={19} aria-hidden />复习风险</>}
      description="基于间隔重复与错题掌握度"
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
                <li key={topic.topic} className="flex items-center justify-between gap-3 text-xs leading-7 text-muted-foreground">
                  <span className="truncate">{topic.topic}</span>
                  <span className="shrink-0 tabular-nums">{topic.count}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </PanelCard>
  );
}

export function RecentActivityPanel({
  records,
  loading,
}: {
  records?: PracticeRecordItem[];
  loading: boolean;
}) {
  return (
    <PanelCard title={<><History size={19} aria-hidden />最近练习</>} action={<PanelLink href="/practice">继续练习</PanelLink>}>
      {loading ? (
        <div className="h-28 animate-pulse rounded-lg bg-secondary/60 motion-reduce:animate-none" />
      ) : !records ? (
        <LearnerEmpty title="练习记录加载失败" />
      ) : records.length === 0 ? (
        <LearnerEmpty
          icon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
          title="还没有练习记录"
          action={
            <LearnerLinkButton href="/practice" variant="secondary" size="sm">
              开始第一次练习
            </LearnerLinkButton>
          }
        />
      ) : (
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
              <time className="shrink-0 tabular-nums text-[11px] text-muted-foreground" dateTime={record.answered_at}>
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
      )}
    </PanelCard>
  );
}

export function RecentMistakesPanel({
  mistakes,
  loading,
}: {
  mistakes?: WrongQuestionItem[];
  loading: boolean;
}) {
  return (
    <PanelCard
      title={<><NotebookTabs size={19} aria-hidden />最近错题</>}
      action={<PanelLink href="/mistakes">全部错题</PanelLink>}
    >
      {loading ? (
        <div className="h-28 animate-pulse rounded-lg bg-secondary/60 motion-reduce:animate-none" />
      ) : !mistakes ? (
        <LearnerEmpty title="错题加载失败" />
      ) : mistakes.length === 0 ? (
        <LearnerEmpty title="还没有错题" description="保持这个状态。" />
      ) : (
        <ul className="divide-y divide-border/60">
          {mistakes.slice(0, 4).map((item) => {
            const status = masteryStatus(item);
            return (
              <li key={item.id} className="py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="line-clamp-2 min-w-0 text-[13px] leading-5 text-foreground">
                    {wrongQuestionExcerpt(item.content, 70)}
                  </p>
                  <StatusBadge tone={masteryTone(status)} variant="compact">
                    {masteryStatusLabel(status)}
                  </StatusBadge>
                </div>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  {[item.subject_name, `错 ${item.wrong_count} 次`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </PanelCard>
  );
}

export function NewLearnerOnboarding() {
  const modes = [
    { title: "随机练习", icon: Shuffle, mode: "random", description: "从所选科目随机抽题" },
    { title: "顺序推进", icon: ListOrdered, mode: "sequential", description: "按推荐章节逐步练习" },
    { title: "智能练习", icon: BookOpenCheck, mode: "smart", description: "根据掌握情况安排题目" },
  ] as const;

  return (
    <LearnerCard>
      <h2 className="font-semibold">选择练习方式</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {modes.map(({ title, icon: Icon, mode, description }) => (
          <Link
            key={mode}
            href={buildPracticeHref({ mode })}
            className="flex items-center gap-3 rounded-xl bg-secondary/60 p-4 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon size={20} className="shrink-0 text-primary" aria-hidden />
            <span className="flex-1 text-sm font-medium">
              {title}
              <span className="mt-1 block text-xs font-normal text-muted-foreground">{description}</span>
            </span>
            <ArrowRight size={16} className="text-primary" aria-hidden />
          </Link>
        ))}
      </div>
    </LearnerCard>
  );
}
