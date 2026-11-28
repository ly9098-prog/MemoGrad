"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { apiRequest, toQuery } from "@/lib/api/client";
import type {
  LearningOverview,
  LearningPracticeRecord,
  LearningPracticeRecordDetail,
  LearningReviews,
  LearningSubjectOption,
  LearningWrongQuestion,
  PaginatedResponse,
} from "@/lib/api/types";
import { useAuthStore } from "@/lib/auth/auth-store";
import {
  defaultLearningDateRange,
  learningDateRangeLabel,
  learningPracticeQuery,
  learningRangeQuery,
  learningWrongQuery,
  positiveLearningId,
} from "@/lib/learning-analytics";
import { hasPermission } from "@/lib/permissions/permissions";
import { cn } from "@/lib/utils";
import styles from "../../learning-analytics.module.css";
import {
  LearningError,
  LearningLoading,
  LearningPagination,
} from "../../components/learning-detail-states";
import { LearningOverviewPanel } from "../../components/learning-overview-panel";
import {
  LearningPracticeRecordDrawer,
  LearningPracticeRecords,
} from "../../components/learning-practice-panel";
import { LearningReviewsPanel } from "../../components/learning-reviews-panel";
import {
  LearningTabs,
  learningTabId,
} from "../../components/learning-tabs";
import { LearningWrongQuestions } from "../../components/learning-wrong-panel";

type LearningTab = "overview" | "practice" | "wrong" | "reviews";

const TABS: Array<{ value: LearningTab; label: string }> = [
  { value: "overview", label: "学习概览" },
  { value: "practice", label: "答题记录" },
  { value: "wrong", label: "错题集" },
  { value: "reviews", label: "复习情况" },
];
const PRACTICE_MODE_OPTIONS = [
  { value: "", label: "全部模式" },
  { value: "random", label: "随机练习" },
  { value: "smart", label: "智能练习" },
  { value: "similar", label: "相似题" },
  { value: "sequential", label: "顺序练习" },
  { value: "exam", label: "考试模式" },
];
const TAB_PREFIX = "learning-detail";
const TAB_PANEL_ID = "learning-detail-panel";
const TAB_DESCRIPTIONS: Record<LearningTab, string> = {
  overview: "答题事实与当前学习状态",
  practice: "所选窗口内的答题记录",
  wrong: "账号当前错题状态",
  reviews: "当前复习队列与历史",
};

