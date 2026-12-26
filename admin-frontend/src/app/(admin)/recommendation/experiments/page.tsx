"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Flag,
  FlaskConical,
  GitCompareArrows,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table/data-table";
import {
  EmptyState,
  FieldLabel,
  ManagementPage,
  ManagementPageHeader,
  ManagementPanel,
  ManagementSkeletonRows,
  StatusBadge,
} from "@/components/admin/management-ui";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/components/ui/drawer";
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
import type { ExperimentCreate, RecommendationExperiment, VariantComparisonResponse } from "@/lib/api/types";
import { parseExperimentVariants, buildExperimentPayload } from "@/lib/recommendation-experiment-utils";
import {
  EXPERIMENT_STATUS_META,
  formatPercent,
  formatSigned,
  sceneLabel,
  strategyLabel,
} from "@/lib/recommendation-display";

const SCENE_OPTIONS = [
  { value: "practice_smart", label: "智能刷题" },
  { value: "similar", label: "相似题（暂未接入实验分流）", disabled: true },
  { value: "knowledge_path", label: "知识路径（暂未接入实验分流）", disabled: true },
];

// 分组 JSON 快捷填入模板（strategy 需为智能刷题引擎识别的值）
const VARIANT_PRESETS: { label: string; json: string }[] = [
  {
    label: "推荐：原薄弱 vs 图谱综合",
    json: `[{"key":"A","strategy":"weakness_vector","ratio":0.5},{"key":"B","strategy":"scored","ratio":0.5}]`,
  },
  {
    label: "对照：原薄弱 vs 纯路径",
    json: `[{"key":"A","strategy":"weakness_vector","ratio":0.5},{"key":"B","strategy":"path","ratio":0.5}]`,
  },
  {
    label: "A/B/C：薄弱/路径/图谱综合",
    json: `[{"key":"A","strategy":"weakness_vector","ratio":0.34},{"key":"B","strategy":"path","ratio":0.33},{"key":"C","strategy":"scored","ratio":0.33}]`,
  },
];

function todayISO(): string {
  return chinaDateString();
}

function daysAgoISO(days: number): string {
  return chinaDateString(-days);
}

