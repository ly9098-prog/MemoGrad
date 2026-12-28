"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  DirectoryPagination,
  DirectorySearch,
  FilterChip,
} from "@/components/admin/directory-controls";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { apiRequest, toQuery } from "@/lib/api/client";
import { shouldRetryQuery } from "@/lib/api/errors";
import type {
  LearningSubjectOption,
  LearningUser,
  PaginatedResponse,
} from "@/lib/api/types";
import { useAuthStore } from "@/lib/auth/auth-store";
import {
  defaultLearningDateRange,
  formatDuration,
  learningDateRangeLabel,
  learningDatePresets,
  learningRangeQuery,
} from "@/lib/learning-analytics";
import { hasPermission } from "@/lib/permissions/permissions";
import { buildPagination } from "@/lib/app-user-utils";
import { cn } from "@/lib/utils";
import styles from "./learning-analytics.module.css";
import { LearningUsersList } from "./components/learning-users-list";

const PAGE_SIZE_OPTIONS = [10, 20, 50].map((size) => ({
  value: String(size),
  label: `${size} 条/页`,
}));

function PageMetric({
  label,
  value,
  hint,
  loading,
  featured = false,
  compact = false,
}: {
  label: string;
  value: string;
  hint: string;
  loading: boolean;
  featured?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={styles.metricCell} data-featured={featured}>
      <span className={styles.metricLabel}>{label}</span>
      {loading ? (
        <span className={styles.metricSkeleton} aria-label={`正在加载${label}`} />
      ) : (
        <strong className={styles.metricValue} data-compact={compact}>
          {value}
        </strong>
      )}
      <p className={styles.metricHint}>{hint}</p>
    </div>
  );
}

