"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  ListChecks,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { learnerGet, learnerPost } from "@/lib/learner/api";
import { getErrorMessage } from "@/lib/api/errors";
import type {
  LearnerSubjectNode,
  WrongQuestionBatchAction,
  WrongQuestionBatchResponse,
  WrongQuestionFilters,
  WrongQuestionItem,
  WrongQuestionListResponse,
  WrongQuestionStats,
  WrongQuestionTaskFlow,
} from "@/lib/api/learner-types";
import {
  buildRedoHrefForItems,
  buildWrongQuestionListPlaceholder,
  buildWrongQuestionQuery,
  groupWrongItemsForReview,
  WRONG_REVIEW_MAX_QUESTIONS,
} from "@/lib/learner/mistakes";
import { flattenSubjectTree, learnerSubjectLabel } from "@/lib/learner/subjects";
import { MessageToast } from "@/components/ui/message-toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { CustomCheckbox } from "@/components/ui/custom-checkbox";
import {
  LearnerEmpty,
  LearnerPageHeader,
  LearnerSegmented,
  LearnerSurface,
} from "../ui/learner-ui";
import { MiniProgram } from "../ui/mini-program";
import { MistakesFilters } from "./mistakes-filters";
import { GroupedMistakeList, TaskFlowGroup } from "./mistakes-list";
import { MistakeDetailDrawer } from "./mistake-detail-drawer";
import { MistakesOverview } from "./mistakes-overview";
import { MistakesExportDialog } from "./mistakes-export-dialog";
import styles from "./mistakes.module.css";

type MistakesView = "task" | "all";
type ToastState = { message: string; tone: "success" | "danger" } | null;

const PAGE_SIZE = 50;

function MistakesResults({ children, updating }: { children: ReactNode; updating: boolean }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();

  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={styles.results} style={{ height }} aria-busy={updating}>
      <div ref={contentRef} inert={updating} className={styles.resultsContent}>
        {children}
      </div>
    </div>
  );
}

