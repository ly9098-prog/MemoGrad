"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarRange,
  Eye,
  PenLine,
  Play,
  RefreshCw,
  RotateCcw,
  Target,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table/data-table";
import {
  EmptyState,
  ManagementPage,
  ManagementPageHeader,
  ManagementPanel,
  ManagementProgress,
  ManagementSkeletonRows,
  StatusBadge,
} from "@/components/admin/management-ui";
import {
  DateRangePicker,
  type DateRangePreset,
} from "@/components/ui/date-range-picker";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { MessageToast } from "@/components/ui/message-toast";
import {
  GuidancePopover,
  RecommendationMetricGrid,
} from "../_components/recommendation-ui";
import { cn } from "@/lib/utils";
import { apiRequest, toQuery } from "@/lib/api/client";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuthStore } from "@/lib/auth/auth-store";
import { hasPermission } from "@/lib/permissions/permissions";
import { chinaDateString } from "@/lib/time";
import type { MetricsAggregateResponse, MetricsBackfillResponse, RecommendationMetricsDaily } from "@/lib/api/types";
import {
  formatPercent,
  formatSigned,
  sceneLabel,
  strategyLabel,
  summarizeMetrics,
} from "@/lib/recommendation-display";

function todayISO(): string {
  return chinaDateString();
}

function daysAgoISO(days: number): string {
  return chinaDateString(-days);
}

function buildRangePresets(): DateRangePreset[] {
  const to = todayISO();
  return [
    { label: "近 7 天", from: daysAgoISO(6), to },
    { label: "近 30 天", from: daysAgoISO(30), to },
    { label: "近 90 天", from: daysAgoISO(90), to },
  ];
}

