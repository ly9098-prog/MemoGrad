"use client";

import Link from "next/link";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Cpu,
  Database,
  FileClock,
  HardDrive,
  Network,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { ReactNode } from "react";
import type {
  AIStatsResponse,
  DashboardDailyPoint,
  DashboardOverview,
  DashboardQuestionStats,
  ReadyHealthResponse,
  TaskDiagnosticsResponse,
} from "@/lib/api/types";
import {
  computeQueueErrors,
  computeQueuePending,
  computeRedisStatus,
  computeTaskQueueStatus,
  numberValue,
} from "@/lib/dashboard-utils";
import { chinaDateString } from "@/lib/time";
import { springPressHandlers } from "@/components/motion/spring-press";
import { BodyPortal } from "@/components/ui/body-portal";
import { NumberFlowMotionScope } from "@/components/ui/animated-number";
import { DashboardTrendChart } from "./dashboard-trend-chart";
import { ActivitySkyline } from "./activity-skyline";
import { QuestionDistribution } from "./question-distribution";
import { DashboardAiOverview } from "./dashboard-ai-overview";
import { AnimatedDigits } from "./animated-digits";
import styles from "../dashboard-workspace.module.css";

type Period = "7d" | "30d";
type StatusTone = "ok" | "warning" | "error" | "muted";
type TodoTone = "default" | "attention" | "danger";

type QueryState<T> = {
  data?: T;
  isLoading: boolean;
  isError?: boolean;
};

export interface DashboardWorkbenchProps {
  dateLabel: string;
  manualRefreshing: boolean;
  refreshAll: (nowMs: number) => Promise<void>;
  period: Period;
  onPeriodChange: (period: Period) => void;
  overview: QueryState<DashboardOverview>;
  daily: QueryState<DashboardDailyPoint[]>;
  stats: QueryState<DashboardQuestionStats>;
  readyHealth: QueryState<ReadyHealthResponse>;
  aiStats: QueryState<AIStatsResponse>;
  taskDiagnostics: QueryState<TaskDiagnosticsResponse>;
  activity: QueryState<DashboardDailyPoint[]>;
  activityRange: { from: string; to: string };
  aiSettingsStats: QueryState<AIStatsResponse>;
  canReadAiSettings: boolean;
  canReadSystem: boolean;
  canReadImports: boolean;
  canReadAudit: boolean;
  reviewHref?: string;
  reviewHint: string;
  importsHint: string;
  auditHint: string;
}