export default function LearningAnalyticsPage() {
  const defaultRange = useMemo(() => defaultLearningDateRange(), []);
  const datePresets = useMemo(() => learningDatePresets(), []);
  const [range, setRange] = useState(defaultRange);
  const [keyword, setKeyword] = useState("");
  const [committedKeyword, setCommittedKeyword] = useState("");
  const [banned, setBanned] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const permissions = useAuthStore((state) => state.permissions);
  const canReadLearning = hasPermission(permissions, "learning:read");

  useEffect(() => {
    const timer = setTimeout(() => {
      setCommittedKeyword(keyword.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [keyword]);

  const params = {
    page,
    page_size: pageSize,
    keyword: committedKeyword || undefined,
    is_banned: banned === "banned" ? true : banned === "active" ? false : undefined,
    subject_id: subjectId ? Number(subjectId) : undefined,
    ...learningRangeQuery(range),
  };
  const subjects = useQuery({
    queryKey: ["learning-analytics", "subjects"],
    queryFn: () => apiRequest<LearningSubjectOption[]>("/learning-analytics/subjects"),
    enabled: canReadLearning,
    staleTime: 5 * 60_000,
    retry: shouldRetryQuery,
  });
  const users = useQuery({
    queryKey: ["learning-analytics", "users", params],
    queryFn: () =>
      apiRequest<PaginatedResponse<LearningUser>>(
        `/learning-analytics/users${toQuery(params)}`,
      ),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: shouldRetryQuery,
    enabled: canReadLearning,
  });

  const items = users.data?.items ?? [];
  const pageSubmissions = items.reduce((sum, item) => sum + item.practice_count, 0);
  const pageWrong = items.reduce(
    (sum, item) => sum + item.current_unmastered_wrong_count,
    0,
  );
  const pageDue = items.reduce(
    (sum, item) => sum + item.current_due_review_count,
    0,
  );
  const pageDuration = items.reduce(
    (sum, item) => sum + item.valid_duration_sec,
    0,
  );
  const isCustomRange =
    Boolean(range.from || range.to) &&
    (range.from !== defaultRange.from || range.to !== defaultRange.to);
  const rangeLabel = learningDateRangeLabel(range);
  const hasFilters = Boolean(committedKeyword || banned || subjectId || isCustomRange);
  const resetFilters = () => {
    setRange(defaultRange);
    setKeyword("");
    setCommittedKeyword("");
    setBanned("");
    setSubjectId("");
    setPage(1);
  };
  const subjectName = subjects.data?.find(
    (subject) => String(subject.id) === subjectId,
  )?.name;

  if (!canReadLearning) {
    return (
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.headerCopy}>
            <h1>学情分析</h1>
            <p>查看用户的答题节奏、错题与复习状态。</p>
          </div>
        </header>
        <div className={styles.errorState}>
          <AlertCircle className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
          <strong>当前角色没有学情读取权限</strong>
          <p>需要学情读取权限后才能查看用户学习数据。</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <h1>学情分析</h1>
          <p>查看用户的答题节奏、错题与复习状态。</p>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.headerMeta}>
            <span>{rangeLabel}</span>
            <span>{(users.data?.total ?? 0).toLocaleString("zh-CN")} 位用户</span>
            {users.isFetching && users.data ? (
              <span className={styles.refreshing}>
                <RefreshCw className="h-3 w-3 animate-spin motion-reduce:animate-none" />
                更新中
              </span>
            ) : null}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={users.isFetching}
            onClick={() => users.refetch()}
          >
            <RefreshCw
              className={cn(
                "h-4 w-4",
                users.isFetching && "animate-spin motion-reduce:animate-none",
              )}
            />
            刷新
          </Button>
        </div>
      </header>

      <div className={styles.workbench}>
        <div className={styles.surfaceStack}>
          <section className={styles.metricBand} aria-label="当前页用户摘要">
            <div className={styles.metricGrid}>
              <PageMetric
                label="本页提交"
                value={pageSubmissions.toLocaleString("zh-CN")}
                hint={`${items.length} 位用户`}
                loading={users.isLoading}
                featured
              />
              <PageMetric
                label="未掌握错题"
                value={pageWrong.toLocaleString("zh-CN")}
                hint="账号当前状态"
                loading={users.isLoading}
              />
              <PageMetric
                label="待复习"
                value={pageDue.toLocaleString("zh-CN")}
                hint="截至本次查询"
                loading={users.isLoading}
              />
              <PageMetric
                label="有效耗时"
                value={formatDuration(pageDuration)}
                hint="本页已采集"
                loading={users.isLoading}
                compact
              />
            </div>
          </section>

          <div className={styles.controlBar}>
            <div className={styles.controlSearch}>
              <DirectorySearch
                label="搜索学情用户"
                placeholder="搜索昵称或用户 ID"
                value={keyword}
                onChange={(value) => setKeyword(value.slice(0, 100))}
                onClear={() => setKeyword("")}
              />
            </div>
            <DateRangePicker
              from={range.from}
              to={range.to}
              dateLabel="学习日期"
              placeholder="最近 30 天"
              presets={datePresets}
              onChange={({ from, to }) => {
                setRange({ from, to });
                setPage(1);
              }}
              className="w-full sm:w-[245px]"
            />
            <CustomSelect
              aria-label="学习科目"
              value={subjectId}
              onChange={(value) => {
                setSubjectId(value);
                setPage(1);
              }}
              options={[
                { value: "", label: "全部科目" },
                ...(subjects.data ?? []).map((subject) => ({
                  value: String(subject.id),
                  label: subject.name,
                })),
              ]}
              clearable={false}
              className="h-10 w-full bg-card text-xs sm:w-36"
            />
            <CustomSelect
              aria-label="账号状态"
              value={banned}
              onChange={(value) => {
                setBanned(value);
                setPage(1);
              }}
              options={[
                { value: "", label: "全部账号" },
                { value: "active", label: "正常账号" },
                { value: "banned", label: "已封禁" },
              ]}
              clearable={false}
              className="h-10 w-full bg-card text-xs sm:w-36"
            />
            <Button
              variant="ghost"
              size="sm"
              className={cn("h-10", styles.controlAction)}
              disabled={!hasFilters}
              onClick={resetFilters}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置
            </Button>
          </div>

          {hasFilters || (users.isFetching && users.data) ? (
            <div className={styles.filterLine}>
              <strong>{hasFilters ? "当前筛选" : "正在更新"}</strong>
              {committedKeyword ? (
                <FilterChip
                  label={`关键词：${committedKeyword}`}
                  onRemove={() => {
                    setKeyword("");
                    setCommittedKeyword("");
                    setPage(1);
                  }}
                />
              ) : null}
              {subjectId ? (
                <FilterChip
                  label={`科目：${subjectName || `#${subjectId}`}`}
                  onRemove={() => {
                    setSubjectId("");
                    setPage(1);
                  }}
                />
              ) : null}
              {banned ? (
                <FilterChip
                  label={`账号：${banned === "banned" ? "已封禁" : "正常"}`}
                  onRemove={() => {
                    setBanned("");
                    setPage(1);
                  }}
                />
              ) : null}
              {isCustomRange ? (
                <FilterChip
                  label={`日期：${rangeLabel}`}
                  onRemove={() => {
                    setRange(defaultRange);
                    setPage(1);
                  }}
                />
              ) : null}
            </div>
          ) : null}

          <section className={styles.contentSurface} aria-labelledby="learning-users-title">
            <div className={styles.contentHeading}>
              <div>
                <h2 id="learning-users-title">用户学习概览</h2>
                <p>按最近答题时间排序</p>
              </div>
              <span className={styles.contentCount}>
                共 {(users.data?.total ?? 0).toLocaleString("zh-CN")} 位
              </span>
            </div>

            <div aria-busy={users.isFetching}>
              <LearningUsersList
                data={users.data}
                loading={users.isLoading}
                error={users.error}
                hasFilters={hasFilters}
                onRetry={() => users.refetch()}
                onReset={resetFilters}
              />
            </div>

            <div className={styles.footerBar}>
              <div className={styles.footerGroup}>
                <span>每页</span>
                <CustomSelect
                  aria-label="每页显示条数"
                  value={String(pageSize)}
                  onChange={(value) => {
                    setPageSize(Number(value));
                    setPage(1);
                  }}
                  options={PAGE_SIZE_OPTIONS}
                  clearable={false}
                  className="h-8 w-28 bg-card text-xs"
                />
              </div>
              <DirectoryPagination
                page={page}
                totalPages={Math.max(1, users.data?.total_pages ?? 1)}
                items={buildPagination(page, Math.max(1, users.data?.total_pages ?? 1))}
                onPageChange={setPage}
                label="学情用户分页"
                disabled={users.isFetching}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
