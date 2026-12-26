"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Compass,
  Layers3,
  Network,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table/data-table";
import {
  FieldLabel,
  ManagementPage,
  ManagementPageHeader,
  ManagementPanel,
  ManagementProgress,
  ManagementSkeletonRows,
  StatusBadge,
} from "@/components/admin/management-ui";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { MessageToast } from "@/components/ui/message-toast";
import { AnimatedNumber } from "@/components/ui/animated-number";
import {
  GuidancePopover,
  RecommendationMetricGrid,
} from "../_components/recommendation-ui";
import { apiRequest } from "@/lib/api/client";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuthStore } from "@/lib/auth/auth-store";
import { hasPermission } from "@/lib/permissions/permissions";
import type {
  RecommendationScene,
  RecommendationStrategy,
  SeedStrategiesResponse,
} from "@/lib/api/types";
import {
  SCORED_WEIGHT_FIELDS,
  DEFAULT_GRAPH_CONFIG,
  asRecord,
  getStrategyType,
  isScoredStrategy,
  getScoredWeights,
  getGraphConfig,
  parseNumberField,
} from "@/lib/recommendation-strategy-utils";
import { sceneLabel, strategyLabel } from "@/lib/recommendation-display";

const LEGACY_WEIGHT_FIELDS = [
  ["weight_vector_similarity", "向量相似度", "相似"],
  ["weight_knowledge_overlap", "知识重叠", "重叠"],
  ["weight_difficulty_match", "难度匹配", "难度"],
  ["weight_mastery_gap", "掌握度差", "掌握"],
  ["weight_path_priority", "路径优先", "路径"],
  ["exploration_ratio", "探索率", "探索"],
] as const;

function StrategyWeightControl({
  id,
  label,
  helper,
  value,
  min,
  max,
  step,
  onChange,
}: {
  id: string;
  label: string;
  helper: string;
  value: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: string) => void;
}) {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric)
    ? Math.min(max, Math.max(min, numeric))
    : min;

  return (
    <div className="rounded-[12px] border border-border/70 bg-card/80 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[11px] font-semibold text-foreground">
          {label}
        </span>
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-[76px] bg-card px-2 text-right font-mono text-xs"
        />
      </div>
      <Slider
        className="mt-3"
        value={[safeValue]}
        min={min}
        max={max}
        step={step}
        aria-label={`${label}滑块`}
        aria-valuetext={safeValue.toFixed(2)}
        onValueChange={(next) => {
          const nextValue = next[0];
          if (nextValue !== undefined) onChange(nextValue.toFixed(2));
        }}
      />
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span>{helper}</span>
        <span className="shrink-0 font-mono">
          {min.toFixed(2)}–{max.toFixed(2)}
        </span>
      </div>
    </div>
  );
}

