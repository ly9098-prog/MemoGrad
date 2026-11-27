"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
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
  buildWrongQuestionQuery,
} from "@/lib/learner/mistakes";
import { flattenSubjectTree } from "@/lib/learner/subjects";
import { MessageToast } from "@/components/ui/message-toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MetricCard, MetricStrip } from "@/components/admin/management-ui";
import { MistakesFilters } from "./mistakes-filters";
import { MistakeList, TaskFlowGroup } from "./mistakes-list";
import { MistakeDetailDrawer } from "./mistake-detail-drawer";

type MistakesView = "task" | "all";
type ToastState = { message: string; tone: "success" | "danger" } | null;

const PAGE_SIZE = 20;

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
  const [confirmBatch, setConfirmBatch] = useState<
    WrongQuestionBatchAction | null
  >(null);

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
    enabled: userId != null && view === "task",
    staleTime: 20_000,
  });

  const list = useQuery({
    queryKey: ["learner", userId, "wrong-questions", filters, page],
    queryFn: () =>
      learnerGet<WrongQuestionListResponse>(
        "/wrong-questions",
        buildWrongQuestionQuery(filters, page, PAGE_SIZE),
      ),
    enabled: userId != null && view === "all",
    staleTime: 20_000,
  });

  const flatSubjects = useMemo(
    () => flattenSubjectTree(subjects.data ?? []),
    [subjects.data],
  );

  const visibleItems = useMemo(() => {
    if (view === "all") return list.data?.items ?? [];
    return (taskFlow.data?.groups ?? []).flatMap((group) => group.items);
  }, [list.data, taskFlow.data, view]);

  const selectedItems = useMemo(
    () => visibleItems.filter((item) => selectedIds.has(item.id)),
    [selectedIds, visibleItems],
  );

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

  const updateFilters = (next: WrongQuestionFilters) => {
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
    if (selectedIds.size === visibleItems.length) {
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
  const scopedTotal =
    view === "all" ? list.data?.total : taskFlow.data?.summary.total_count;

  useEffect(() => {
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-primary">错题本</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-foreground sm:text-[30px]">
            把错题变成得分点
          </h1>
          <p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">
            按科目、错因和知识点筛选，标记掌握状态，或把错题重新组卷练习。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => changeView("task")}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              view === "task"
                ? "border-primary/35 bg-accent text-accent-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
            任务流
          </button>
          <button
            type="button"
            onClick={() => changeView("all")}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              view === "all"
                ? "border-primary/35 bg-accent text-accent-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            全部错题
          </button>
        </div>
      </header>

      <MetricStrip className="grid-cols-2 overflow-hidden rounded-[18px] border border-border lg:grid-cols-4">
        <MetricCard
          label="错题总数"
          value={stats.data?.total ?? 0}
          hint={
            scopedTotal != null
              ? `当前筛选范围内约 ${scopedTotal} 条`
              : "正在统计筛选范围"
          }
          loading={stats.isLoading}
        />
        <MetricCard
          label="未掌握"
          value={stats.data?.unmastered ?? 0}
          hint="需要继续巩固"
          tone="danger"
          loading={stats.isLoading}
        />
        <MetricCard
          label="已掌握"
          value={stats.data?.mastered ?? 0}
          hint="保持复盘"
          tone="success"
          loading={stats.isLoading}
        />
        <MetricCard
          label="今日到期"
          value={stats.data?.today_due_count ?? 0}
          hint={`高频错题 ${stats.data?.high_frequency_count ?? 0}`}
          tone="warning"
          loading={stats.isLoading}
        />
      </MetricStrip>

      <MistakesFilters
        filters={filters}
        subjects={flatSubjects}
        onChange={updateFilters}
        onReset={() => updateFilters({})}
      />

      {view === "task" ? (
        taskFlow.isLoading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((item) => (
              <div
                key={item}
                className="h-36 animate-pulse rounded-[18px] bg-muted motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : taskFlow.isError ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive-light px-4 py-6 text-center text-xs text-destructive">
            任务流加载失败，请稍后重试。
          </div>
        ) : (taskFlow.data?.groups.length ?? 0) === 0 ? (
          <EmptyMistakes onStart={() => router.push("/practice")} />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                共 {taskFlow.data?.summary.total_count ?? 0} 条错题，其中今日到期{" "}
                {taskFlow.data?.summary.today_due_count ?? 0} 条
              </span>
              <span>
                已掌握 {taskFlow.data?.summary.mastered_count ?? 0} 条
              </span>
            </div>
            {taskFlow.data?.groups.map((group) => (
              <TaskFlowGroup
                key={group.key}
                title={group.title}
                total={group.total}
                items={group.items}
                onOpen={setDetailId}
                onRedo={handleRedo}
                onViewAll={() => changeView("all")}
              />
            ))}
          </div>
        )
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setBatchMode((current) => !current);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  batchMode
                    ? "border-primary/35 bg-accent text-accent-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {batchMode ? "退出批量" : "批量管理"}
              </button>
              {batchMode ? (
                <>
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {selectedIds.size === visibleItems.length && visibleItems.length > 0
                      ? "取消全选"
                      : "全选本页"}
                  </button>
                  <span className="text-[11px] text-muted-foreground">
                    已选 {selectedIds.size} / {visibleItems.length}
                  </span>
                </>
              ) : null}
            </div>
            <span className="text-[11px] text-muted-foreground">
              共 {list.data?.total ?? 0} 条
            </span>
          </div>

          {batchMode && selectedIds.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/20 bg-accent/40 p-2.5">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() =>
                  void runBatch("mark_mastered", Array.from(selectedIds))
                }
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                标记掌握
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={() =>
                  void runBatch("unmark_mastered", Array.from(selectedIds))
                }
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                取消掌握
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleBatchRedo}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                重练所选
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setConfirmBatch("remove_from_book")}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-destructive/30 bg-card px-3 text-xs text-destructive hover:bg-destructive-light disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                移出错题本
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                清除选择
              </button>
            </div>
          ) : null}

          {list.isLoading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-28 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : list.isError ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive-light px-4 py-6 text-center text-xs text-destructive">
              错题加载失败，请稍后重试。
            </div>
          ) : (list.data?.items.length ?? 0) === 0 ? (
            <EmptyMistakes onStart={() => router.push("/practice")} filtered={Object.keys(filters).some((key) => Boolean(filters[key as keyof WrongQuestionFilters]))} />
          ) : (
            <>
              <MistakeList
                items={list.data?.items ?? []}
                selectedIds={selectedIds}
                batchMode={batchMode}
                onToggleSelect={toggleSelect}
                onOpen={setDetailId}
                onRedo={handleRedo}
              />
              {totalPages > 1 ? (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => {
                      setSelectedIds(new Set());
                      setPage((current) => Math.max(1, current - 1));
                    }}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs text-foreground disabled:opacity-45"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    上一页
                  </button>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => {
                      setSelectedIds(new Set());
                      setPage((current) => current + 1);
                    }}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs text-foreground disabled:opacity-45"
                  >
                    下一页
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </>
          )}
        </section>
      )}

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
    <div className="rounded-[18px] border border-dashed border-border px-4 py-12 text-center">
      <CircleAlert
        className="mx-auto h-7 w-7 text-muted-foreground/60"
        aria-hidden="true"
      />
      <p className="mt-3 text-sm font-semibold text-foreground">
        {filtered ? "没有符合筛选条件的错题" : "还没有错题"}
      </p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {filtered
          ? "可以扩大日期范围或重置筛选条件。"
          : "完成练习后，答错的题目会自动进入错题本。"}
      </p>
      {!filtered ? (
        <button
          type="button"
          onClick={onStart}
          className="mt-4 inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground"
        >
          去练习
        </button>
      ) : null}
    </div>
  );
}