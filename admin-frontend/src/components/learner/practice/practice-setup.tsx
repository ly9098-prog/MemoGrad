"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpenCheck,
  Brain,
  ChevronRight,
  ListOrdered,
  Shuffle,
  Sparkles,
} from "lucide-react";
import { learnerGet } from "@/lib/learner/api";
import type {
  KnowledgeTree,
  KnowledgeTreeNode,
  LearnerSubjectNode,
} from "@/lib/api/learner-types";
import type {
  PracticeLaunchParams,
  PracticeSetupConfig,
} from "@/lib/learner/practice";
import type { PracticeMode } from "@/lib/api/learner-types";
import { useAuthStore } from "@/lib/auth/auth-store";
import {
  flattenSubjectTree,
  type FlatLearnerSubject,
} from "@/lib/learner/subjects";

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
      first.node.display_name || first.node.subject_name || first.node.subject_code,
    );
  }, [flatSubjects, subjectId]);

  useEffect(() => {
    if (!selected) return;
    setSubjectName(
      selected.node.display_name ||
        selected.node.subject_name ||
        selected.node.subject_code ||
        "",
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

  return (
    <div className="space-y-5">
      <header className="border-b border-border pb-5">
        <p className="text-xs font-medium text-primary">刷题</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-foreground sm:text-[30px]">
          开始一组练习
        </h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">
          选择科目、模式与题量。交卷后可查看逐题解析、知识点变化，并把错题加入错题本。
        </p>
      </header>

      {initial.questionIds?.length ? (
        <section className="rounded-[18px] border border-primary/20 bg-accent/55 p-4">
          <p className="text-sm font-semibold text-foreground">
            错题重练 · {initial.questionIds.length} 道题
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            本次将按所选错题原题出题，不额外抽取新题。
          </p>
        </section>
      ) : null}

      {recent.length > 0 && !initial.questionIds?.length ? (
        <section>
          <h2 className="text-xs font-medium text-muted-foreground">最近使用</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {recent.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSubjectId(item.id);
                  setSubjectName(item.name);
                  setKnowledgePointId(null);
                }}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  subjectId === item.id
                    ? "border-primary/35 bg-accent text-accent-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {item.name}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="rounded-[18px] border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-foreground">1. 选择科目</h2>
        {subjects.isLoading ? (
          <div className="mt-3 h-24 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
        ) : subjects.isError ? (
          <p className="mt-3 text-xs text-destructive">
            科目加载失败，请稍后重试。
          </p>
        ) : flatSubjects.length === 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            当前没有可用科目，请联系管理员启用科目。
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {flatSubjects.map(({ node, depth }) => {
              const active = node.subject_id === subjectId;
              const label =
                node.display_name || node.subject_name || node.subject_code;
              return (
                <button
                  key={node.subject_id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSubjectId(node.subject_id);
                    setSubjectName(label);
                    setKnowledgePointId(null);
                  }}
                  style={{ marginLeft: depth > 0 ? `${Math.min(depth, 2) * 12}px` : undefined }}
                  className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? "border-primary/40 bg-accent text-accent-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary/60"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{label}</span>
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">
                      {node.subject_code}
                      {node.children.length > 0 ? ` · ${node.children.length} 个子科目` : ""}
                    </span>
                  </span>
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 ${active ? "text-primary" : "text-muted-foreground/50"}`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-[18px] border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-foreground">2. 选择模式</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {MODES.map((item) => {
            const Icon = item.icon;
            const active = mode === item.value;
            const blocked = item.value === "sequential" && selectedSubjectHasChildren;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                disabled={blocked || Boolean(initial.questionIds?.length)}
                onClick={() => {
                  setMode(item.value);
                  if (item.value !== "random") {
                    setKnowledgePointId(null);
                  }
                }}
                className={`min-h-20 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
                  active
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary/60"
                }`}
              >
                <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="mt-2 block text-sm font-semibold">{item.label}</span>
                <span className="mt-0.5 block text-[11px] leading-5 text-muted-foreground">
                  {blocked ? "请选择具体科目后使用" : item.description}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-[18px] border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">3. 题量</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {COUNTS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={count === item}
                disabled={Boolean(initial.questionIds?.length)}
                onClick={() => setCount(item)}
                className={`min-h-10 min-w-16 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
                  count === item
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {item} 题
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            单次最多 50 题；智能推荐会根据薄弱点调整题目。
          </p>
        </section>

        <section className="rounded-[18px] border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">4. 知识点（可选）</h2>
          <label className="mt-3 block text-xs text-muted-foreground">
            限定知识点
            <select
              value={knowledgePointId ?? ""}
              disabled={mode !== "random" || subjectId == null || Boolean(initial.questionIds?.length)}
              onChange={(event) => {
                const value = Number(event.target.value);
                setKnowledgePointId(Number.isInteger(value) && value > 0 ? value : null);
              }}
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <option value="">全部知识点</option>
              {knowledgePoints.map((item) => (
                <option key={item.id} value={item.id}>
                  {"— ".repeat(item.depth)}
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {knowledgePointId != null ? (
            <label className="mt-3 flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={includeDescendants}
                onChange={(event) => setIncludeDescendants(event.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              包含该知识点的子知识点
            </label>
          ) : (
            <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
              知识点专项仅支持随机模式；顺序与智能模式按科目范围出题。
            </p>
          )}
        </section>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive-light px-4 py-3 text-xs text-destructive">
          {error}
        </p>
      ) : null}

      {sequentialBlocked ? (
        <p className="text-xs text-warning-foreground">
          顺序练习需要选择具体科目，当前选中的是父级科目。
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="text-xs text-muted-foreground">
          交卷后统一判题并展示解析；练习过程中答案保存在本机草稿。
        </p>
        <button
          type="button"
          onClick={handleStart}
          disabled={!canStart}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "正在取题…" : "开始练习"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Brain className="h-3.5 w-3.5" aria-hidden="true" />
        智能推荐会优先选择薄弱知识点与近期错题相关内容。
      </p>
    </div>
  );
}