export function MistakesWorkspace() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const [view, setView] = useState<MistakesView>("task");
  const [filters, setFilters] = useState<WrongQuestionFilters>({});
  const [page, setPage] = useState(1);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [detailId, setDetailId] = useState<number | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSelectedIds, setExportSelectedIds] = useState<number[]>([]);
  const exportErrorRef = useRef<string | null>(null);
  const [confirmBatch, setConfirmBatch] = useState<
    WrongQuestionBatchAction | null
  >(null);
  const [pendingGroup, setPendingGroup] = useState<string | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const reviewAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reviewAbortRef.current?.abort();
    };
  }, []);

  const stats = useQuery({
    queryKey: ["learner", userId, "wrong-stats"],
    queryFn: () => learnerGet<WrongQuestionStats>("/wrong-questions/stats"),
    enabled: userId != null,
    staleTime: 30_000,
  });

  const subjects = useQuery({
    queryKey: ["learner", userId, "practice-subjects"],
    queryFn: () => learnerGet<LearnerSubjectNode[]>("/practice/subjects"),
    enabled: userId != null,
    staleTime: 10 * 60_000,
  });

  const taskFlow = useQuery({
    queryKey: ["learner", userId, "wrong-task-flow", filters],
    queryFn: () =>
      learnerGet<WrongQuestionTaskFlow>("/wrong-questions/task-flow", {
        ...buildWrongQuestionQuery(filters, 1, PAGE_SIZE),
        preview_size: 5,
      }),
    enabled: userId != null,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  });

  const listPlaceholder = useMemo(
    () => buildWrongQuestionListPlaceholder(taskFlow.data, 1, PAGE_SIZE),
    [taskFlow.data],
  );

  const list = useQuery({
    queryKey: ["learner", userId, "wrong-questions", filters, page],
    queryFn: () =>
      learnerGet<WrongQuestionListResponse>(
        "/wrong-questions",
        buildWrongQuestionQuery(filters, page, PAGE_SIZE),
      ),
    enabled: userId != null && view === "all",
    placeholderData: (previousData) => previousData ?? listPlaceholder,
    staleTime: 20_000,
  });

  const subjectOptions = useMemo(
    () => {
      const counts = new Map((stats.data?.by_subject ?? []).map((item) => [item.subject_id, item.count ?? 0]));
      return flattenSubjectTree(subjects.data ?? [])
        .filter(({ node }) => (counts.get(node.subject_id) ?? 0) > 0)
        .map(({ node }) => ({
          value: String(node.subject_id),
          label: learnerSubjectLabel(node),
          suffix: `${counts.get(node.subject_id)} 道错题`,
        }));
    },
    [subjects.data, stats.data?.by_subject],
  );

  const exportSubjects = useMemo(() => subjects.data ?? [], [subjects.data]);

  const taskFlowGroups = useMemo(
    () => (taskFlow.data?.groups ?? []).filter((group) => group.items.length > 0),
    [taskFlow.data],
  );

  const visibleItems = useMemo(() => {
    if (view === "all") return list.data?.items ?? [];
    return taskFlowGroups.flatMap((group) => group.items);
  }, [list.data, taskFlowGroups, view]);

  const selectedItems = useMemo(
    () => visibleItems.filter((item) => selectedIds.has(item.id)),
    [selectedIds, visibleItems],
  );

  const selectionActive = batchMode || selectedIds.size > 0;
  const updating = view === "task" ? taskFlow.isFetching : list.isFetching;

  const invalidateMistakes = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["learner", userId, "wrong-questions"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["learner", userId, "wrong-stats"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["learner", userId, "wrong-task-flow"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["learner", userId, "wrong-question"],
      }),
    ]);
  };

  const runBatch = async (
    action: WrongQuestionBatchAction,
    ids: number[],
  ): Promise<boolean> => {
    if (ids.length === 0) return false;
    setActionLoading(true);
    try {
      const response = await learnerPost<WrongQuestionBatchResponse>(
        "/wrong-questions/batch",
        { action, ids },
      );
      const updated = response.updated_count ?? 0;
      const skipped = response.skipped_count ?? 0;
      setToast({
        message:
          updated === 0
            ? "没有可更新的错题，可能已在其他页面处理。"
            : skipped > 0
              ? `已更新 ${updated} 条，跳过 ${skipped} 条`
              : `已更新 ${updated} 条`,
        tone: updated > 0 ? "success" : "danger",
      });
      setSelectedIds(new Set());
      await invalidateMistakes();
      return true;
    } catch (error) {
      setToast({ message: getErrorMessage(error), tone: "danger" });
      return false;
    } finally {
      setActionLoading(false);
      setConfirmBatch(null);
    }
  };

  const handleRedo = (item: WrongQuestionItem) => {
    const result = buildRedoHrefForItems([item]);
    if ("href" in result) router.push(result.href);
    else setToast({ message: result.error, tone: "danger" });
  };

  const handleBatchRedo = () => {
    const result = buildRedoHrefForItems(selectedItems);
    if ("href" in result) router.push(result.href);
    else setToast({ message: result.error, tone: "danger" });
  };

  const handleStartReview = async (count: number | "all") => {
    if (reviewLoading || !mountedRef.current) return;
    reviewAbortRef.current?.abort();
    const controller = new AbortController();
    reviewAbortRef.current = controller;
    setReviewLoading(true);
    try {
      // Snapshot the filters so a late filter change cannot silently start a
      // review for a different scope than the one the learner clicked.
      const requestFilters = { ...filters };
      const response = await learnerGet<WrongQuestionListResponse>(
        "/wrong-questions",
        buildWrongQuestionQuery(requestFilters, 1, 100, { dueOnly: true }),
        { signal: controller.signal },
      );
      if (controller.signal.aborted || !mountedRef.current) return;

      const groups = groupWrongItemsForReview(
        response.items,
        subjects.data ?? [],
      );
      const group = groups[0];
      if (!group) {
        setToast({ message: "当前筛选下没有到期错题", tone: "danger" });
        return;
      }
      const limit =
        count === "all"
          ? WRONG_REVIEW_MAX_QUESTIONS
          : Math.min(count, WRONG_REVIEW_MAX_QUESTIONS);
      const items = group.items.slice(0, limit);
      if (items.length === 0) {
        setToast({ message: "当前筛选下没有到期错题", tone: "danger" });
        return;
      }
      const result = buildRedoHrefForItems(items, {
        subjectId: group.subjectId,
      });
      if ("href" in result) {
        router.push(result.href);
      } else {
        setToast({ message: result.error, tone: "danger" });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setToast({ message: getErrorMessage(error), tone: "danger" });
    } finally {
      if (reviewAbortRef.current === controller) {
        reviewAbortRef.current = null;
        if (mountedRef.current) setReviewLoading(false);
      }
    }
  };

  const updateFilters = (next: WrongQuestionFilters) => {
    if (reviewLoading) return;
    setFilters(next);
    setPage(1);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < 100) next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (
      visibleItems.length > 0 &&
      visibleItems.every((item) => selectedIds.has(item.id))
    ) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleItems.slice(0, 100).map((item) => item.id)));
    }
  };

  const changeView = (next: MistakesView) => {
    setView(next);
    setBatchMode(false);
    setSelectedIds(new Set());
    setPage(1);
  };

  const totalPages = list.data?.total_pages ?? 0;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp page after the filtered result set shrinks
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    if (!pendingGroup || view !== "task") return;
    const frame = requestAnimationFrame(() => {
      document
        .getElementById(`mistakes-group-${pendingGroup}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      setPendingGroup(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingGroup, view]);

  const handleSelectGroup = (groupKey: string) => {
    setView("task");
    setBatchMode(false);
    setSelectedIds(new Set());
    setPendingGroup(groupKey);
  };

  const openExport = (ids: number[] = []) => {
    exportErrorRef.current = null;
    setExportSelectedIds(ids);
    setExportOpen(true);
  };

  const reportExportError = useCallback((message: string) => {
    if (exportErrorRef.current === message) return;
    exportErrorRef.current = message;
    setToast({ message, tone: "danger" });
  }, []);

  return (
    <div className={`${styles.workspace} w-full space-y-5`}>
      <LearnerPageHeader
        eyebrow="错题本"
        title="把错题变成得分点"
        description="按到期、错因和掌握度整理复习队列。先处理今天到期的题，再回看高频错题。"
        actions={
          <div className={styles.headerActions}>
            <MiniProgram />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => openExport(Array.from(selectedIds))}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {selectedIds.size > 0 ? `导出所选 ${selectedIds.size} 题` : "导出"}
            </Button>
            <LearnerSegmented
              ariaLabel="错题视图"
              value={view}
              onChange={changeView}
              items={[
                {
                  value: "task",
                  label: "任务流",
                  icon: <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />,
                },
                { value: "all", label: "全部错题" },
              ]}
            />
          </div>
        }
      />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <aside className="xl:order-2 xl:sticky xl:top-6">
          <MistakesOverview
            stats={stats.data}
            groups={taskFlow.data?.groups ?? []}
            dueCount={
              taskFlow.data?.groups.find((group) => group.key === "today_due")
                ?.total ??
              stats.data?.today_due_count ??
              0
            }
            loading={stats.isLoading || taskFlow.isLoading}
            reviewLoading={reviewLoading}
            onStartReview={(count) => void handleStartReview(count)}
            onSelectGroup={handleSelectGroup}
          />
        </aside>

        <div className="min-w-0 space-y-5 xl:order-1">
          <LearnerSurface className={styles.questionSurface}>
            <MistakesFilters
              filters={filters}
              subjects={subjectOptions}
              disabled={reviewLoading}
              onChange={updateFilters}
              onReset={() => updateFilters({})}
            />

            <MistakesResults updating={updating}>
            {view === "task" ? (
              taskFlow.isLoading ? (
                <MistakesLoading />
              ) : taskFlow.isError && !taskFlow.data ? (
                <div className="px-5 py-10">
                  <LearnerEmpty
                    icon={<CircleAlert className="h-4 w-4" aria-hidden="true" />}
                    title="任务流加载失败"
                    description="请稍后重试，或切换为全部错题查看。"
                  />
                </div>
              ) : taskFlowGroups.length === 0 ? (
                <EmptyMistakes
                  onStart={() => router.push("/practice")}
                  filtered={Object.values(filters).some(Boolean)}
                />
              ) : (
                <div className={styles.taskFlow}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-secondary/20 px-5 py-3 text-[11px] leading-5 text-muted-foreground sm:px-6">
                    <label className="flex items-center gap-3 text-xs text-foreground">
                      <CustomCheckbox
                        checked={visibleItems.length > 0 && visibleItems.every((item) => selectedIds.has(item.id))}
                        indeterminate={selectedIds.size > 0 && !visibleItems.every((item) => selectedIds.has(item.id))}
                        onCheckedChange={toggleSelectAll}
                        aria-label="选择当前复习队列"
                      />
                      {selectedIds.size > 0 ? `已选 ${selectedIds.size} 道错题` : "复习队列"}
                    </label>
                    <span>
                      共 {taskFlow.data?.summary.total_count ?? 0} 条 · 今日到期{" "}
                      {taskFlow.data?.summary.today_due_count ?? 0} 条 · 已掌握{" "}
                      {taskFlow.data?.summary.mastered_count ?? 0} 条
                    </span>
                  </div>
                  {taskFlowGroups.map((group) => (
                    <TaskFlowGroup
                      key={group.key}
                      groupKey={group.key}
                      title={group.title}
                      total={group.total}
                      items={group.items}
                      onOpen={setDetailId}
                      onRedo={handleRedo}
                      onViewAll={() => changeView("all")}
                      selectedIds={selectedIds}
                      onToggleSelect={toggleSelect}
                    />
                  ))}
                </div>
              )
            ) : (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3 sm:px-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-pressed={batchMode}
                      onClick={() => {
                        setBatchMode((current) => !current);
                        setSelectedIds(new Set());
                      }}
                    >
                      <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                      {batchMode ? "退出批量" : "批量管理"}
                    </Button>
                    <label className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
                      <CustomCheckbox
                        checked={visibleItems.length > 0 && visibleItems.every((item) => selectedIds.has(item.id))}
                        indeterminate={selectedIds.size > 0 && !visibleItems.every((item) => selectedIds.has(item.id))}
                        onCheckedChange={toggleSelectAll}
                        aria-label="选择本页全部错题"
                      />
                      全选本页
                    </label>
                    {selectionActive ? (
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        已选 {selectedIds.size} / {visibleItems.length}
                      </span>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">
                        勾选题目可导出、标记掌握或重练
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    共 {list.data?.total ?? 0} 条
                  </span>
                </div>

                {selectedIds.size > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 border-b border-primary/20 bg-accent/25 px-5 py-2.5 sm:px-6">
                    <Button
                      type="button"
                      variant="success"
                      size="sm"
                      disabled={actionLoading}
                      onClick={() =>
                        void runBatch("mark_mastered", Array.from(selectedIds))
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      标记掌握
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={actionLoading}
                      onClick={() =>
                        void runBatch(
                          "unmark_mastered",
                          Array.from(selectedIds),
                        )
                      }
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      取消掌握
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={actionLoading}
                      onClick={handleBatchRedo}
                    >
                      <RotateCcw
                        className="h-3.5 w-3.5 text-primary"
                        aria-hidden="true"
                      />
                      重练所选
                    </Button>
                    <Button
                      type="button"
                      variant="dangerOutline"
                      size="sm"
                      disabled={actionLoading}
                      onClick={() => setConfirmBatch("remove_from_book")}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      移出错题本
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedIds(new Set())}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      清除选择
                    </Button>
                  </div>
                ) : null}

                {list.isLoading ? (
                  <MistakesLoading />
                ) : list.isError && !list.data ? (
                  <div className="px-5 py-10">
                    <LearnerEmpty
                      icon={<CircleAlert className="h-4 w-4" aria-hidden="true" />}
                      title="错题加载失败"
                      description="请稍后重试。"
                    />
                  </div>
                ) : (list.data?.items.length ?? 0) === 0 ? (
                  <EmptyMistakes
                    onStart={() => router.push("/practice")}
                    filtered={Object.keys(filters).some((key) =>
                      Boolean(filters[key as keyof WrongQuestionFilters]),
                    )}
                  />
                ) : (
                  <>
                    <GroupedMistakeList
                      items={list.data?.items ?? []}
                      selectedIds={selectedIds}
                      batchMode={batchMode}
                      onToggleSelect={toggleSelect}
                      onOpen={setDetailId}
                      onRedo={handleRedo}
                    />
                    {totalPages > 1 ? (
                      <div className="flex items-center justify-center gap-2 border-t border-border/60 px-5 py-3">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={page <= 1}
                          onClick={() => {
                            setSelectedIds(new Set());
                            setPage((current) => Math.max(1, current - 1));
                          }}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          上一页
                        </Button>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {page} / {totalPages}
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={page >= totalPages}
                          onClick={() => {
                            setSelectedIds(new Set());
                            setPage((current) => current + 1);
                          }}
                        >
                          下一页
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            )}
            </MistakesResults>
          </LearnerSurface>
        </div>
      </div>

      <MistakeDetailDrawer
        wrongId={detailId}
        open={detailId != null}
        onClose={() => setDetailId(null)}
        onAction={runBatch}
        onRedo={handleRedo}
        actionLoading={actionLoading}
      />

      <ConfirmDialog
        open={confirmBatch != null}
        title="移出所选错题？"
        description={`将从错题本移出 ${selectedIds.size} 条记录，历史练习记录仍会保留。`}
        confirmText="移出"
        danger
        loading={actionLoading}
        onCancel={() => setConfirmBatch(null)}
        onConfirm={() => {
          if (confirmBatch) {
            void runBatch(confirmBatch, Array.from(selectedIds));
          }
        }}
      />

      <MessageToast
        message={toast?.message ?? null}
        tone={toast?.tone}
        onClose={() => setToast(null)}
      />

      <MistakesExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        filters={filters}
        subjects={exportSubjects}
        selectedIds={exportSelectedIds}
        onError={reportExportError}
      />
    </div>
  );
}

function MistakesLoading({ rows = 4 }: { rows?: number }) {
  return (
    <div>
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="h-32 animate-pulse border-b border-border/60 bg-secondary/30 motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

function EmptyMistakes({
  onStart,
  filtered = false,
}: {
  onStart: () => void;
  filtered?: boolean;
}) {
  return (
    <LearnerEmpty
      icon={<CircleAlert className="h-4 w-4" aria-hidden="true" />}
      title={filtered ? "没有符合筛选条件的错题" : "还没有错题"}
      description={
        filtered
          ? "可以扩大日期范围或重置筛选条件。"
          : "完成练习后，答错的题目会自动进入错题本。"
      }
      action={
        !filtered ? (
          <Button type="button" variant="secondary" size="sm" onClick={onStart}>
            去练习
          </Button>
        ) : null
      }
      className="py-12"
    />
  );
}
