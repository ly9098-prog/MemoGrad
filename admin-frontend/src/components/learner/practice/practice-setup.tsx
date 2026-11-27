"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpenCheck,
  Brain,
  Check,
  ListOrdered,
  Shuffle,
  Sparkles,
} from "lucide-react";
import { learnerGet } from "@/lib/learner/api";
import type {
  KnowledgeTree,
  KnowledgeTreeNode,
  LearnerSubjectNode,
  PracticeMode,
} from "@/lib/api/learner-types";
import type {
  PracticeLaunchParams,
  PracticeSetupConfig,
} from "@/lib/learner/practice";
import { useAuthStore } from "@/lib/auth/auth-store";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import {
  flattenSubjectTree,
  type FlatLearnerSubject,
} from "@/lib/learner/subjects";
import {
  LearnerPageHeader,
  LearnerSection,
  LearnerSegmented,
  LearnerSurface,
} from "../ui/learner-ui";

const MODES: Array<{
  value: PracticeMode;
  label: string;
  description: string;
  icon: typeof Shuffle;
}> = [
  {
    value: "random",
    label: "随机挑战",
    description: "从所选范围随机抽题",
    icon: Shuffle,
  },
  {
    value: "sequential",
    label: "顺序推进",
    description: "按题库顺序逐轮完成",
    icon: ListOrdered,
  },
  {
    value: "smart",
    label: "智能推荐",
    description: "优先薄弱知识点与推荐题",
    icon: Sparkles,
  },
];

const COUNTS = [5, 10, 20];

type FlatKnowledgePoint = {
  id: number;
  name: string;
  depth: number;
};

function flattenKnowledgePoints(
  nodes: KnowledgeTreeNode[],
  depth = 0,
): FlatKnowledgePoint[] {
  return nodes.flatMap((node) => [
    { id: node.id, name: node.name, depth },
    ...flattenKnowledgePoints(node.children ?? [], depth + 1),
  ]);
}

function recentSubjectsKey(userId: number | string) {
  return `learner:practice:recent-subjects:${userId}`;
}

function readRecentSubjects(userId: number | string): Array<{
  id: number;
  name: string;
}> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(recentSubjectsKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<{ id?: number; name?: string }>;
    return parsed
      .filter(
        (item): item is { id: number; name: string } =>
          Number.isInteger(item.id) && typeof item.name === "string",
      )
      .slice(0, 4);
  } catch {
    return [];
  }
}