export default function RecommendationStrategiesPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canWrite = hasPermission(permissions, "question:write");
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState<RecommendationStrategy | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "success" | "danger";
  } | null>(null);

  const strategies = useQuery({
    queryKey: ["recommendation", "strategies"],
    queryFn: () => apiRequest<RecommendationStrategy[]>("/recommendation/strategies"),
  });

  const notify = (message: string, tone: "success" | "danger" = "success") => {
    setFeedback({ message, tone });
  };

  const seedMutation = useMutation({
    mutationFn: () => apiRequest<SeedStrategiesResponse>("/recommendation/strategies/seed", { method: "POST" }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["recommendation", "strategies"] });
      notify(`种子完成：新建 ${data.created} / 更新 ${data.updated} / 跳过 ${data.skipped}`);
    },
    onError: (e) => notify(getErrorMessage(e), "danger"),
  });

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiRequest<RecommendationStrategy>("/recommendation/strategies", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recommendation", "strategies"] });
      setEditing(null);
      notify("策略已保存，新权重会参与后续推荐请求");
    },
    onError: (e) => notify(getErrorMessage(e), "danger"),
  });

  const startEdit = (s: RecommendationStrategy) => {
    const scoredWeights = getScoredWeights(s);
    setEditing(s);
    setForm({
      display_name: s.display_name,
      weight_vector_similarity: String(s.weight_vector_similarity),
      weight_knowledge_overlap: String(s.weight_knowledge_overlap),
      weight_difficulty_match: String(s.weight_difficulty_match),
      weight_mastery_gap: String(s.weight_mastery_gap),
      weight_path_priority: String(s.weight_path_priority),
      exploration_ratio: String(s.exploration_ratio),
      ...Object.fromEntries(SCORED_WEIGHT_FIELDS.map(([key]) => [`scored_${key}`, String(scoredWeights[key])])),
    });
  };

  const submitEdit = () => {
    if (!editing) return;

    const legacyKeys = [
      "weight_vector_similarity",
      "weight_knowledge_overlap",
      "weight_difficulty_match",
      "weight_mastery_gap",
      "weight_path_priority",
      "exploration_ratio",
    ];
    const legacyValues = Object.fromEntries(legacyKeys.map((key) => [key, parseNumberField(form, key, 0, 1)]));
    if (Object.values(legacyValues).some((value) => value == null)) {
      notify("请完整填写 0~1 范围内的策略权重", "danger");
      return;
    }

    let configJson = editing.config_json;
    if (isScoredStrategy(editing)) {
      const scoredValues = Object.fromEntries(
        SCORED_WEIGHT_FIELDS.map(([key]) => [key, parseNumberField(form, `scored_${key}`, 0, 2)]),
      );
      if (Object.values(scoredValues).some((value) => value == null)) {
        notify("综合推荐权重必须完整填写，范围为 0~2", "danger");
        return;
      }

      const baseConfig = asRecord(editing.config_json);
      const existingScored = asRecord(baseConfig.scored_weights);
      configJson = {
        ...baseConfig,
        strategy_type: "scored",
        scored_weights: {
          ...existingScored,
          ...scoredValues,
        },
      };
    }

    saveMutation.mutate({
      name: editing.name,
      display_name: form.display_name?.trim() || editing.display_name,
      scene: editing.scene as RecommendationScene,
      is_active: editing.is_active,
      is_default: editing.is_default,
      ...legacyValues,
      config_json: configJson,
    });
  };

  const setField = (key: string, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const rows = strategies.data ?? [];
  const editingScored = editing ? isScoredStrategy(editing) : false;
  const graphConfig = editing ? getGraphConfig(editing) : DEFAULT_GRAPH_CONFIG;
  const enabledCount = rows.filter((strategy) => strategy.is_active).length;
  const defaultCount = rows.filter((strategy) => strategy.is_default).length;
  const sceneCount = new Set(rows.map((strategy) => strategy.scene)).size;

  return (
    <ManagementPage className="space-y-5">
      <ManagementPageHeader
        icon={<Sparkles className="h-5 w-5" />}
        title="推荐策略权重"
        description="配置图谱综合推荐与向量召回的系统权重，保存后按现有缓存规则参与后续推荐。"
        actions={
          canWrite ? (
            <Button variant="secondary" onClick={() => seedMutation.mutate()} disabled={seedMutation.isPending}>
              <Sparkles className="h-4 w-4" />
              {seedMutation.isPending ? "种子中…" : "种子默认策略"}
            </Button>
          ) : null
        }
        meta={
          <>
            <StatusBadge tone="primary">默认主策略 default_scored</StatusBadge>
            <span>A/B 实验运行时可按用户分组覆盖</span>
            <GuidancePopover label="生效说明" title="策略权重如何生效">
              智能刷题的 scored 策略使用“系统全局权重 × 用户自适应权重”；系统权重 1.00 表示中性，用户级个性化微调由后端自动维护。
            </GuidancePopover>
          </>
        }
      />

      {rows.length > 0 ? (
        <RecommendationMetricGrid
          className="xl:grid-cols-4"
          items={[
            {
              label: "策略总数",
              value: <AnimatedNumber value={rows.length} format={{ maximumFractionDigits: 0 }} />,
              tone: "accent",
              icon: <Layers3 className="h-3.5 w-3.5" />,
            },
            {
              label: "启用策略",
              value: <AnimatedNumber value={enabledCount} format={{ maximumFractionDigits: 0 }} />,
              tone: "success",
              icon: <CheckCircle2 className="h-3.5 w-3.5" />,
            },
            {
              label: "默认策略",
              value: <AnimatedNumber value={defaultCount} format={{ maximumFractionDigits: 0 }} />,
              icon: <Star className="h-3.5 w-3.5" />,
            },
            {
              label: "覆盖场景",
              value: <AnimatedNumber value={sceneCount} format={{ maximumFractionDigits: 0 }} />,
              icon: <Compass className="h-3.5 w-3.5" />,
            },
          ]}
        />
      ) : null}

      <ManagementPanel
        title="策略配置"
        description="按场景查看权重、探索率与启用状态。"
        actions={
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {rows.length > 0 ? <StatusBadge tone="neutral">{rows.length} 条策略</StatusBadge> : null}
            {strategies.isFetching ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-label="正在刷新策略" />
            ) : null}
          </div>
        }
        contentClassName="p-0"
      >
        {strategies.isLoading && rows.length === 0 ? (
          <ManagementSkeletonRows rows={4} />
        ) : (
          <DataTable<RecommendationStrategy>
            className="rounded-none border-0 bg-transparent"
            data={rows}
            enableSorting
            caption="推荐策略列表"
            emptyText="暂无策略配置，点击右上角「种子默认策略」初始化"
            columns={[
              {
                id: "strategy",
                header: "策略",
                accessorKey: "name",
                cell: ({ row }) => {
                  const type = getStrategyType(row.original);
                  const scored = isScoredStrategy(row.original);
                  return (
                    <div className="min-w-[148px]">
                      <p className="font-semibold text-foreground">
                        {row.original.display_name || row.original.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {row.original.name}
                        </span>
                        <StatusBadge tone={scored ? "primary" : "neutral"}>
                          {type ? strategyLabel(type) : "未标注"}
                        </StatusBadge>
                      </div>
                    </div>
                  );
                },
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
                id: "weights",
                header: "核心权重",
                accessorKey: "name",
                cell: ({ row }) => {
                  const scoredWeights = isScoredStrategy(row.original)
                    ? getScoredWeights(row.original)
                    : null;
                  const weights = scoredWeights
                    ? SCORED_WEIGHT_FIELDS.map(([key, label]) => [
                        label,
                        scoredWeights[key],
                      ] as const)
                    : LEGACY_WEIGHT_FIELDS.slice(0, 5).map(([key, , shortLabel]) => [
                        shortLabel,
                        row.original[key],
                      ] as const);

                  return (
                    <div className="flex max-w-[390px] flex-wrap gap-1" title={weights.map(([label, value]) => `${label} ${Number(value).toFixed(2)}`).join(" / ")}>
                      {weights.map(([label, value]) => (
                        <span
                          key={label}
                          className="inline-flex items-center gap-1 rounded-[6px] border border-border/70 bg-secondary/45 px-1.5 py-0.5 text-[10px] leading-4 text-muted-foreground"
                        >
                          <span>{label}</span>
                          <span className="font-mono font-semibold text-foreground">
                            {Number(value).toFixed(2)}
                          </span>
                        </span>
                      ))}
                    </div>
                  );
                },
              },
              {
                id: "explore",
                header: "探索率",
                accessorKey: "exploration_ratio",
                cell: ({ row }) => {
                  if (isScoredStrategy(row.original)) {
                    return <span className="text-xs text-muted-foreground">—</span>;
                  }
                  const percent = Math.round(row.original.exploration_ratio * 100);
                  return (
                    <div className="w-24">
                      <div className="text-[11px] font-medium tabular-nums text-foreground">
                        {percent}%
                      </div>
                      <ManagementProgress
                        className="mt-1.5"
                        value={percent}
                        tone="accent"
                      />
                    </div>
                  );
                },
              },
              {
                id: "flags",
                header: "状态",
                accessorKey: "name",
                cell: ({ row }) => (
                  <div className="flex flex-wrap gap-1.5">
                    {row.original.is_default ? (
                      <StatusBadge tone="primary">默认</StatusBadge>
                    ) : null}
                    <StatusBadge tone={row.original.is_active ? "success" : "danger"}>
                      {row.original.is_active ? "启用" : "停用"}
                    </StatusBadge>
                  </div>
                ),
              },
              {
                id: "action",
                header: "操作",
                accessorKey: "name",
                cell: ({ row }) =>
                  canWrite ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => startEdit(row.original)}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      编辑权重
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground/70">无权限</span>
                  ),
              },
            ]}
          />
        )}
      </ManagementPanel>

      <Drawer
        open={editing != null}
        onClose={() => setEditing(null)}
        ariaLabel="编辑策略权重"
        className="w-full max-w-2xl"
        title={
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-[-0.02em] text-foreground">
                编辑策略权重
              </h2>
              {editing ? (
                <StatusBadge tone={editingScored ? "primary" : "neutral"}>
                  {editing.display_name || editing.name}
                </StatusBadge>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              {editingScored
                ? "系统权重会与用户自适应权重相乘后进入综合打分。"
                : "权重与探索率保存后参与后续推荐请求。"}
            </p>
          </div>
        }
      >
        {editing ? (
          <div className="space-y-5">
            <div>
              <FieldLabel>显示名</FieldLabel>
              <Input
                className="bg-card"
                aria-label="显示名"
                value={form.display_name ?? ""}
                onChange={(event) => setField("display_name", event.target.value)}
              />
            </div>

            {editingScored ? (
              <>
                <section className="space-y-3">
                  <div>
                    <h3 className="text-[13px] font-semibold text-foreground">
                      综合推荐系统权重
                    </h3>
                    <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                      范围 0~2，1.00 表示中性；可拖动滑块或直接输入数值。
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {SCORED_WEIGHT_FIELDS.map(([key, label]) => (
                      <StrategyWeightControl
                        key={key}
                        id={`scored-${key}`}
                        label={label}
                        helper="0~2 · 1 为中性"
                        min={0}
                        max={2}
                        step={0.05}
                        value={form[`scored_${key}`] ?? "1"}
                        onChange={(value) => setField(`scored_${key}`, value)}
                      />
                    ))}
                  </div>
                </section>

                <section className="rounded-[14px] border border-border/70 bg-secondary/25 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Network className="h-4 w-4 text-primary" aria-hidden="true" />
                    <h3 className="text-[12px] font-semibold text-foreground">
                      知识图谱运行参数
                    </h3>
                    <StatusBadge tone="neutral">只读</StatusBadge>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {[
                      ["薄弱目标上限", graphConfig.weak_target_limit],
                      ["最大前置深度", graphConfig.max_depth],
                      ["最大扩展节点", graphConfig.max_nodes],
                      ["前置掌握阈值", graphConfig.prerequisite_mastery_threshold],
                      ["前置置信阈值", graphConfig.prerequisite_confidence_threshold],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-[10px] border border-border/60 bg-card/75 px-3 py-2"
                      >
                        <div className="text-[10px] text-muted-foreground">{label}</div>
                        <div className="mt-0.5 font-mono text-xs font-semibold text-foreground">
                          {String(value)}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[10px] leading-4 text-muted-foreground/80">
                    用于 prerequisite gating 与候选扩展，当前不开放页面编辑。
                  </p>
                </section>
              </>
            ) : (
              <section className="space-y-3">
                <div>
                  <h3 className="text-[13px] font-semibold text-foreground">
                    向量召回权重
                  </h3>
                  <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                    范围 0~1；可拖动滑块或直接输入数值。
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {LEGACY_WEIGHT_FIELDS.map(([key, label]) => (
                    <StrategyWeightControl
                      key={key}
                      id={`legacy-${key}`}
                      label={label}
                      helper="0~1"
                      min={0}
                      max={1}
                      step={0.05}
                      value={form[key] ?? ""}
                      onChange={(value) => setField(key, value)}
                    />
                  ))}
                </div>
              </section>
            )}

            <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                取消
              </Button>
              <Button onClick={submitEdit} disabled={saveMutation.isPending}>
                <Save className="h-4 w-4" />
                {saveMutation.isPending ? "保存中…" : "保存"}
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>

      <MessageToast
        message={feedback?.message ?? null}
        tone={feedback?.tone}
        onClose={() => setFeedback(null)}
      />
    </ManagementPage>
  );
}
