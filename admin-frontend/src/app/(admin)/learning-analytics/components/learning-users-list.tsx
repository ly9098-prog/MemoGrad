"use client";

import Link from "next/link";
import { ArrowUpRight, BookOpenCheck, RotateCcw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { LearningUser, PaginatedResponse } from "@/lib/api/types";
import {
  formatDuration,
  formatLearningTimestamp,
  formatPercent,
  learningClientLabel,
} from "@/lib/learning-analytics";
import { cn } from "@/lib/utils";
import styles from "../learning-analytics.module.css";

function UserAvatar({ user }: { user: LearningUser }) {
  return (
    <span aria-hidden="true" className={styles.avatar}>
      {(user.nickname || "用").trim().charAt(0)}
    </span>
  );
}

function StatusText({ banned }: { banned: boolean }) {
  return (
    <span className={styles.statusInline} data-banned={banned}>
      {banned ? "已封禁" : "正常"}
    </span>
  );
}

function UserDetailLink({
  userId,
  compact = false,
}: {
  userId: number;
  compact?: boolean;
}) {
  return (
    <Link
      href={`/learning-analytics/users/${userId}`}
      aria-label={`查看用户 ${userId} 的学情`}
      className={cn(
        buttonVariants({ variant: "ghost", size: "sm" }),
        compact ? "h-8 w-8 p-0" : "h-8 gap-1 text-xs",
      )}
    >
      {compact ? (
        <ArrowUpRight className="h-4 w-4" />
      ) : (
        <>
          查看学情 <ArrowUpRight className="h-3.5 w-3.5" />
        </>
      )}
    </Link>
  );
}

function MobileUserRow({ user }: { user: LearningUser }) {
  return (
    <li className={styles.mobileRow}>
      <div className={styles.mobileTopline}>
        <UserAvatar user={user} />
        <div>
          <div className={styles.mobileNameLine}>
            <Link href={`/learning-analytics/users/${user.user_id}`} className={styles.userName}>
              {user.nickname || "未设置昵称"}
            </Link>
            <StatusText banned={user.is_banned} />
          </div>
          <p className={styles.userMeta}>
            #{user.user_id} · {learningClientLabel(user.last_active_client)} · {user.active_days} 个活跃日
          </p>
        </div>
        <UserDetailLink userId={user.user_id} compact />
      </div>
      <dl className={styles.mobileMetrics}>
        <div className={styles.mobileMetric}>
          <dt>答题量</dt>
          <dd>
            {user.practice_count} 次 / {user.unique_question_count} 题
          </dd>
        </div>
        <div className={styles.mobileMetric}>
          <dt>正确率</dt>
          <dd>
            {formatPercent(user.accuracy)} · {user.correct_count}/{user.practice_count}
          </dd>
        </div>
        <div className={styles.mobileMetric}>
          <dt>当前错题 / 待复习</dt>
          <dd>
            {user.current_unmastered_wrong_count} / {user.current_due_review_count}
          </dd>
        </div>
        <div className={styles.mobileMetric}>
          <dt>有效耗时</dt>
          <dd>{formatDuration(user.valid_duration_sec)}</dd>
        </div>
        <div className={`${styles.mobileMetric} col-span-2`}>
          <dt>最近答题</dt>
          <dd>{formatLearningTimestamp(user.recent_answered_at)}</dd>
        </div>
      </dl>
    </li>
  );
}

function DesktopUserRow({ user }: { user: LearningUser }) {
  return (
    <tr className={styles.userRow}>
      <td>
        <div className={styles.userIdentity}>
          <UserAvatar user={user} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/learning-analytics/users/${user.user_id}`}
                className={styles.userName}
              >
                {user.nickname || "未设置昵称"}
              </Link>
              <StatusText banned={user.is_banned} />
            </div>
            <p className={styles.userMeta}>
              #{user.user_id} · {learningClientLabel(user.last_active_client)} · {user.active_days} 个活跃日
            </p>
          </div>
        </div>
      </td>
      <td>
        <span className={styles.numberPair}>
          {user.practice_count.toLocaleString("zh-CN")}
          <span>/ {user.unique_question_count.toLocaleString("zh-CN")} 题</span>
        </span>
      </td>
      <td>
        <span className={styles.numberPair}>{formatPercent(user.accuracy)}</span>
        <p className={styles.secondaryText}>
          {user.correct_count} / {user.practice_count} 次
        </p>
      </td>
      <td>
        <span className={cn(styles.numberPair, user.current_unmastered_wrong_count && "text-destructive")}>
          {user.current_unmastered_wrong_count}
          <span>/ {user.current_due_review_count} 待复习</span>
        </span>
      </td>
      <td>
        <span className={styles.numberPair}>{formatDuration(user.valid_duration_sec)}</span>
        <p className={styles.secondaryText}>
          {user.valid_duration_samples} 个有效样本
        </p>
      </td>
      <td>
        <span className={styles.secondaryText}>
          {formatLearningTimestamp(user.recent_answered_at)}
        </span>
      </td>
      <td className="text-right">
        <UserDetailLink userId={user.user_id} />
      </td>
    </tr>
  );
}

export function LearningUsersSkeleton() {
  return (
    <div role="status" aria-label="正在加载学情用户" className={styles.loadingRows}>
      <span className="sr-only">正在加载学情用户</span>
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className={styles.loadingRow} aria-hidden="true">
          <span className={styles.loadingBlock} style={{ width: 36, height: 36, borderRadius: "50%" }} />
          <span className={styles.loadingBlock} style={{ width: 160 }} />
          <span
            className={styles.loadingBlock}
            style={{ width: 72, marginLeft: "auto" }}
          />
          <span
            className={styles.loadingBlock}
            style={{ width: 96 }}
          />
        </div>
      ))}
    </div>
  );
}

export function LearningUsersError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className={styles.errorState}>
      <BookOpenCheck className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
      <strong>学情用户加载失败</strong>
      <p>{message}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        重新加载
      </Button>
    </div>
  );
}

export function LearningUsersEmpty({
  hasFilters,
  onReset,
}: {
  hasFilters: boolean;
  onReset: () => void;
}) {
  return (
    <div className={styles.emptyState}>
      <div>
        <BookOpenCheck className="mx-auto mb-3 h-7 w-7 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">当前范围内没有匹配用户</p>
        <p className="mt-1">调整日期、账号状态、科目或关键词后再试。</p>
        {hasFilters ? (
          <Button className="mt-4" variant="secondary" size="sm" onClick={onReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            清除筛选
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function LearningUsersList({
  data,
  loading,
  error,
  hasFilters,
  onRetry,
  onReset,
}: {
  data?: PaginatedResponse<LearningUser>;
  loading: boolean;
  error: Error | null;
  hasFilters: boolean;
  onRetry: () => void;
  onReset: () => void;
}) {
  if (error) return <LearningUsersError message={error.message.slice(0, 200)} onRetry={onRetry} />;
  if (loading && !data) return <LearningUsersSkeleton />;
  if (!data?.items.length) return <LearningUsersEmpty hasFilters={hasFilters} onReset={onReset} />;

  return (
    <>
      <ul className={`${styles.mobileList} lg:hidden`} aria-label="学情用户列表">
        {data.items.map((user) => (
          <MobileUserRow key={user.user_id} user={user} />
        ))}
      </ul>
      <div
        className="hidden overflow-x-auto lg:block"
        role="region"
        aria-label="学情用户列表，可横向滚动"
        tabIndex={0}
      >
        <table className={styles.userTable}>
          <caption className="sr-only">
            普通用户学情概览。答题量显示提交次数和去重题数；当前错题与待复习表示账号当前状态。
          </caption>
          <thead>
            <tr>
              {["用户", "答题量（次 / 题）", "正确率", "当前错题 / 待复习", "有效耗时", "最近答题", "操作"].map(
                (column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {data.items.map((user) => (
              <DesktopUserRow key={user.user_id} user={user} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