function writeRecentSubjects(
  userId: number | string,
  subject: { id: number; name: string },
) {
  if (typeof window === "undefined") return;
  try {
    const next = [
      subject,
      ...readRecentSubjects(userId).filter((item) => item.id !== subject.id),
    ].slice(0, 4);
    window.localStorage.setItem(recentSubjectsKey(userId), JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

export function PracticeSetup({
  initial,
  loading,
  error,
  onStart,
}: {
  initial: PracticeLaunchParams;
  loading: boolean;
  error: string | null;
  onStart: (config: PracticeSetupConfig) => void;
}) {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const [subjectId, setSubjectId] = useState<number | null>(
    initial.subjectId ?? null,
  );
  const [subjectName, setSubjectName] = useState("");
  const [mode, setMode] = useState<PracticeMode>(initial.mode ?? "random");
  const [count, setCount] = useState(initial.count ?? 5);
  const [knowledgePointId, setKnowledgePointId] = useState<number | null>(
    initial.knowledgePointId ?? null,
  );
  const [includeDescendants, setIncludeDescendants] = useState(
    initial.includeDescendants ?? false,
  );
  const [recent, setRecent] = useState<Array<{ id: number; name: string }>>([]);

  useEffect(() => {
    if (userId != null) setRecent(readRecentSubjects(userId));
  }, [userId]);

  const subjects = useQuery({
    queryKey: ["learner", userId, "practice-subjects"],
    queryFn: () => learnerGet<LearnerSubjectNode[]>("/practice/subjects"),
    enabled: userId != null,
    staleTime: 10 * 60_000,
  });

  const flatSubjects: FlatLearnerSubject[] = useMemo(
    () => flattenSubjectTree(subjects.data ?? []),
    [subjects.data],
  );

  const selected = useMemo(
    () => flatSubjects.find((item) => item.node.subject_id === subjectId),
    [flatSubjects, subjectId],
  );

  useEffect(() => {
    if (flatSubjects.length === 0) return;
    const exists =
      subjectId != null &&
      flatSubjects.some((item) => item.node.subject_id === subjectId);
    if (exists) return;
    const first = flatSubjects[0];
    setSubjectId(first.node.subject_id);
    setSubjectName(
      first.node.display_name || first.node.subject_name || "未命名科目",
    );
  }, [flatSubjects, subjectId]);

  useEffect(() => {
    if (!selected) return;
    setSubjectName(
      selected.node.display_name ||
        selected.node.subject_name ||
        "未命名科目",
    );
  }, [selected]);

  const knowledgeTree = useQuery({
    queryKey: ["learner", userId, "knowledge-tree", subjectId],
    queryFn: () =>
      learnerGet<KnowledgeTree>("/knowledge-points/tree", {
        subject_id: subjectId ?? undefined,
      }),
    enabled: userId != null && subjectId != null && mode === "random",
    staleTime: 10 * 60_000,
  });

  const knowledgePoints = useMemo(() => {
    if (!knowledgeTree.data || subjectId == null) return [];
    return flattenKnowledgePoints(knowledgeTree.data[String(subjectId)] ?? []);
  }, [knowledgeTree.data, subjectId]);

  const selectedSubjectHasChildren = (selected?.node.children?.length ?? 0) > 0;
  const sequentialBlocked = mode === "sequential" && selectedSubjectHasChildren;
  const canStart =
    subjectId != null && !loading && !sequentialBlocked && !subjects.isLoading;
  const lockedByRedo = Boolean(initial.questionIds?.length);

  const handleStart = () => {
    if (subjectId == null || !canStart) return;
    if (userId != null) {
      writeRecentSubjects(userId, {
        id: subjectId,
        name:
          subjectName ||
          selected?.node.display_name ||
          selected?.node.subject_name ||
          "科目",
      });
    }
    onStart({
      subjectId,
      subjectName:
        subjectName ||
        selected?.node.display_name ||
        selected?.node.subject_name ||
        "科目",
      mode: initial.questionIds?.length ? "random" : mode,
      count: initial.questionIds?.length
        ? Math.min(50, initial.questionIds.length)
        : count,
      knowledgePointId:
        mode === "random" ? (knowledgePointId ?? undefined) : undefined,
      knowledgePointName:
        knowledgePoints.find((item) => item.id === knowledgePointId)?.name,
      includeDescendants:
        mode === "random" && knowledgePointId != null
          ? includeDescendants
          : undefined,
      questionIds: initial.questionIds,
    });
  };

  const modeLabel = MODES.find((item) => item.value === mode)?.label ?? "随机挑战";
  const knowledgePointLabel =
    knowledgePoints.find((item) => item.id === knowledgePointId)?.name ??
    "全部知识点";
  const effectiveCount = lockedByRedo
    ? Math.min(50, initial.questionIds?.length ?? 0)
    : count;

  return (
    <div className="space-y-5">
      <LearnerPageHeader
        eyebrow="刷题"
        title="开始一组练习"
        description="选择科目、模式与题量。交卷后可查看逐题解析、知识点变化，并把错题加入错题本。"
      />

      <LearnerSurface>
        {lockedByRedo ? (
          <div className="border-b border-border/60 bg-accent/30 px-5 py-3 sm:px-6">
            <p className="text-sm font-medium text-foreground">
              错题重练 · {initial.questionIds?.length ?? 0} 道题
            </p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              本次将按所选错题原题出题，科目与模式已锁定。
            </p>
          </div>
        ) : null}

        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0">
            <LearnerSection
              title="1. 选择科目"
            description="父级科目会聚合其子科目；顺序练习需选择具体科目"
            action={
              recent.length > 0 && !lockedByRedo ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">最近</span>
                  {recent.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSubjectId(item.id);
                        setSubjectName(item.name);
                        setKnowledgePointId(null);
                      }}
                      className={`inline-flex min-h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        subjectId === item.id
                          ? "border-primary/35 bg-accent text-accent-foreground"
                          : "border-border/80 bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <BookOpenCheck className="h-3 w-3" aria-hidden="true" />
                      {item.name}
                    </button>
                  ))}
                </div>
              ) : null
            }
          >
            {subjects.isLoading ? (
              <div className="h-24 animate-pulse rounded-lg bg-secondary/60 motion-reduce:animate-none" />
            ) : subjects.isError ? (
              <p className="text-xs text-destructive">科目加载失败，请稍后重试。</p>
            ) : flatSubjects.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                当前没有可用科目，请联系管理员启用科目。
              </p>
            ) : (
              <div
                role="radiogroup"
                aria-label="选择科目"
                className="grid gap-2 sm:grid-cols-2"
              >
                {flatSubjects.map(({ node, depth }) => {
                  const active = node.subject_id === subjectId;
                  const label =
                    node.display_name || node.subject_name || "未命名科目";
                  return (
                    <button
                      key={node.subject_id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setSubjectId(node.subject_id);
                        setSubjectName(label);
                        setKnowledgePointId(null);
                      }}
                      className={`group flex min-h-14 items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? "border-primary/40 bg-accent/45"
                          : "border-border/80 bg-card hover:border-primary/25 hover:bg-secondary/40"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-transparent"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className="truncate text-[13px] font-medium text-foreground">
                            {label}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                          {depth > 0
                            ? "子科目"
                            : node.children.length > 0
                              ? `含 ${node.children.length} 个子科目`
                              : "科目"}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            </LearnerSection>

            <LearnerSection
              title="2. 选择模式"
              description="顺序与智能模式按科目范围出题"
              className="border-t border-border/60"
            >
            <div role="radiogroup" aria-label="选择练习模式" className="grid gap-2 sm:grid-cols-3">
              {MODES.map((item) => {
                const Icon = item.icon;
                const active = mode === item.value;
                const blocked = item.value === "sequential" && selectedSubjectHasChildren;
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={blocked || lockedByRedo}
                    onClick={() => {
                      setMode(item.value);
                      if (item.value !== "random") setKnowledgePointId(null);
                    }}
                    className={`min-h-[92px] rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? "border-primary/40 bg-accent/45"
                        : "border-border/80 bg-card hover:border-primary/25 hover:bg-secondary/40"
                    }`}
                  >
                    <span className="flex items-center justify-between">
                      <Icon className={`h-4 w-4 ${active ? "text-primary" : "text-muted-foreground"}`} aria-hidden="true" />
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${active ? "bg-primary" : "bg-border"}`}
                      />
                    </span>
                    <span className="mt-3 block text-[13px] font-medium text-foreground">
                      {item.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                      {blocked ? "请选择具体科目后使用" : item.description}
                    </span>
                  </button>
                );
              })}
            </div>
            {sequentialBlocked ? (
              <p className="mt-3 text-[11px] leading-4 text-warning-foreground">
                顺序练习需要选择具体科目，当前选中的是父级科目。
              </p>
            ) : null}
            </LearnerSection>
          </div>

          <aside className="min-w-0 border-t border-border/60 bg-[linear-gradient(180deg,#f8fbfe,#ffffff)] lg:border-l lg:border-t-0">
            <LearnerSection title="3. 题量" description="单次最多 50 题">
            {lockedByRedo ? (
              <p className="text-xs leading-5 text-muted-foreground">
                本次固定为 <strong className="font-medium tabular-nums text-foreground">{effectiveCount}</strong> 道错题。
              </p>
            ) : (
              <LearnerSegmented
                ariaLabel="选择题量"
                fullWidth
                value={count}
                onChange={setCount}
                items={COUNTS.map((item) => ({ value: item, label: `${item} 题` }))}
              />
            )}
            <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
              智能推荐会根据薄弱点调整题目。
            </p>
            </LearnerSection>

            <LearnerSection
              title="4. 知识点（可选）"
              description={mode === "random" ? "限定单个知识点练习" : "仅随机模式支持知识点专项"}
              className="border-t border-border/60"
            >
            <label className="block text-[11px] text-muted-foreground">
              限定知识点
              <CustomSelect
                className="mt-1.5"
                value={knowledgePointId != null ? String(knowledgePointId) : ""}
                onChange={(value) => {
                  const next = Number(value);
                  setKnowledgePointId(Number.isInteger(next) && next > 0 ? next : null);
                }}
                disabled={mode !== "random" || subjectId == null || lockedByRedo}
                placeholder="全部知识点"
                aria-label="限定知识点"
                options={[
                  { value: "", label: "全部知识点" },
                  ...knowledgePoints.map((item) => ({
                    value: String(item.id),
                    label: `${"— ".repeat(item.depth)}${item.name}`,
                  })),
                ]}
              />
            </label>
            {knowledgePointId != null ? (
              <label className="mt-3 flex min-h-9 items-center gap-2 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={includeDescendants}
                  onChange={(event) => setIncludeDescendants(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                包含该知识点的子知识点
              </label>
            ) : null}
            </LearnerSection>

            <section className="border-t border-border/60 px-5 py-5 sm:px-6">
              <h2 className="text-xs font-medium text-muted-foreground">本组设置</h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">科目</dt>
                <dd className="truncate font-medium text-foreground">{subjectName || "—"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">模式</dt>
                <dd className="font-medium text-foreground">{lockedByRedo ? "错题重练" : modeLabel}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">题量</dt>
                <dd className="font-medium tabular-nums text-foreground">{effectiveCount} 题</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">知识点</dt>
                <dd className="truncate font-medium text-foreground">
                  {mode === "random" ? knowledgePointLabel : "按科目出题"}
                </dd>
              </div>
            </dl>
            <Button
              type="button"
              onClick={handleStart}
              disabled={!canStart}
              className="mt-4 w-full"
            >
              {loading ? "正在取题…" : "开始练习"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
              <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
                交卷后统一判题并展示解析；练习过程中答案保存在本机草稿。
              </p>
            </section>
          </aside>
        </div>
      </LearnerSurface>

      {error ? (
        <p role="alert" className="bg-destructive-light px-4 py-3 text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Brain className="h-3.5 w-3.5" aria-hidden="true" />
        智能推荐会优先选择薄弱知识点与近期错题相关内容。
      </p>
    </div>
  );
}