export default function RecommendationMetricsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canWrite = hasPermission(permissions, "question:write");
  const queryClient = useQueryClient();

  const [dateFrom, setDateFrom] = useState(daysAgoISO(30));
  const [dateTo, setDateTo] = useState(todayISO());
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "success" | "danger";
  } | null>(null);

  const metrics = useQuery({
    queryKey: ["recommendation", "metrics", dateFrom, dateTo],
    queryFn: () =>
      apiRequest<RecommendationMetricsDaily[]>(
        `/recommendation/metrics${toQuery({ date_from: dateFrom, date_to: dateTo })}`,
      ),
  });

  const notify = (message: string, tone: "success" | "danger" = "success") => {
    setFeedback({ message, tone });
  };

  const aggregateMutation = useMutation({
    mutationFn: () =>
      apiRequest<MetricsAggregateResponse>("/recommendation/metrics/aggregate", { method: "POST", body: JSON.stringify({}) }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["recommendation", "metrics"] });
      notify(`聚合完成：date=${data.target_date} rows=${data.aggregated_rows}`);
    },
    onError: (e) => notify(getErrorMessage(e), "danger"),
  });

  const backfillMutation = useMutation({
    mutationFn: () =>
      apiRequest<MetricsBackfillResponse>("/recommendation/metrics/backfill", {
        method: "POST",
        body: JSON.stringify({ date_from: dateFrom, date_to: dateTo }),
      }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["recommendation", "metrics"] });
      notify(
        `补跑完成：成功 ${data.success_dates.length} 天，失败 ${data.failed_dates.length} 天${data.errors.length ? "（" + data.errors[0] + "）" : ""}`,
      );
    },
    onError: (e) => notify(getErrorMessage(e), "danger"),
  });

  const rows = metrics.data ?? [];
  const summary = summarizeMetrics(rows);

  return (
    <ManagementPage className="space-y-5">
      <ManagementPageHeader
        icon={<BarChart3 className="h-5 w-5" />}
        title="推荐每日指标"
        description="按日期、科目、场景与策略聚合推荐日志，比较正确率、完成率与掌握度提升。"
        actions={
          canWrite ? (
            <>
              <Button variant="secondary" className="min-w-28" onClick={() => aggregateMutation.mutate()} disabled={aggregateMutation.isPending}>
                <Play className="h-4 w-4" />
                {aggregateMutation.isPending ? "聚合中…" : "聚合今天"}
              </Button>
              <Button variant="secondary" className="min-w-28" onClick={() => backfillMutation.mutate()} disabled={backfillMutation.isPending}>
                <RotateCcw className="h-4 w-4" />
                {backfillMutation.isPending ? "补跑中…" : "补跑区间"}
              </Button>
            </>
          ) : null
        }
        meta={
          <>
            <StatusBadge tone="primary">区间聚合</StatusBadge>
            <span>「聚合今天」由服务端确定目标日期</span>
            <GuidancePopover label="指标口径" title="如何比较策略效果">
              平均推荐分适合观察同一策略调参前后的变化；跨策略效果优先比较正确率、完成率和掌握度提升。
            </GuidancePopover>
          </>
        }
      />

      <section className="admin-filter-surface rounded-[18px] p-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <DateRangePicker
            from={dateFrom}
            to={dateTo}
            onChange={({ from, to }) => {
              setDateFrom(from);
              setDateTo(to);
            }}
            dateLabel="指标区间"
            presets={buildRangePresets()}
            className="h-10 sm:w-[300px]"
          />
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {metrics.isFetching ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-label="正在刷新指标" />
            ) : (
              <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {metrics.isFetching ? "正在加载区间指标…" : `当前区间 ${rows.length} 条记录`}
            </span>
          </div>
        </div>
      </section>

      {rows.length > 0 ? (
        <RecommendationMetricGrid
          className="xl:grid-cols-4"
          items={[
            {
              label: "覆盖天数",
              value: <AnimatedNumber value={summary.dayCount} format={{ maximumFractionDigits: 0 }} />,
              icon: <CalendarRange className="h-3.5 w-3.5" />,
            },
            {
              label: "曝光总量",
              value: <AnimatedNumber value={summary.exposure} format={{ maximumFractionDigits: 0 }} />,
              tone: "accent",
              icon: <Eye className="h-3.5 w-3.5" />,
            },
            {
              label: "答题总量",
              value: <AnimatedNumber value={summary.answers} format={{ maximumFractionDigits: 0 }} />,
              icon: <PenLine className="h-3.5 w-3.5" />,
            },
            {
              label: "整体正确率",
              value:
                summary.accuracy == null ? (
                  "—"
                ) : (
                  <AnimatedNumber
                    value={summary.accuracy}
                    format={{
                      style: "percent",
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }}
                  />
                ),
              icon: <Target className="h-3.5 w-3.5" />,
            },
          ]}
        />
      ) : null}

      <ManagementPanel
        title="区间明细"
        description="按日期、科目、场景与策略查看聚合结果。"
        icon={<BarChart3 className="h-4 w-4" />}
        actions={
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {rows.length > 0 ? <StatusBadge tone="neutral">{rows.length} 条记录</StatusBadge> : null}
            {metrics.isFetching ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-label="正在刷新指标" />
            ) : null}
          </div>
        }
        contentClassName="p-0"
      >
        {metrics.isLoading && rows.length === 0 ? (
          <ManagementSkeletonRows rows={4} />
        ) : metrics.isError ? (
          <EmptyState>区间指标加载失败，请稍后重试。</EmptyState>
        ) : (
          <DataTable<RecommendationMetricsDaily>
            className="rounded-none border-0 bg-transparent"
            data={rows}
            enableSorting
            caption="推荐每日指标明细"
            emptyText="该区间暂无指标，点击「聚合今天」或「补跑区间」生成"
            columns={[
              {
                id: "date",
                header: "日期",
                accessorKey: "date",
                cell: ({ row }) => (
                  <span className="whitespace-nowrap font-mono text-[11px] text-foreground">
                    {row.original.date}
                  </span>
                ),
              },
              {
                id: "subject",
                header: "科目",
                accessorKey: "subject_code",
                cell: ({ row }) => (
                  <div className="min-w-[88px]">
                    <p className="font-medium text-foreground">
                      {row.original.subject_name ||
                        row.original.subject_code ||
                        `#${row.original.subject_id}`}
                    </p>
                    {row.original.subject_name && row.original.subject_code ? (
                      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {row.original.subject_code}
                      </p>
                    ) : null}
                  </div>
                ),
              },
              {
                id: "sceneStrategy",
                header: "场景与策略",
                accessorKey: "scene",
                cell: ({ row }) => (
                  <div className="min-w-[130px]">
                    <StatusBadge tone="neutral">
                      {sceneLabel(row.original.scene)}
                    </StatusBadge>
                    <p
                      className="mt-1 truncate font-mono text-[10px] text-muted-foreground"
                      title={row.original.strategy}
                    >
                      {strategyLabel(row.original.strategy)}
                    </p>
                  </div>
                ),
              },
              {
                id: "variant",
                header: "分组",
                accessorKey: "variant_key",
                cell: ({ row }) =>
                  row.original.variant_key ? (
                    <StatusBadge tone="primary">{row.original.variant_key}</StatusBadge>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  ),
              },
              {
                id: "exposure",
                header: "曝光",
                accessorKey: "exposure_count",
                align: "right",
                cell: ({ row }) => (
                  <span className="font-medium tabular-nums">
                    {Number(row.original.exposure_count).toLocaleString("zh-CN")}
                  </span>
                ),
              },
              {
                id: "click",
                header: "点击 / CTR",
                accessorKey: "click_count",
                align: "right",
                cell: ({ row }) => (
                  <div className="min-w-[72px]">
                    <div className="font-medium tabular-nums">
                      {Number(row.original.click_count).toLocaleString("zh-CN")}
                    </div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      CTR {formatPercent(row.original.ctr)}
                    </div>
                  </div>
                ),
              },
              {
                id: "answer",
                header: "答题 / 正确",
                accessorKey: "answer_count",
                align: "right",
                cell: ({ row }) => (
                  <div className="min-w-[78px]">
                    <div className="font-medium tabular-nums">
                      {Number(row.original.answer_count).toLocaleString("zh-CN")} /{" "}
                      {Number(row.original.correct_count).toLocaleString("zh-CN")}
                    </div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      错误 {Number(row.original.wrong_count).toLocaleString("zh-CN")}
                    </div>
                  </div>
                ),
              },
              {
                id: "score",
                header: "推荐分",
                accessorKey: "avg_recommend_score",
                align: "right",
                cell: ({ row }) => (
                  <span className="font-mono text-[11px] tabular-nums text-foreground">
                    {row.original.avg_recommend_score.toFixed(1)}
                  </span>
                ),
              },
              {
                id: "masteryDelta",
                header: "掌握提升",
                accessorKey: "avg_mastery_delta",
                align: "right",
                cell: ({ row }) => {
                  const delta = row.original.avg_mastery_delta;
                  return (
                    <span
                      className={cn(
                        "font-mono text-[11px] font-medium tabular-nums",
                        delta == null
                          ? "text-muted-foreground"
                          : delta >= 0
                            ? "text-success"
                            : "text-destructive",
                      )}
                    >
                      {formatSigned(delta)}
                    </span>
                  );
                },
              },
              {
                id: "completion",
                header: "完成率",
                accessorKey: "completion_rate",
                align: "right",
                cell: ({ row }) => {
                  const rate = Math.max(0, Math.min(1, Number(row.original.completion_rate) || 0));
                  return (
                    <div className="ml-auto w-20">
                      <div className="text-right font-medium tabular-nums text-foreground">
                        {formatPercent(rate)}
                      </div>
                      <ManagementProgress
                        className="mt-1"
                        value={rate * 100}
                        tone="accent"
                      />
                    </div>
                  );
                },
              },
              {
                id: "accuracy",
                header: "正确率",
                accessorKey: "accuracy",
                align: "right",
                cell: ({ row }) => {
                  const rate = Math.max(0, Math.min(1, Number(row.original.accuracy) || 0));
                  return (
                    <div className="ml-auto w-20">
                      <div className="text-right font-medium tabular-nums text-foreground">
                        {formatPercent(rate)}
                      </div>
                      <ManagementProgress
                        className="mt-1"
                        value={rate * 100}
                        tone="success"
                      />
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </ManagementPanel>

      <MessageToast
        message={feedback?.message ?? null}
        tone={feedback?.tone}
        onClose={() => setFeedback(null)}
      />
    </ManagementPage>
  );
}
