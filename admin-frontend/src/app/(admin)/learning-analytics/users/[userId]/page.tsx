"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { MessageToast } from "@/components/ui/message-toast";
import { apiRequest, toQuery } from "@/lib/api/client";
import { shouldRetryQuery } from "@/lib/api/errors";
import type {
  LearningOverview,
  LearningPracticeGroup,
  LearningPracticeRecord,
  LearningPracticeRecordDetail,
  LearningReviewHistory,
  LearningReviewSchedule,
  LearningReviews,
  LearningSubjectOption,
  LearningWrongQuestion,
  PaginatedResponse,
} from "@/lib/api/types";
import { useAuthStore } from "@/lib/auth/auth-store";
import {
  defaultLearningDateRange,
  formatLearningTimestamp,
  learningDateRangeLabel,
  learningDatePresets,
  learningErrorTypeLabel,
  learningPracticeGroupRecordsQuery,
  learningPracticeGroupsQuery,
  learningQuestionVersionLabel,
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
import { LearningItemDetailDrawer } from "../../components/learning-item-detail-drawer";
import { LearningOverviewPanel } from "../../components/learning-overview-panel";
import {
  LearningPracticeGroups,
  LearningPracticeRecordDrawer,
} from "../../components/learning-practice-panel";
import { LearningReviewsPanel } from "../../components/learning-reviews-panel";
import {
  LearningTabs,
  learningTabId,
} from "../../components/learning-tabs";
import { LearningWrongQuestions } from "../../components/learning-wrong-panel";

type LearningTab = "overview" | "practice" | "wrong" | "reviews";
type ReviewDetail =
  | { kind: "schedule"; item: LearningReviewSchedule }
  | { kind: "history"; item: LearningReviewHistory };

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
  const [wrongRange, setWrongRange] = useState({ from: "", to: "" });
  const [wrongStatus, setWrongStatus] = useState("active");
  const [wrongFrequency, setWrongFrequency] = useState("all");
  const [correctFilter, setCorrectFilter] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);
  const [practiceDetailId, setPracticeDetailId] = useState<number | null>(null);
  const [wrongDetail, setWrongDetail] = useState<LearningWrongQuestion | null>(
    null,
  );
  const [reviewDetail, setReviewDetail] = useState<ReviewDetail | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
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
  const datePresets = useMemo(() => learningDatePresets(), []);
  const wrongRangeLabel =
    wrongRange.from || wrongRange.to
      ? learningDateRangeLabel(wrongRange)
      : "全部日期";
  const scopedRangeQuery = {
    ...rangeQuery,
    subject_id: positiveLearningId(subjectId),
  };
  const hasFilters = Boolean(
    subjectId ||
      modeFilter ||
      correctFilter ||
      wrongStatus !== "active" ||
      wrongFrequency !== "all" ||
      Boolean(wrongRange.from || wrongRange.to) ||
      range.from !== defaultRange.from ||
      range.to !== defaultRange.to,
  );
  const resetFilters = () => {
    setRange(defaultRange);
    setWrongRange({ from: "", to: "" });
    setSubjectId("");
    setModeFilter("");
    setCorrectFilter("");
    setWrongStatus("active");
    setWrongFrequency("all");
    setExpandedGroupKey(null);
    setPracticeDetailId(null);
    setWrongDetail(null);
    setReviewDetail(null);
    setPage(1);
  };

  const subjects = useQuery({
    queryKey: ["learning-analytics", "subjects"],
    queryFn: () =>
      apiRequest<LearningSubjectOption[]>("/learning-analytics/subjects"),
    enabled: canReadLearning,
    staleTime: 5 * 60_000,
    retry: shouldRetryQuery,
  });

  const overview = useQuery({
    queryKey: ["learning-analytics", "overview", userId, scopedRangeQuery],
    queryFn: () =>
      apiRequest<LearningOverview>(
        `/learning-analytics/users/${userId}/overview${toQuery(scopedRangeQuery)}`,
      ),
    enabled: validUserId && canReadLearning,
    retry: shouldRetryQuery,
  });

  const practiceGroupParams = learningPracticeGroupsQuery({
    page,
    pageSize,
    range,
    subjectId,
    mode: modeFilter,
    correctness: correctFilter,
  });
  const practiceGroups = useQuery({
    queryKey: [
      "learning-analytics",
      "practice-groups",
      userId,
      practiceGroupParams,
    ],
    queryFn: () =>
      apiRequest<PaginatedResponse<LearningPracticeGroup>>(
        `/learning-analytics/users/${userId}/practice-groups${toQuery(practiceGroupParams)}`,
      ),
    enabled: validUserId && canReadDetail && activeTab === "practice",
    placeholderData: keepPreviousData,
    retry: shouldRetryQuery,
  });
  const groupRecords = useQuery({
    queryKey: [
      "learning-analytics",
      "practice-group-records",
      userId,
      expandedGroupKey,
    ],
    queryFn: () =>
      apiRequest<PaginatedResponse<LearningPracticeRecord>>(
        `/learning-analytics/users/${userId}/practice-records${toQuery(
          learningPracticeGroupRecordsQuery(expandedGroupKey ?? ""),
        )}`,
      ),
    enabled:
      validUserId &&
      canReadDetail &&
      activeTab === "practice" &&
      expandedGroupKey !== null,
    retry: shouldRetryQuery,
  });

  const wrongParams = learningWrongQuery({
    page,
    pageSize,
    status: wrongStatus,
    subjectId,
    range: wrongRange,
    frequency: wrongFrequency,
  });
  const wrong = useQuery({
    queryKey: ["learning-analytics", "wrong", userId, wrongParams],
    queryFn: () =>
      apiRequest<PaginatedResponse<LearningWrongQuestion>>(
        `/learning-analytics/users/${userId}/wrong-questions${toQuery(wrongParams)}`,
      ),
    enabled: validUserId && canReadDetail && activeTab === "wrong",
    placeholderData: keepPreviousData,
    retry: shouldRetryQuery,
  });

  const reviews = useQuery({
    queryKey: ["learning-analytics", "reviews", userId],
    queryFn: () =>
      apiRequest<LearningReviews>(`/learning-analytics/users/${userId}/reviews`),
    enabled: validUserId && canReadDetail && activeTab === "reviews",
    retry: shouldRetryQuery,
  });
  const practiceDetail = useQuery({
    queryKey: ["learning-analytics", "practice-detail", userId, practiceDetailId],
    queryFn: () =>
      apiRequest<LearningPracticeRecordDetail>(
        `/learning-analytics/users/${userId}/practice-records/${practiceDetailId}`,
      ),
    enabled: validUserId && canReadDetail && practiceDetailId !== null,
    retry: shouldRetryQuery,
  });

  const activeQuery =
    activeTab === "practice"
      ? practiceGroups
      : activeTab === "wrong"
        ? wrong
        : activeTab === "reviews"
          ? reviews
          : overview;
  const refreshActiveData = () => {
    void activeQuery.refetch();
    if (activeTab === "practice" && expandedGroupKey !== null) {
      void groupRecords.refetch();
    }
  };
  const isRefreshing =
    activeQuery.isFetching ||
    (activeTab === "practice" &&
      expandedGroupKey !== null &&
      groupRecords.isFetching);
  const overviewData = overview.data;
  const statusTone = overviewData?.is_banned ? "danger" : "success";
  const wrongDetailFacts = wrongDetail
    ? [
        {
          label: "状态",
          value: !wrongDetail.is_active
            ? "已移除"
            : wrongDetail.mastered
              ? "已掌握"
              : "未掌握",
        },
        {
          label: "科目",
          value: wrongDetail.question.subject_name || "科目未记录",
        },
        { label: "错误答案", value: wrongDetail.wrong_answer || "未记录" },
        {
          label: "累计答错",
          value: `${wrongDetail.wrong_attempt_count} 次`,
        },
        { label: "复习次数", value: `${wrongDetail.review_count} 次` },
        { label: "错因", value: learningErrorTypeLabel(wrongDetail.error_type) },
        {
          label: "加入错题集",
          value: formatLearningTimestamp(wrongDetail.created_at),
        },
        {
          label: "最近更新",
          value: formatLearningTimestamp(wrongDetail.updated_at),
        },
      ]
    : [];
  const reviewDetailItem = reviewDetail?.item;
  const reviewDetailFacts = reviewDetail
    ? reviewDetail.kind === "schedule"
      ? [
          {
            label: "状态",
            value: reviewDetail.item.overdue ? "已逾期" : "待复习",
          },
          {
            label: "下次复习",
            value: formatLearningTimestamp(reviewDetail.item.next_review_at),
          },
          {
            label: "复习间隔",
            value: `${reviewDetail.item.interval} 天`,
          },
          {
            label: "连续记住",
            value: `${reviewDetail.item.repetitions} 次`,
          },
          {
            label: "难度系数",
            value: reviewDetail.item.ease_factor.toFixed(2),
          },
          {
            label: "题目版本",
            value: learningQuestionVersionLabel(reviewDetail.item.question.version),
          },
        ]
      : [
          {
            label: "复习时间",
            value: formatLearningTimestamp(reviewDetail.item.reviewed_at),
          },
          {
            label: "作答结果",
            value:
              reviewDetail.item.is_correct == null
                ? "未知"
                : reviewDetail.item.is_correct
                  ? "正确"
                  : "错误",
          },
          { label: "评分", value: `${reviewDetail.item.rating} / 5` },
          {
            label: "掌握度",
            value:
              reviewDetail.item.mastery_percent == null
                ? "—"
                : `${reviewDetail.item.mastery_percent}%`,
          },
          {
            label: "下次复习",
            value: formatLearningTimestamp(reviewDetail.item.next_review_at),
          },
          {
            label: "题目版本",
            value: learningQuestionVersionLabel(reviewDetail.item.question.version),
          },
        ]
    : [];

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
            ) : activeTab === "wrong" ? (
              <span>{wrongRangeLabel}</span>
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
            disabled={isRefreshing}
            onClick={refreshActiveData}
          >
            <RefreshCw
              className={cn(
                "h-4 w-4",
                isRefreshing &&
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
              setExpandedGroupKey(null);
              setPracticeDetailId(null);
              setWrongDetail(null);
              setReviewDetail(null);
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
                    presets={datePresets}
                    onChange={({ from, to }) => {
                      setRange({ from, to });
                      setPage(1);
                      setExpandedGroupKey(null);
                    }}
                    className="w-full sm:w-[245px]"
                  />
                ) : null}
                {activeTab === "wrong" ? (
                  <DateRangePicker
                    from={wrongRange.from}
                    to={wrongRange.to}
                    dateLabel="错题加入日期"
                    placeholder="全部日期"
                    presets={datePresets}
                    onChange={(value) => {
                      setWrongRange(value);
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
                    setExpandedGroupKey(null);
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
                        setExpandedGroupKey(null);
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
                        setExpandedGroupKey(null);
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
                {activeTab === "wrong" ? (
                  <CustomSelect
                    aria-label="错题频次筛选"
                    value={wrongFrequency}
                    onChange={(value) => {
                      setWrongFrequency(value);
                      setPage(1);
                    }}
                    options={[
                      { value: "all", label: "全部频次" },
                      { value: "high", label: "高频易错（≥3次）" },
                      { value: "low", label: "低频错题" },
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
                <LearningPracticeGroups
                  data={practiceGroups.data}
                  loading={practiceGroups.isLoading}
                  expandedGroupKey={expandedGroupKey}
                  records={groupRecords.data}
                  recordsLoading={groupRecords.isFetching}
                  recordsError={groupRecords.error}
                  onToggle={(groupKey) =>
                    setExpandedGroupKey((current) =>
                      current === groupKey ? null : groupKey,
                    )
                  }
                  onRetryRecords={() => groupRecords.refetch()}
                  onOpenDetail={setPracticeDetailId}
                  onCopyMessage={setCopyMessage}
                />
              ) : null}
              {activeTab === "wrong" ? (
                <LearningWrongQuestions
                  data={wrong.data}
                  loading={wrong.isLoading}
                  onOpenDetail={setWrongDetail}
                  onCopyMessage={setCopyMessage}
                />
              ) : null}
              {activeTab === "reviews" && reviews.data ? (
                <LearningReviewsPanel
                  data={reviews.data}
                  onOpenSchedule={(item) =>
                    setReviewDetail({ kind: "schedule", item })
                  }
                  onOpenHistory={(item) =>
                    setReviewDetail({ kind: "history", item })
                  }
                  onCopyMessage={setCopyMessage}
                />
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
                      ? practiceGroups.data?.total_pages
                      : wrong.data?.total_pages) ?? 1
                  }
                  pageSize={pageSize}
                  disabled={activeQuery.isFetching}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                  unit={activeTab === "practice" ? "组" : "条"}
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
            onCopyMessage={setCopyMessage}
          />
          <LearningItemDetailDrawer
            open={wrongDetail !== null}
            title="错题详情"
            question={wrongDetail?.question}
            facts={wrongDetailFacts}
            onClose={() => setWrongDetail(null)}
            onCopyMessage={setCopyMessage}
          />
          <LearningItemDetailDrawer
            open={reviewDetail !== null}
            title={reviewDetail?.kind === "schedule" ? "复习计划详情" : "复习历史详情"}
            question={reviewDetailItem?.question}
            facts={reviewDetailFacts}
            onClose={() => setReviewDetail(null)}
            onCopyMessage={setCopyMessage}
          />
          <MessageToast
            message={copyMessage}
            onClose={() => setCopyMessage(null)}
          />
        </>
      )}
    </div>
  );
}