export default function LearningUserPage() {
  const params = useParams<{ userId: string }>();
  const userId = Number(params.userId);
  const [tab, setTab] = useState<LearningTab>("overview");
  const defaultRange = useMemo(() => defaultLearningDateRange(), []);
  const [range, setRange] = useState(defaultRange);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [wrongStatus, setWrongStatus] = useState("active");
  const [correctFilter, setCorrectFilter] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [practiceDetailId, setPracticeDetailId] = useState<number | null>(null);
  const permissions = useAuthStore((state) => state.permissions);
  const canReadLearning = hasPermission(permissions, "learning:read");
  const canReadDetail =
    canReadLearning && hasPermission(permissions, "learning:detail");
  const validUserId = Number.isInteger(userId) && userId > 0;
  const availableTabs = canReadDetail ? TABS : TABS.slice(0, 1);
  const activeTab = availableTabs.some((item) => item.value === tab)
    ? tab
    : "overview";
  const rangeQuery = learningRangeQuery(range);
  const rangeLabel = learningDateRangeLabel(range);
  const scopedRangeQuery = {
    ...rangeQuery,
    subject_id: positiveLearningId(subjectId),
  };
  const hasFilters = Boolean(
    subjectId ||
      modeFilter ||
      correctFilter ||
      wrongStatus !== "active" ||
      range.from !== defaultRange.from ||
      range.to !== defaultRange.to,
  );
  const resetFilters = () => {
    setRange(defaultRange);
    setSubjectId("");
    setModeFilter("");
    setCorrectFilter("");
    setWrongStatus("active");
    setPage(1);
  };

  const subjects = useQuery({
    queryKey: ["learning-analytics", "subjects"],
    queryFn: () =>
      apiRequest<LearningSubjectOption[]>("/learning-analytics/subjects"),
    enabled: canReadLearning,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const overview = useQuery({
    queryKey: ["learning-analytics", "overview", userId, scopedRangeQuery],
    queryFn: () =>
      apiRequest<LearningOverview>(
        `/learning-analytics/users/${userId}/overview${toQuery(scopedRangeQuery)}`,
      ),
    enabled: validUserId && canReadLearning,
    retry: 1,
  });

  const practiceParams = learningPracticeQuery({
    page,
    pageSize,
    range,
    subjectId,
    mode: modeFilter,
    correctness: correctFilter,
  });
  const practice = useQuery({
    queryKey: ["learning-analytics", "practice", userId, practiceParams],
    queryFn: () =>
      apiRequest<PaginatedResponse<LearningPracticeRecord>>(
        `/learning-analytics/users/${userId}/practice-records${toQuery(practiceParams)}`,
      ),
    enabled: validUserId && canReadDetail && activeTab === "practice",
    placeholderData: keepPreviousData,
    retry: 1,
  });

  const wrongParams = learningWrongQuery({
    page,
    pageSize,
    status: wrongStatus,
    subjectId,
  });
  const wrong = useQuery({
    queryKey: ["learning-analytics", "wrong", userId, wrongParams],
    queryFn: () =>
      apiRequest<PaginatedResponse<LearningWrongQuestion>>(
        `/learning-analytics/users/${userId}/wrong-questions${toQuery(wrongParams)}`,
      ),
    enabled: validUserId && canReadDetail && activeTab === "wrong",
    placeholderData: keepPreviousData,
    retry: 1,
  });

  const reviews = useQuery({
    queryKey: ["learning-analytics", "reviews", userId],
    queryFn: () =>
      apiRequest<LearningReviews>(`/learning-analytics/users/${userId}/reviews`),
    enabled: validUserId && canReadDetail && activeTab === "reviews",
    retry: 1,
  });
  const practiceDetail = useQuery({
    queryKey: ["learning-analytics", "practice-detail", userId, practiceDetailId],
    queryFn: () =>
      apiRequest<LearningPracticeRecordDetail>(
        `/learning-analytics/users/${userId}/practice-records/${practiceDetailId}`,
      ),
    enabled: validUserId && canReadDetail && practiceDetailId !== null,
    retry: 1,
  });

  const activeQuery =
    activeTab === "practice"
      ? practice
      : activeTab === "wrong"
        ? wrong
        : activeTab === "reviews"
          ? reviews
          : overview;
  const overviewData = overview.data;
  const statusTone = overviewData?.is_banned ? "danger" : "success";

  if (!canReadLearning) {
    return (
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.headerCopy}>
            <h1>学情详情</h1>
            <p>查看单个用户的答题、错题与复习状态。</p>
          </div>
        </header>
        <LearningError message="当前角色没有学情读取权限" />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <Link href="/learning-analytics" className={styles.backLink}>
            <ArrowLeft className="h-3.5 w-3.5" />
            用户列表
          </Link>
          <h1 className="mt-2">
            {overviewData?.nickname || `用户 #${validUserId ? userId : "—"}`}
          </h1>
          <p>{TAB_DESCRIPTIONS[activeTab]}</p>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.headerMeta}>
            <span>用户 #{validUserId ? userId : "—"}</span>
            {activeTab === "overview" || activeTab === "practice" ? (
              <span>{rangeLabel}</span>
            ) : (
              <span>当前状态</span>
            )}
            {overviewData ? (
              <span className={styles.statusText} data-tone={statusTone}>
                {overviewData.is_banned ? "已封禁" : "正常"}
              </span>
            ) : null}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={activeQuery.isFetching}
            onClick={() => activeQuery.refetch()}
          >
            <RefreshCw
              className={cn(
                "h-4 w-4",
                activeQuery.isFetching &&
                  "animate-spin motion-reduce:animate-none",
              )}
            />
            刷新
          </Button>
        </div>
      </header>

      {!validUserId ? (
        <LearningError message="用户 ID 无效" />
      ) : (
        <>
          <LearningTabs
            items={availableTabs}
            value={activeTab}
            onChange={(value) => {
              setTab(value);
              setPage(1);
              setPracticeDetailId(null);
            }}
            label="学情详情分类"
            idPrefix={TAB_PREFIX}
            panelId={TAB_PANEL_ID}
          />

          <section className={styles.detailSurface}>
            {activeTab !== "reviews" ? (
              <div className={styles.filterRow}>
                {activeTab === "overview" || activeTab === "practice" ? (
                  <DateRangePicker
                    from={range.from}
                    to={range.to}
                    dateLabel="学习日期"
                    placeholder="最近 30 天"
                    onChange={({ from, to }) => {
                      setRange({ from, to });
                      setPage(1);
                    }}
                    className="w-full sm:w-[245px]"
                  />
                ) : null}
                <CustomSelect
                  aria-label="学习科目筛选"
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
                  className="h-10 w-full bg-card text-xs sm:w-36"
                />
                {activeTab === "practice" ? (
                  <>
                    <CustomSelect
                      aria-label="答题模式筛选"
                      value={modeFilter}
                      onChange={(value) => {
                        setModeFilter(value);
                        setPage(1);
                      }}
                      options={PRACTICE_MODE_OPTIONS}
                      className="h-10 w-full bg-card text-xs sm:w-36"
                    />
                    <CustomSelect
                      aria-label="答题正误筛选"
                      value={correctFilter}
                      onChange={(value) => {
                        setCorrectFilter(value);
                        setPage(1);
                      }}
                      options={[
                        { value: "", label: "全部结果" },
                        { value: "correct", label: "仅答对" },
                        { value: "wrong", label: "仅答错" },
                      ]}
                      className="h-10 w-full bg-card text-xs sm:w-36"
                    />
                  </>
                ) : null}
                {activeTab === "wrong" ? (
                  <CustomSelect
                    aria-label="错题状态"
                    value={wrongStatus}
                    onChange={(value) => {
                      setWrongStatus(value);
                      setPage(1);
                    }}
                    options={[
                      { value: "active", label: "未掌握" },
                      { value: "mastered", label: "已掌握" },
                      { value: "removed", label: "已移除" },
                      { value: "all", label: "全部状态" },
                    ]}
                    className="h-10 w-full bg-card text-xs sm:w-32"
                  />
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-10 sm:ml-auto"
                  disabled={!hasFilters}
                  onClick={resetFilters}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重置
                </Button>
              </div>
            ) : null}

            <div
              id={TAB_PANEL_ID}
              role="tabpanel"
              aria-labelledby={learningTabId(TAB_PREFIX, activeTab)}
              aria-busy={activeQuery.isFetching}
              className={styles.panelBody}
            >
              {activeQuery.isError ? (
                <LearningError
                  message={activeQuery.error.message.slice(0, 200)}
                  onRetry={() => activeQuery.refetch()}
                />
              ) : null}
              {activeTab === "overview" && overviewData ? (
                <LearningOverviewPanel data={overviewData} />
              ) : null}
              {activeTab === "overview" && overview.isLoading ? (
                <LearningLoading />
              ) : null}
              {activeTab === "practice" ? (
                <LearningPracticeRecords
                  data={practice.data}
                  loading={practice.isLoading}
                  onOpenDetail={setPracticeDetailId}
                />
              ) : null}
              {activeTab === "wrong" ? (
                <LearningWrongQuestions
                  data={wrong.data}
                  loading={wrong.isLoading}
                />
              ) : null}
              {activeTab === "reviews" && reviews.data ? (
                <LearningReviewsPanel data={reviews.data} />
              ) : null}
              {activeTab === "reviews" && reviews.isLoading ? (
                <LearningLoading />
              ) : null}
            </div>

            {activeTab === "practice" || activeTab === "wrong" ? (
              <div className={styles.panelFooter}>
                <LearningPagination
                  page={page}
                  totalPages={
                    (activeTab === "practice"
                      ? practice.data?.total_pages
                      : wrong.data?.total_pages) ?? 1
                  }
                  pageSize={pageSize}
                  disabled={activeQuery.isFetching}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                />
              </div>
            ) : null}
          </section>
          {!canReadDetail ? (
            <p className={styles.permissionNote}>
              当前角色仅可查看学习概览；答题、错题和复习明细需要额外的学情明细权限。
            </p>
          ) : null}
          <LearningPracticeRecordDrawer
            open={practiceDetailId !== null}
            data={practiceDetail.data}
            loading={practiceDetail.isLoading}
            error={practiceDetail.error}
            onClose={() => setPracticeDetailId(null)}
            onRetry={() => practiceDetail.refetch()}
          />
        </>
      )}
    </div>
  );
}
