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
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/admin/management-ui";
import {
  LearnerEmpty,
  LearnerMetricBand,
  LearnerPageHeader,
  LearnerSegmented,
  LearnerSurface,
} from "../ui/learner-ui";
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
      <LearnerPageHeader
        eyebrow="错题本"
        title="把错题变成得分点"
        description="按科目、错因和知识点筛选，标记掌握状态，或把错题重新组卷练习。"
        actions={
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
        }
      />

      <LearnerSurface>
        <LearnerMetricBand>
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
        </LearnerMetricBand>

        <MistakesFilters
        filters={filters}
        subjects={flatSubjects}
        onChange={updateFilters}
        onReset={() => updateFilters({})}
      />

      {view === "task" ? (
        taskFlow.isLoading ? (
          <div className="border-t border-border/60">
            {[0, 1, 2].map((item) => (
              <div
                key={item}
                className="h-28 animate-pulse border-t border-border/60 bg-secondary/30 motion-reduce:animate-none first:border-t-0"
              />
            ))}
          </div>
        ) : taskFlow.isError ? (
          <p className="border-t border-border/60 px-5 py-8 text-center text-xs text-destructive">
            任务流加载失败，请稍后重试。
          </p>
        ) : taskFlowGroups.length === 0 ? (
          <div className="border-t border-border/60">
            <EmptyMistakes onStart={() => router.push("/practice")} />
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-secondary/20 px-5 py-2.5 text-[11px] leading-5 text-muted-foreground sm:px-6">
              <span>
                共 {taskFlow.data?.summary.total_count ?? 0} 条错题，其中今日到期{" "}
                {taskFlow.data?.summary.today_due_count ?? 0} 条
              </span>
              <span>已掌握 {taskFlow.data?.summary.mastered_count ?? 0} 条</span>
            </div>
            {taskFlowGroups.map((group) => (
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
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-5 py-3 sm:px-6">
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
              {batchMode ? (
                <>
                  <Button type="button" variant="ghost" size="sm" onClick={toggleSelectAll}>
                    {selectedIds.size === visibleItems.length && visibleItems.length > 0
                      ? "取消全选"
                      : "全选本页"}
                  </Button>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    已选 {selectedIds.size} / {visibleItems.length}
                  </span>
                </>
              ) : null}
            </div>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              共 {list.data?.total ?? 0} 条
            </span>
          </div>

          {batchMode && selectedIds.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-accent/25 px-5 py-2.5 sm:px-6">
              <Button
                type="button"
                variant="success"
                size="sm"
                disabled={actionLoading}
                onClick={() => void runBatch("mark_mastered", Array.from(selectedIds))}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                标记掌握
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={actionLoading}
                onClick={() => void runBatch("unmark_mastered", Array.from(selectedIds))}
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
                <RotateCcw className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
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
            <div className="border-t border-border/60">
              {[0, 1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-28 animate-pulse border-t border-border/60 bg-secondary/30 motion-reduce:animate-none first:border-t-0"
                />
              ))}
            </div>
          ) : list.isError ? (
            <p className="border-t border-border/60 px-5 py-8 text-center text-xs text-destructive">
              错题加载失败，请稍后重试。
            </p>
          ) : (list.data?.items.length ?? 0) === 0 ? (
            <div className="border-t border-border/60">
                <EmptyMistakes
                onStart={() => router.push("/practice")}
                filtered={Object.keys(filters).some((key) => Boolean(filters[key as keyof WrongQuestionFilters]))}
              />
            </div>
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
      </LearnerSurface>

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