function StatusPill({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return <span className={styles.statusBadge} data-tone={tone}>{children}</span>;
}

function MetricCell({
  label,
  value,
  hint,
  loading = false,
}: {
  label: string;
  value: string;
  hint: ReactNode;
  loading?: boolean;
}) {
  return (
    <div className={styles.metricCell}>
      <span className={styles.metricLabel}>{label}</span>
      {loading ? (
        <span className={styles.metricSkeleton} aria-label={`正在加载${label}`} />
      ) : (
        <strong className={styles.metricValue}><AnimatedDigits value={value} /></strong>
      )}
      <p className={styles.metricHint}>{hint}</p>
    </div>
  );
}

function TodoRow({
  icon,
  label,
  value,
  hint,
  href,
  tone = "default",
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  href?: string;
  tone?: TodoTone;
}) {
  const content = (
    <>
      <span className={styles.todoIcon}>{icon}</span>
      <span className={styles.todoCopy}>
        <strong>{label}</strong>
        <span>{hint}</span>
      </span>
      <span className={styles.todoValue}><AnimatedDigits value={value} /></span>
      {href ? <ChevronRight className={styles.todoChevron} size={16} /> : null}
    </>
  );

  return href ? (
    <Link prefetch={false} href={href} className={styles.todoRow} data-tone={tone}>{content}</Link>
  ) : (
    <div className={styles.todoRow} data-tone={tone}>{content}</div>
  );
}

function SystemRow({
  icon,
  label,
  status,
}: {
  icon: ReactNode;
  label: string;
  status: { tone: StatusTone; label: string };
}) {
  return (
    <div className={styles.systemRow}>
      <span className={styles.systemLabel}>
        {icon}
        <span>{label}</span>
      </span>
      <StatusPill tone={status.tone}>{status.label}</StatusPill>
    </div>
  );
}

export function renderDashboardWorkbench({
  dateLabel,
  manualRefreshing,
  refreshAll,
  period,
  onPeriodChange,
  overview,
  daily,
  stats,
  readyHealth,
  aiStats,
  taskDiagnostics,
  activity,
  activityRange,
  aiSettingsStats,
  canReadAiSettings,
  canReadSystem,
  canReadImports,
  canReadAudit,
  reviewHref,
  reviewHint,
  importsHint,
  auditHint,
}: DashboardWorkbenchProps) {
  const referenceTime = Date.parse(dateLabel);
  const periodStart = chinaDateString(period === "7d" ? -6 : -29, referenceTime);
  const points = daily.data?.length ? daily.data : activity.data?.filter((row) => row.date >= periodStart && row.date <= dateLabel);
  const today = points?.find((row) => row.date === dateLabel);
  const yesterdayDate = chinaDateString(-1, referenceTime);
  const yesterday = points?.find((row) => row.date === yesterdayDate);
  const answers = today?.practice_answers;
  const learners = today?.practice_users;
  const correct = today?.practice_correct;
  const loadingPractice = daily.isLoading && !today;
  const accuracy = answers && correct != null ? ((correct / answers) * 100).toFixed(1) + "%" : "--";
  const average = learners && answers != null ? (answers / learners).toFixed(1) : null;
  const accuracyHint = answers === 0 ? "今日暂无答题" : correct == null ? "按答题量计算" : `答对 ${numberValue(correct)} 题`;
  const queueTotals = taskDiagnostics.data?.redis.totals;
  const queuePending = computeQueuePending(queueTotals);
  const queueErrors = computeQueueErrors(queueTotals);
  const pendingReview = overview.data?.questions_pending_review;
  const pendingImports = overview.data?.imports_pending;
  const criticalAudit = overview.data?.audit_critical_today;
  const aiCallsToday = aiStats.data?.today_calls ?? 0;
  const aiHasCalls = aiStats.data?.daily_trends.some((day) => day.calls > 0);
  const aiMetrics = aiHasCalls ? aiStats.data : undefined;
  const redisConfigured = taskDiagnostics.data?.redis.configured === true;
  const redisStatus = canReadSystem
    ? computeRedisStatus(taskDiagnostics.isLoading, taskDiagnostics.data?.redis)
    : { tone: "muted" as const, label: "无权限" };
  const taskQueueStatus = canReadSystem
    ? computeTaskQueueStatus(taskDiagnostics.isLoading, taskDiagnostics.data?.redis, queuePending, queueErrors)
    : { tone: "muted" as const, label: "无权限" };
  const todoCount = [pendingReview, pendingImports, criticalAudit].filter((count) => count && count > 0).length;
  const todoStatus = overview.data
    ? todoCount > 0 ? `${todoCount} 类待办` : "暂无待办"
    : overview.isError ? "读取失败" : "等待数据";

  return (
    <NumberFlowMotionScope enabled={false}>
    <div className={styles.dashboard}>
      {manualRefreshing ? (
        <BodyPortal>
          <div className={styles.refreshToast} role="status" aria-live="polite" aria-label="正在刷新工作台数据">
            <span className={styles.refreshToastIcon}>
              <RefreshCw className="h-4 w-4 animate-spin" />
            </span>
            正在刷新运营数据
          </div>
        </BodyPortal>
      ) : null}

      <div className={styles.overviewSurface}>
        <header className={styles.header}>
          <h1>运营工作台</h1>
          <time className={styles.dateLabel} dateTime={dateLabel}>{dateLabel}<span>上海时间</span></time>
          <button
            type="button"
            onClick={() => { void refreshAll(Date.now()); }}
            disabled={manualRefreshing}
            className={styles.refreshButton}
            {...springPressHandlers()}
          >
            <RefreshCw className={`h-4 w-4 ${manualRefreshing ? "animate-spin" : ""}`} />
            <span>{manualRefreshing ? "刷新中" : "刷新"}</span>
          </button>
        </header>

        <NumberFlowMotionScope enabled>
        <section className={styles.metricGrid} aria-label="核心运营指标">
          <MetricCell
            label="累计用户数"
            value={numberValue(overview.data?.users_total)}
            hint={learners != null ? `今日刷题 ${numberValue(learners)} 人` : "累计注册用户"}
            loading={overview.isLoading}
          />
          <MetricCell
            label="今日答题量"
            value={numberValue(answers)}
            hint={average ? `人均 ${average} 题` : "按答题次数统计"}
            loading={loadingPractice}
          />
          <MetricCell
            label="今日正确率"
            value={accuracy}
            hint={accuracyHint}
            loading={loadingPractice}
          />
          <MetricCell
            label="今日新增用户"
            value={numberValue(today?.users_new ?? overview.data?.users_new_today)}
            hint={learners != null && yesterday?.practice_users != null
              ? `今日刷题 ${numberValue(learners)} 人 · 昨日 ${numberValue(yesterday.practice_users)} 人`
              : "今日注册"}
            loading={!today && overview.isLoading}
          />
        </section>
        </NumberFlowMotionScope>
      </div>

      <div className={styles.workspaceGrid}>
        <div className={styles.practiceColumn}>
          <DashboardTrendChart
            data={points}
            loading={daily.isLoading && !points}
            error={daily.isError}
            period={period}
            onPeriodChange={onPeriodChange}
          />
          <ActivitySkyline
            data={activity.data}
            today={today}
            loading={activity.isLoading}
            error={activity.isError}
            from={activityRange.from}
            to={activityRange.to}
          />
        </div>
        <div className={styles.operationsColumn}>
          <section
            className={styles.todoPanel}
            aria-labelledby="dashboard-todo-title"
          >
            <div className={styles.panelHeader}>
              <h2 id="dashboard-todo-title">运营待办</h2>
              <span className={styles.miniCount}>{todoStatus}</span>
            </div>
            <div className={styles.todoList}>
              <TodoRow
                icon={<ShieldCheck size={16} />}
                label="待审核题目"
                value={numberValue(pendingReview)}
                hint={overview.isError ? "队列计数暂不可用" : reviewHint}
                href={reviewHref}
                tone={(pendingReview ?? 0) > 0 ? "attention" : "default"}
              />
              {pendingImports != null && pendingImports > 0 && (
                <TodoRow
                  icon={<FileClock size={16} />}
                  label="待处理导入"
                  value={numberValue(pendingImports)}
                  hint={overview.isError ? "队列计数暂不可用" : importsHint}
                  href={canReadImports ? "/imports/review" : undefined}
                  tone="attention"
                />
              )}
              <TodoRow
                icon={<ShieldAlert size={16} />}
                label="今日关键审计"
                value={numberValue(criticalAudit)}
                hint={overview.isError ? "队列计数暂不可用" : auditHint}
                href={canReadAudit ? "/audit-logs" : undefined}
                tone={(criticalAudit ?? 0) > 0 ? "danger" : "default"}
              />
            </div>
          </section>
          <QuestionDistribution data={stats.data} loading={stats.isLoading} error={stats.isError} />
        </div>
      </div>

      {canReadAiSettings ? (
        <section className={styles.aiSection} aria-labelledby="dashboard-ai-title">
          <header className={styles.operationsHeader}>
            <div>
              <h2 id="dashboard-ai-title">AI 解析总览</h2>
              <p>调用、质量与本月用量</p>
            </div>
            <Link prefetch={false} href="/ai-settings?tab=models" className={styles.sectionLink}>
              管理模型<ChevronRight size={16} aria-hidden="true" />
            </Link>
          </header>
          <DashboardAiOverview data={aiSettingsStats.data} loading={aiSettingsStats.isLoading} error={aiSettingsStats.isError} />
        </section>
      ) : null}

      <section className={styles.operationsSection} aria-labelledby="dashboard-operations-title">
        <header className={styles.operationsHeader}>
          <div>
            <h2 id="dashboard-operations-title">系统运行</h2>
            <p>{canReadAiSettings ? "异步任务与核心服务" : "AI 用量、异步任务与核心服务"}</p>
          </div>
          {canReadSystem ? (
            <Link prefetch={false} href="/system/tasks" className={styles.sectionLink}>
              任务中心
              <ChevronRight size={16} />
            </Link>
          ) : null}
        </header>

        <div className={styles.systemPanel}>
          <div className={styles.systemMetrics} data-single={canReadAiSettings}>
            {!canReadAiSettings ? <div className={styles.systemGroup}>
              <div className={styles.systemGroupTitle}>
                <Cpu size={16} />
                AI 运行 · 近 7 天
                {aiStats.data ? (
                  <span>今日 <AnimatedDigits value={numberValue(aiCallsToday)} /> 次</span>
                ) : null}
              </div>
              {aiMetrics ? (
                <div className={styles.systemGroupValues}>
                  <div className={styles.systemGroupValue}>
                    <strong><AnimatedDigits value={`${aiMetrics.success_rate.toFixed(1)}%`} /></strong>
                    <span>成功率</span>
                  </div>
                  <div className={styles.systemGroupValue}>
                    <strong><AnimatedDigits value={`${(aiMetrics.avg_latency_ms / 1000).toFixed(1)}s`} /></strong>
                    <span>平均响应</span>
                  </div>
                  <div className={styles.systemGroupValue}>
                    <strong>
                      <AnimatedDigits
                        value={aiMetrics.total_tokens >= 1000
                          ? `${(aiMetrics.total_tokens / 1000).toFixed(1)}k`
                          : aiMetrics.total_tokens}
                      />
                    </strong>
                    <span>7 日 Token</span>
                  </div>
                </div>
              ) : aiStats.data ? (
                <div className={styles.systemEmptyState}>
                  <span>近 7 天暂无调用</span>
                  <small>成功率与平均响应暂不适用</small>
                </div>
              ) : (
                <div className={styles.systemMessage}>
                  <AlertTriangle size={16} />
                  {aiStats.isLoading
                    ? "正在读取 AI 指标"
                    : aiStats.isError
                      ? "AI 指标请求失败"
                      : "AI 运行指标暂不可用"}
                </div>
              )}
            </div> : null}

            <div className={styles.systemGroup}>
              <div className={styles.systemGroupTitle}>
                <Clock3 size={16} />
                异步任务
              </div>
              {!canReadSystem ? (
                <div className={styles.systemMessage}>
                  <AlertTriangle size={16} />
                  需要系统读取权限
                </div>
              ) : taskDiagnostics.data && redisConfigured ? (
                <div className={styles.systemGroupValues}>
                  <div className={styles.systemGroupValue}>
                    <strong><AnimatedDigits value={queueTotals?.ready ?? 0} format={{ maximumFractionDigits: 0 }} /></strong>
                    <span>等待</span>
                  </div>
                  <div className={styles.systemGroupValue}>
                    <strong><AnimatedDigits value={queueTotals?.processing ?? 0} format={{ maximumFractionDigits: 0 }} /></strong>
                    <span>处理中</span>
                  </div>
                  <div className={styles.systemGroupValue}>
                    <strong><AnimatedDigits value={queueErrors} format={{ maximumFractionDigits: 0 }} /></strong>
                    <span>异常</span>
                  </div>
                </div>
              ) : (
                <div className={styles.systemMessage}>
                  <HardDrive size={16} />
                  {taskDiagnostics.data && !redisConfigured ? "Redis 未配置" : "队列指标暂不可用"}
                </div>
              )}
            </div>
          </div>

          <div className={styles.systemRows}>
            <SystemRow
              icon={<Server size={16} />}
              label="工作台 API"
              status={
                overview.isError
                  ? { tone: "error", label: "异常" }
                  : overview.isLoading
                    ? { tone: "muted", label: "检测中" }
                    : { tone: "ok", label: "正常" }
              }
            />
            <SystemRow
              icon={<Database size={16} />}
              label="数据库"
              status={
                readyHealth.data?.db === "ok"
                  ? { tone: "ok", label: "正常" }
                  : readyHealth.isLoading
                    ? { tone: "muted", label: "检测中" }
                    : { tone: "error", label: "异常" }
              }
            />
            <SystemRow
              icon={<HardDrive size={16} />}
              label="Redis"
              status={redisStatus}
            />
            <SystemRow
              icon={<Network size={16} />}
              label="任务队列"
              status={taskQueueStatus}
            />
            <SystemRow
              icon={<BrainCircuit size={16} />}
              label="AI 统计接口"
              status={
                aiStats.data
                  ? { tone: "ok", label: "正常" }
                  : aiStats.isLoading
                    ? { tone: "muted", label: "检测中" }
                    : { tone: "warning", label: "异常" }
              }
            />
            <SystemRow
              icon={<CheckCircle2 size={16} />}
              label="系统就绪"
              status={
                readyHealth.data?.status === "ok"
                  ? { tone: "ok", label: "就绪" }
                  : readyHealth.isLoading
                    ? { tone: "muted", label: "检测中" }
                    : { tone: "warning", label: "降级" }
              }
            />
          </div>
        </div>
      </section>
    </div>
    </NumberFlowMotionScope>
  );
}
