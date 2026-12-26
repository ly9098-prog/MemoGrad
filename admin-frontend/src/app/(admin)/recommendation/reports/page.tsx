"use client";

import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Database,
  FileQuestion,
  FileSearch,
  Flame,
  Gauge,
  GitBranch,
  History,
  Inbox,
  Network,
  RefreshCw,
  Repeat2,
  RouteOff,
  SearchX,
  ShieldAlert,
  Unplug,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { DataTable } from "@/components/data-table/data-table";
import { Drawer } from "@/components/ui/drawer";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  ManagementPage,
  ManagementPageHeader,
  ManagementPanel,
  ManagementSkeletonRows,
  StatusBadge,
} from "@/components/admin/management-ui";
import {
  GuidancePopover,
  RecommendationMetricGrid,
  WarningChips,
  type RecommendationMetricItem,
} from "../_components/recommendation-ui";
import { apiRequest } from "@/lib/api/client";
import {
  formatPercent,
  sceneLabel,
  strategyLabel,
} from "@/lib/recommendation-display";
import type {
  HealthReportResponse,
  KnowledgeQualityReport,
  RecommendationQualityReport,
} from "@/lib/api/types";

const QUALITY_SUMMARY_LABELS: Record<string, string> = {
  total_logs_30d: "30天推荐日志",
  recent_logs_7d: "近7天日志",
  hot_question_count: "热门题目数",
  fallback_ratio: "兜底比例",
  avg_similarity: "平均相似度",
};

const KNOWLEDGE_SUMMARY_LABELS: Record<string, string> = {
  total_knowledge_points: "知识点总数",
  total_edges: "知识边总数",
  isolated_count: "孤立知识点",
  no_question_count: "无题知识点",
  low_confidence_edge_count: "低置信度边",
  cycle_count: "前驱循环",
};

const RATIO_KEYS = new Set([
  "fallback_rate",
  "low_similarity_rate",
  "fallback_ratio",
  "avg_similarity",
  "similarity",
]);

const DICT_COLUMN_LABELS: Record<string, string> = {
  scene: "场景",
  count: "数量",
  strategy: "策略",
  error_count: "错误数",
  question_id: "题目ID",
  recommend_count: "推荐次数",
  fallback_ratio: "兜底率",
  log_id: "日志ID",
  similarity: "相似度",
  knowledge_point_id: "知识点ID",
  name: "名称",
  subject_code: "科目代码",
  subject_name: "科目",
  subject_id: "科目ID",
  question_count: "题量",
};

function CountValue({ value }: { value: unknown }) {
  const numeric = Number(value);
  if (value == null || !Number.isFinite(numeric)) return <span>—</span>;
  return (
    <AnimatedNumber
      value={numeric}
      format={{ maximumFractionDigits: 0 }}
    />
  );
}

function RateValue({ value }: { value: unknown }) {
  const numeric = Number(value);
  if (value == null || !Number.isFinite(numeric)) return <span>—</span>;
  return (
    <AnimatedNumber
      value={numeric}
      format={{
        style: "percent",
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }}
    />
  );
}