export default function RecommendationExperimentsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canWrite = hasPermission(permissions, "question:write");
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [scene, setScene] = useState("practice_smart");
  const [variantsText, setVariantsText] = useState("");
  const [compareId, setCompareId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "success" | "danger";
  } | null>(null);

  const experiments = useQuery({
    queryKey: ["recommendation", "experiments"],
    queryFn: () => apiRequest<RecommendationExperiment[]>("/recommendation/experiments"),
  });

  const compare = useQuery({
    queryKey: ["recommendation", "experiments", "compare", compareId],
    enabled: compareId != null,
    queryFn: () =>
      apiRequest<VariantComparisonResponse>(
        `/recommendation/experiments/${compareId}/compare${toQuery({ date_from: daysAgoISO(30), date_to: todayISO() })}`,
      ),
  });

  const notify = (message: string, tone: "success" | "danger" = "success") => {
    setFeedback({ message, tone });
  };

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      apiRequest<RecommendationExperiment>(`/recommendation/experiments/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recommendation", "experiments"] });
      notify("实验状态已更新");
    },
    onError: (e) => notify(getErrorMessage(e), "danger"),
  });

  const safetyMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest<{ paused: boolean; reason: string | null }>(
        `/recommendation/experiments/${id}/safety-check${toQuery({ date_from: daysAgoISO(30), date_to: todayISO() })}`,
        { method: "POST" },
      ),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["recommendation", "experiments"] });
      notify(data.paused ? `已自动暂停：${data.reason ?? "错误率过高"}` : "安全检查通过，未触发暂停");
    },
    onError: (e) => notify(getErrorMessage(e), "danger"),
  });

  const createMutation = useMutation({
    mutationFn: (payload: ExperimentCreate) =>
      apiRequest<RecommendationExperiment>("/recommendation/experiments", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recommendation", "experiments"] });
      setCreateOpen(false);
      setName("");
      setVariantsText("");
      notify("实验已创建");
    },
    onError: (e) => notify(getErrorMessage(e), "danger"),
  });

  const submitCreate = () => {
    if (!name.trim()) {
      notify("请输入实验名称", "danger");
      return;
    }

    const result = parseExperimentVariants(variantsText);
    if (!result.ok) {
      notify(result.message, "danger");
      return;
    }

    const payload = buildExperimentPayload(name, scene, result.variants);
    if (!payload) {
      notify("请输入实验名称", "danger");
      return;
    }

    createMutation.mutate(payload);
  };

  const rows = experiments.data ?? [];
  const compareRow = compare.data;
  const compareExperiment = rows.find((row) => row.id === compareId);
  const variantPreview = variantsText.trim()
    ? parseExperimentVariants(variantsText)
    : null;

  const compareVariants = useMemo(() => {
    if (!compareRow) return [];
    return (compareRow.variants ?? []).map((v) => ({
      key: String(v.variant_key ?? "?"),
      exposure: Number(v.exposure_count ?? 0),
      answer: Number(v.answer_count ?? 0),
      accuracy: Number(v.accuracy ?? 0),
      completionRate: Number(v.completion_rate ?? 0),
      masteryDelta: v.avg_mastery_delta == null ? null : Number(v.avg_mastery_delta),
      ctr: Number(v.ctr ?? 0),
    }));
  }, [compareRow]);

  const statusCounts = {
    running: rows.filter((row) => row.status === "running").length,
    paused: rows.filter((row) => row.status === "paused").length,
    finished: rows.filter((row) => row.status === "finished").length,
  };

  return (
    <ManagementPage className="space-y-5">
      <ManagementPageHeader
        icon={<FlaskConical className="h-5 w-5" />}
        title="推荐 A/B 实验"
        description="以稳定 hash 分组运行推荐策略对比实验，并查看近 30 天核心指标。"
        actions={
          canWrite ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              新建实验
            </Button>
          ) : null
        }
        meta={
          <>
            <StatusBadge tone="primary">稳定 hash 分组</StatusBadge>
            <span>同一用户在同一实验中保持同一分组</span>
            <GuidancePopover label="分流说明" title="实验分流规则">
              当前运行时仅智能刷题场景解析 A/B 实验。建议以 weakness_vector 为 Control、scored（图谱综合推荐）为 Treatment。
            </GuidancePopover>
          </>
        }
      />

      {rows.length > 0 ? (
        <RecommendationMetricGrid
          className="xl:grid-cols-4"
          items={[
            {
              label: "全部实验",
              value: <AnimatedNumber value={rows.length} format={{ maximumFractionDigits: 0 }} />,
              tone: "accent",
              icon: <FlaskConical className="h-3.5 w-3.5" />,
            },
            {
              label: "运行中",
              value: <AnimatedNumber value={statusCounts.running} format={{ maximumFractionDigits: 0 }} />,
              tone: statusCounts.running > 0 ? "success" : "default",
              icon: <Play className="h-3.5 w-3.5" />,
            },
            {
              label: "已暂停",
              value: <AnimatedNumber value={statusCounts.paused} format={{ maximumFractionDigits: 0 }} />,
              tone: statusCounts.paused > 0 ? "warning" : "default",
              icon: <Pause className="h-3.5 w-3.5" />,
            },
            {
              label: "已结束",
              value: <AnimatedNumber value={statusCounts.finished} format={{ maximumFractionDigits: 0 }} />,
              icon: <Flag className="h-3.5 w-3.5" />,
            },
          ]}
        />
      ) : null}

      <ManagementPanel
        title="实验列表"
        description="启动、暂停或结束实验；点击「对比」查看近 30 天分组表现。"
        actions={
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {rows.length > 0 ? <StatusBadge tone="neutral">{rows.length} 个实验</StatusBadge> : null}
            {experiments.isFetching ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-label="正在刷新实验" />
            ) : null}
          </div>
        }
        contentClassName="p-0"
      >
        {experiments.isLoading && rows.length === 0 ? (
          <ManagementSkeletonRows rows={4} />
        ) : (
          <DataTable<RecommendationExperiment>
            className="rounded-none border-0 bg-transparent"
            data={rows}
            enableSorting
            caption="推荐 A/B 实验列表"
            emptyText="暂无实验，点击右上角「新建实验」"
            columns={[
              {
                id: "name",
                header: "实验",
                accessorKey: "name",
                cell: ({ row }) => (
                  <div className="min-w-[150px]">
                    <p className="font-semibold text-foreground">{row.original.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="font-mono">#{row.original.id}</span>
                      {row.original.started_at ? (
                        <span>
                          启动 {row.original.started_at.slice(0, 16).replace("T", " ")}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ),
              },
              {
                id: "scene",
                header: "场景",
                accessorKey: "scene",
                cell: ({ row }) => (
                  <StatusBadge tone="neutral">{sceneLabel(row.original.scene)}</StatusBadge>
                ),
              },
              {
                id: "status",
                header: "状态",
                accessorKey: "status",
                cell: ({ row }) => {
                  const meta = EXPERIMENT_STATUS_META[row.original.status] ?? {
                    label: row.original.status,
                    tone: "neutral" as const,
                  };
                  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
                },
              },
              {
                id: "variants",
                header: "分组",
                accessorKey: "variants",
                cell: ({ row }) => {
                  const variants = row.original.variants ?? [];
                  if (variants.length === 0) {
                    return <span className="text-xs text-muted-foreground">—</span>;
                  }
                  return (
                    <div className="flex max-w-[220px] flex-wrap gap-1">
                      {variants.map((variant) => (
                        <span
                          key={variant.key}
                          title={`${variant.key} · ${strategyLabel(variant.strategy)} · ${Math.round(variant.ratio * 100)}%`}
                          className="inline-flex items-center gap-1 rounded-[6px] border border-border/70 bg-secondary/45 px-1.5 py-0.5 text-[10px] leading-4"
                        >
                          <span className="font-mono font-semibold text-foreground">
                            {variant.key}
                          </span>
                          <span className="text-muted-foreground">
                            {Math.round(variant.ratio * 100)}%
                          </span>
                        </span>
                      ))}
                    </div>
                  );
                },
              },
              {
                id: "action",
                header: "操作",
                accessorKey: "id",
                cell: ({ row }) => {
                  const status = row.original.status;
                  return (
                    <div className="flex flex-wrap gap-1.5">
                      {canWrite && status === "draft" ? (
                        <Button
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({ id: row.original.id, status: "running" })
                          }
                        >
                          <Play className="h-3.5 w-3.5" /> 启动
                        </Button>
                      ) : null}
                      {canWrite && status === "running" ? (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={statusMutation.isPending}
                            onClick={() =>
                              statusMutation.mutate({ id: row.original.id, status: "paused" })
                            }
                          >
                            <Pause className="h-3.5 w-3.5" /> 暂停
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => safetyMutation.mutate(row.original.id)}
                            disabled={safetyMutation.isPending}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" /> 安全检查
                          </Button>
                        </>
                      ) : null}
                      {canWrite && status === "paused" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({ id: row.original.id, status: "running" })
                          }
                        >
                          <Play className="h-3.5 w-3.5" /> 继续
                        </Button>
                      ) : null}
                      {canWrite && status !== "finished" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({ id: row.original.id, status: "finished" })
                          }
                        >
                          <Flag className="h-3.5 w-3.5" /> 结束
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setCompareId(row.original.id)}
                      >
                        <GitCompareArrows className="h-3.5 w-3.5" /> 对比
                      </Button>
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </ManagementPanel>

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        ariaLabel="新建推荐实验"
        className="w-full max-w-xl"
        title={
          <div>
            <h2 className="text-base font-semibold tracking-[-0.02em] text-foreground">
              新建推荐实验
            </h2>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              配置实验名称、场景与稳定分组 JSON。
            </p>
          </div>
        }
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel>实验名称</FieldLabel>
              <Input
                className="bg-card"
                aria-label="实验名称"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div>
              <FieldLabel>场景</FieldLabel>
              <CustomSelect
                className="bg-card"
                aria-label="实验场景"
                value={scene}
                onChange={setScene}
                options={SCENE_OPTIONS}
                placeholder="选择场景"
                clearable={false}
              />
              <p className="mt-1 text-[10px] leading-4 text-muted-foreground/80">
                当前运行时仅智能刷题场景解析 A/B 实验。
              </p>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel>分组配置 (JSON)</FieldLabel>
              <StatusBadge tone="neutral">至少 2 组 · 比例合计 100%</StatusBadge>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {VARIANT_PRESETS.map((preset) => {
                const selected = variantsText === preset.json;
                return (
                  <Button
                    key={preset.label}
                    type="button"
                    variant={selected ? "secondary" : "ghost"}
                    size="sm"
                    aria-pressed={selected}
                    onClick={() => setVariantsText(preset.json)}
                    className={cn(
                      "h-7 rounded-full border border-border/70 px-2.5 text-[11px]",
                      selected && "border-primary/35 bg-accent text-primary",
                    )}
                  >
                    {preset.label}
                  </Button>
                );
              })}
            </div>
            <Textarea
              rows={5}
              className="mt-2 min-h-32 bg-secondary/30 font-mono text-xs leading-5"
              aria-label="分组配置 JSON"
              value={variantsText}
              onChange={(event) => setVariantsText(event.target.value)}
              placeholder='[{"key":"A","strategy":"weakness_vector","ratio":0.5},{"key":"B","strategy":"scored","ratio":0.5}]'
            />
            {variantPreview ? (
              variantPreview.ok ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-[10px] border border-border/70 bg-secondary/25 px-3 py-2.5">
                  <span className="text-[11px] text-muted-foreground">分组预览</span>
                  {variantPreview.variants.map((variant) => (
                    <StatusBadge key={variant.key} tone="primary">
                      {variant.key} · {strategyLabel(variant.strategy)} ·{" "}
                      {Math.round(variant.ratio * 100)}%
                    </StatusBadge>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-[11px] leading-5 text-muted-foreground/80">
                  分组 JSON 完整且比例合计为 100% 后会显示预览。
                </p>
              )
            ) : null}
          </div>

          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button onClick={submitCreate} disabled={createMutation.isPending}>
              {createMutation.isPending ? "创建中…" : "创建"}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={compareId != null}
        onClose={() => setCompareId(null)}
        ariaLabel="实验分组对比"
        className="w-full max-w-4xl"
        title={
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-[-0.02em] text-foreground">
                分组对比
              </h2>
              <StatusBadge tone="neutral">近 30 天</StatusBadge>
              {compareExperiment ? (
                <span className="truncate text-xs text-muted-foreground">
                  {compareExperiment.name}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              对比各组曝光、答题、正确率、完成率和掌握度提升。
            </p>
          </div>
        }
      >
        {compare.isLoading ? (
          <ManagementSkeletonRows rows={3} />
        ) : compareRow ? (
          <div className="space-y-5">
            {compareVariants.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {compareVariants.map((variant) => (
                  <section
                    key={variant.key}
                    className="rounded-[14px] border border-border/70 bg-secondary/25 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-card font-mono text-xs font-semibold text-primary">
                          {variant.key}
                        </span>
                        <span className="truncate text-sm font-semibold text-foreground">
                          分组 {variant.key}
                        </span>
                      </div>
                      <StatusBadge
                        tone={
                          variant.accuracy >= 0.7
                            ? "success"
                            : variant.accuracy > 0
                              ? "warning"
                              : "neutral"
                        }
                      >
                        正确率 {formatPercent(variant.accuracy)}
                      </StatusBadge>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[11px]">
                      <div>
                        <dt className="text-muted-foreground">曝光</dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                          <AnimatedNumber
                            value={variant.exposure}
                            format={{ maximumFractionDigits: 0 }}
                          />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">答题</dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                          <AnimatedNumber
                            value={variant.answer}
                            format={{ maximumFractionDigits: 0 }}
                          />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">完成率</dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                          {formatPercent(variant.completionRate)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">点击率</dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                          {formatPercent(variant.ctr)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">掌握度提升</dt>
                        <dd
                          className={cn(
                            "mt-0.5 font-semibold tabular-nums",
                            variant.masteryDelta == null
                              ? "text-muted-foreground"
                              : variant.masteryDelta >= 0
                                ? "text-success"
                                : "text-destructive",
                          )}
                        >
                          {formatSigned(variant.masteryDelta)}
                        </dd>
                      </div>
                    </dl>
                  </section>
                ))}
              </div>
            ) : null}

            <div className="overflow-hidden rounded-[14px] border border-border/70">
              <DataTable<{ key: string; exposure: number; answer: number; accuracy: number; completionRate: number; masteryDelta: number | null; ctr: number }>
                className="rounded-none border-0 bg-transparent"
                data={compareVariants}
                enableSorting
                caption="实验分组对比（近 30 天）"
                emptyText="暂无该实验的推荐日志数据"
                columns={[
                  { id: "key", header: "分组", accessorKey: "key" },
                  { id: "exposure", header: "曝光", accessorKey: "exposure", align: "right" },
                  { id: "answer", header: "答题", accessorKey: "answer", align: "right" },
                  {
                    id: "accuracy",
                    header: "正确率",
                    accessorKey: "accuracy",
                    align: "right",
                    cell: ({ row }) => formatPercent(row.original.accuracy),
                  },
                  {
                    id: "completionRate",
                    header: "完成率",
                    accessorKey: "completionRate",
                    align: "right",
                    cell: ({ row }) => formatPercent(row.original.completionRate),
                  },
                  {
                    id: "masteryDelta",
                    header: "掌握度提升",
                    accessorKey: "masteryDelta",
                    align: "right",
                    cell: ({ row }) => formatSigned(row.original.masteryDelta),
                  },
                  {
                    id: "ctr",
                    header: "点击率",
                    accessorKey: "ctr",
                    align: "right",
                    cell: ({ row }) => formatPercent(row.original.ctr),
                  },
                ]}
              />
            </div>
          </div>
        ) : compare.isError ? (
          <EmptyState>对比数据加载失败，请稍后重试。</EmptyState>
        ) : (
          <EmptyState>暂无该实验的推荐日志数据。</EmptyState>
        )}
      </Drawer>

      <MessageToast
        message={feedback?.message ?? null}
        tone={feedback?.tone}
        onClose={() => setFeedback(null)}
      />
    </ManagementPage>
  );
}