function formatDictValue(key: string, value: unknown): string {
  if (value == null) return "—";
  if (key === "scene" && typeof value === "string") return sceneLabel(value);
  if (key === "strategy" && typeof value === "string") return strategyLabel(value);
  if (typeof value === "number") {
    if (RATIO_KEYS.has(key)) return formatPercent(value);
    return Number.isInteger(value)
      ? value.toLocaleString("zh-CN")
      : value.toFixed(4);
  }
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function healthMetricItems(h: HealthReportResponse): RecommendationMetricItem[] {
  const vectorFailureRate =
    h.total_recommendation_logs > 0
      ? h.vector_recall_failure_count / h.total_recommendation_logs
      : 0;

  return [
    {
      label: "推荐日志总数",
      value: <CountValue value={h.total_recommendation_logs} />,
      icon: <Database className="h-3.5 w-3.5" />,
    },
    {
      label: "兜底率",
      value: <RateValue value={h.fallback_rate} />,
      tone: h.fallback_rate > 0.7 ? "danger" : h.fallback_rate > 0.3 ? "warning" : "default",
      icon: <Repeat2 className="h-3.5 w-3.5" />,
    },
    {
      label: "空推荐数",
      value: <CountValue value={h.empty_recommendation_count} />,
      tone: h.empty_recommendation_count > 0 ? "warning" : "default",
      icon: <Inbox className="h-3.5 w-3.5" />,
    },
    {
      label: "低相似率",
      value: <RateValue value={h.low_similarity_rate} />,
      tone: h.low_similarity_rate > 0.5 ? "danger" : h.low_similarity_rate > 0.3 ? "warning" : "default",
      icon: <Gauge className="h-3.5 w-3.5" />,
    },
    {
      label: "策略解析失败",
      value: <CountValue value={h.strategy_resolve_failed_count} />,
      tone: h.strategy_resolve_failed_count > 0 ? "warning" : "default",
      icon: <ShieldAlert className="h-3.5 w-3.5" />,
    },
    {
      label: "实验分配用户",
      value: <CountValue value={h.experiment_assignment_count} />,
      icon: <Flame className="h-3.5 w-3.5" />,
    },
    {
      label: "向量召回失败",
      value: <CountValue value={h.vector_recall_failure_count} />,
      tone:
        vectorFailureRate > 0.3
          ? "danger"
          : h.vector_recall_failure_count > 0
            ? "warning"
            : "default",
      icon: <SearchX className="h-3.5 w-3.5" />,
    },
    {
      label: "知识路径为空",
      value: <CountValue value={h.knowledge_path_empty_count} />,
      tone: h.knowledge_path_empty_count > 0 ? "danger" : "default",
      icon: <RouteOff className="h-3.5 w-3.5" />,
    },
  ];
}

function qualityMetricItems(
  summary: Record<string, unknown> | undefined,
): RecommendationMetricItem[] {
  const icons: Record<string, ReactNode> = {
    total_logs_30d: <Database className="h-3.5 w-3.5" />,
    recent_logs_7d: <History className="h-3.5 w-3.5" />,
    hot_question_count: <Flame className="h-3.5 w-3.5" />,
    fallback_ratio: <Repeat2 className="h-3.5 w-3.5" />,
    avg_similarity: <Gauge className="h-3.5 w-3.5" />,
  };

  return Object.entries(summary ?? {}).map(([key, value]) => {
    const rate = RATIO_KEYS.has(key);
    const numeric = Number(value);
    const tone: RecommendationMetricItem["tone"] =
      key === "fallback_ratio" && Number.isFinite(numeric) && numeric > 0.7
        ? "danger"
        : (key === "fallback_ratio" && Number.isFinite(numeric) && numeric > 0.5) ||
            (key === "avg_similarity" && Number.isFinite(numeric) && numeric < 0.3)
          ? "warning"
          : "default";
    return {
      label: QUALITY_SUMMARY_LABELS[key] ?? key,
      value: rate ? <RateValue value={value} /> : <CountValue value={value} />,
      tone,
      icon: icons[key],
    };
  });
}

function knowledgeMetricItems(
  summary: Record<string, unknown> | undefined,
): RecommendationMetricItem[] {
  const icons: Record<string, ReactNode> = {
    total_knowledge_points: <Network className="h-3.5 w-3.5" />,
    total_edges: <GitBranch className="h-3.5 w-3.5" />,
    isolated_count: <Unplug className="h-3.5 w-3.5" />,
    no_question_count: <FileQuestion className="h-3.5 w-3.5" />,
    low_confidence_edge_count: <ShieldAlert className="h-3.5 w-3.5" />,
    cycle_count: <Repeat2 className="h-3.5 w-3.5" />,
  };

  return Object.entries(summary ?? {}).map(([key, value]) => ({
    label: KNOWLEDGE_SUMMARY_LABELS[key] ?? key,
    value: <CountValue value={value} />,
    tone: key === "cycle_count" && Number(value) > 0 ? "danger" : "default",
    icon: icons[key],
  }));
}

function ReportTableSection({
  title,
  rows,
  icon,
}: {
  title: string;
  rows: Record<string, unknown>[] | undefined;
  icon: ReactNode;
}) {
  if (!rows || rows.length === 0) return null;

  const firstRow = rows[0] ?? {};
  const columns = Object.keys(firstRow).map((key) => ({
    id: key,
    header: DICT_COLUMN_LABELS[key] ?? key,
    accessorKey: key,
    align: typeof firstRow[key] === "number" ? ("right" as const) : undefined,
    cell: ({ row }: { row: { original: Record<string, unknown> } }) =>
      formatDictValue(key, row.original[key]),
  }));

  return (
    <section className="border-t border-border/60">
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
          {icon}
          {title}
        </div>
        <StatusBadge tone="neutral">{rows.length} 条</StatusBadge>
      </div>
      <DataTable<Record<string, unknown>>
        className="rounded-none border-0 bg-transparent"
        data={rows}
        columns={columns}
        enableSorting
        caption={`${title}数据表`}
        emptyText="无数据"
      />
    </section>
  );
}

function ReportMetrics({
  items,
}: {
  items: RecommendationMetricItem[];
}) {
  if (items.length === 0) return null;
  return (
    <RecommendationMetricGrid
      className={items.length > 6 ? "xl:grid-cols-4" : "xl:grid-cols-3"}
      items={items}
    />
  );
}

function PanelStatus({ warnings }: { warnings: string[] | undefined }) {
  const count = warnings?.length ?? 0;
  return (
    <StatusBadge tone={count > 0 ? "danger" : "success"}>
      {count > 0 ? `${count} 项告警` : "无告警"}
    </StatusBadge>
  );
}

export default function RecommendationReportsPage() {
  const health = useQuery({
    queryKey: ["recommendation", "reports", "health"],
    queryFn: () => apiRequest<HealthReportResponse>("/recommendation/health-report"),
  });
  const quality = useQuery({
    queryKey: ["recommendation", "reports", "quality"],
    queryFn: () => apiRequest<RecommendationQualityReport>("/recommendation/quality-report"),
  });
  const knowledge = useQuery({
    queryKey: ["recommendation", "reports", "knowledge-quality"],
    queryFn: () => apiRequest<KnowledgeQualityReport>("/recommendation/knowledge-quality-report"),
  });

  const [viewQuestion, setViewQuestion] = useState<Record<string, unknown> | null>(null);

  const h = health.data;
  const extraQuestionEntries = Object.entries(viewQuestion ?? {}).filter(
    ([key]) => !["question_id", "question_title"].includes(key),
  );

  return (
    <ManagementPage className="space-y-5">
      <ManagementPageHeader
        icon={<FileSearch className="h-5 w-5" />}
        title="推荐报表"
        description="只读查看推荐健康度、推荐质量与知识图谱质量。"
        actions={
          health.isFetching || quality.isFetching || knowledge.isFetching ? (
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" /> 加载中…
            </span>
          ) : null
        }
        meta={
          <>
            <StatusBadge tone="primary">只读诊断</StatusBadge>
            <span>数据来自现有健康检查与质量报告接口</span>
            <GuidancePopover label="报表说明" title="报表数据范围">
              健康度覆盖推荐日志、兜底、策略解析与向量召回；推荐质量与知识图谱质量分别用于定位题目标注和关系结构异常。
            </GuidancePopover>
          </>
        }
      />

      {health.isLoading && !h ? (
        <ManagementPanel contentClassName="p-0">
          <ManagementSkeletonRows rows={3} />
        </ManagementPanel>
      ) : null}

      {h && (
        <ManagementPanel
          title="健康度"
          description="推荐日志、兜底、策略解析与向量召回的整体运行状态。"
          icon={<FileSearch className="h-4 w-4" />}
          actions={<PanelStatus warnings={h.warnings} />}
          contentClassName="p-0"
        >
          <ReportMetrics items={healthMetricItems(h)} />
          <WarningChips warnings={h.warnings} />
          <ReportTableSection
            title="兜底场景 Top"
            icon={<Repeat2 className="h-4 w-4 text-primary" aria-hidden="true" />}
            rows={h.top_fallback_scenes}
          />
          <ReportTableSection
            title="出错策略 Top"
            icon={<ShieldAlert className="h-4 w-4 text-primary" aria-hidden="true" />}
            rows={h.top_error_strategies}
          />
        </ManagementPanel>
      )}

      {quality.data && (
        <ManagementPanel
          title="推荐质量"
          description="观察推荐覆盖、相似度和兜底比例，并定位高频异常场景。"
          actions={<PanelStatus warnings={quality.data.warnings} />}
          contentClassName="p-0"
        >
          <ReportMetrics items={qualityMetricItems(quality.data.summary)} />
          <WarningChips warnings={quality.data.warnings} />
          {quality.data.hot_questions && quality.data.hot_questions.length > 0 && (
            <section className="border-t border-border/60">
              <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                  <Flame className="h-4 w-4 text-primary" aria-hidden="true" />
                  热门题目
                </div>
                <StatusBadge tone="neutral">{quality.data.hot_questions.length} 条</StatusBadge>
              </div>
              <DataTable<Record<string, unknown>>
                className="rounded-none border-0 bg-transparent"
                data={quality.data.hot_questions}
                enableSorting
                caption="推荐热门题目列表"
                emptyText="无数据"
                columns={[
                  {
                    id: "question_title",
                    header: "题目名称",
                    accessorKey: "question_title",
                    cell: ({ row }) => {
                      const title = String(row.original.question_title ?? "");
                      const fallback = `#${row.original.question_id ?? ""}`;
                      return (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setViewQuestion(row.original)}
                          className="h-auto max-w-[360px] justify-start whitespace-normal px-0 py-0 text-left text-[12px] font-medium leading-5 text-primary hover:bg-transparent hover:text-primary-hover"
                          title={title || fallback}
                        >
                          <span className="line-clamp-1">{title || fallback}</span>
                        </Button>
                      );
                    },
                  },
                  {
                    id: "question_id",
                    header: "题目ID",
                    accessorKey: "question_id",
                    align: "right",
                    cell: ({ row }) => (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        #{String(row.original.question_id ?? "")}
                      </span>
                    ),
                  },
                  {
                    id: "recommend_count",
                    header: "推荐次数",
                    accessorKey: "recommend_count",
                    align: "right",
                    cell: ({ row }) => (
                      <span className="font-mono text-[11px] tabular-nums">
                        {Number(row.original.recommend_count ?? 0).toLocaleString("zh-CN")}
                      </span>
                    ),
                  },
                ]}
              />
            </section>
          )}
          <ReportTableSection
            title="高兜底场景"
            icon={<Repeat2 className="h-4 w-4 text-primary" aria-hidden="true" />}
            rows={quality.data.high_fallback_scenes}
          />
          <ReportTableSection
            title="低相似样本"
            icon={<Gauge className="h-4 w-4 text-primary" aria-hidden="true" />}
            rows={quality.data.low_similarity_samples}
          />
        </ManagementPanel>
      )}

      {knowledge.data && (
        <ManagementPanel
          title="知识图谱质量"
          description="检查知识点连接、孤立节点与前驱循环，避免推荐路径失真。"
          actions={<PanelStatus warnings={knowledge.data.warnings} />}
          contentClassName="p-0"
        >
          <ReportMetrics items={knowledgeMetricItems(knowledge.data.summary)} />
          <WarningChips warnings={knowledge.data.warnings} />
          <ReportTableSection
            title="孤立知识点"
            icon={<Unplug className="h-4 w-4 text-primary" aria-hidden="true" />}
            rows={knowledge.data.isolated_knowledge_points}
          />
          <ReportTableSection
            title="低题量知识点"
            icon={<BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />}
            rows={knowledge.data.low_question_count_points}
          />
        </ManagementPanel>
      )}

      {!health.isLoading && !health.data && (
        <ManagementPanel variant="quiet" contentClassName="p-0">
          <EmptyState>
            <FileSearch className="mx-auto mb-2 h-6 w-6" />
            暂无健康报告数据（可能推荐日志为空）
          </EmptyState>
        </ManagementPanel>
      )}

      <Drawer
        open={viewQuestion != null}
        onClose={() => setViewQuestion(null)}
        title="题目详情"
        ariaLabel="题目详情"
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="primary">热门题目</StatusBadge>
          <span className="font-mono text-[11px] text-muted-foreground">
            #{String(viewQuestion?.question_id ?? "")}
          </span>
        </div>
        <div className="mt-4 rounded-[14px] border border-border/70 bg-secondary/25 p-4">
          <p className="text-[11px] font-semibold text-muted-foreground">题干</p>
          <div className="mt-2 whitespace-pre-wrap text-sm leading-7 text-foreground">
            {String(viewQuestion?.question_title ?? "暂无题干") || "暂无题干"}
          </div>
        </div>
        {extraQuestionEntries.length > 0 ? (
          <div className="mt-4 grid grid-cols-2 gap-2">
            {extraQuestionEntries.map(([key, value]) => (
              <div
                key={key}
                className="rounded-[12px] border border-border/70 bg-card p-3"
              >
                <div className="text-[10px] text-muted-foreground">
                  {DICT_COLUMN_LABELS[key] ?? key}
                </div>
                <div className="mt-1 break-all font-mono text-xs font-semibold text-foreground">
                  {formatDictValue(key, value)}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </Drawer>
    </ManagementPage>
  );
}
