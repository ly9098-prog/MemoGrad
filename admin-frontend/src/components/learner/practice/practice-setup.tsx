"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpenCheck,
  Check,
  Clock3,
  ListOrdered,
  Play,
  Shuffle,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { learnerGet } from "@/lib/learner/api";
import type {
  LearnerSubjectNode,
  PracticeMode,
} from "@/lib/api/learner-types";
import type {
  PracticeLaunchParams,
  PracticeSetupConfig,
  PracticeState,
} from "@/lib/learner/practice";
import {
  countAnswered,
  estimatePracticeMinutes,
  normalizePracticeCount,
  practiceModeLabel,
  PRACTICE_MODE_LABELS,
  PRACTICE_COUNT_STOPS,
} from "@/lib/learner/practice";
import { useAuthStore } from "@/lib/auth/auth-store";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  flattenSubjectTree,
  type FlatLearnerSubject,
} from "@/lib/learner/subjects";
import { LearnerSurface } from "../ui/learner-ui";
import { useResetPracticeScrollOnMount } from "./practice-scroll";

const MODES: Array<{
  value: PracticeMode;
  label: string;
  description: string;
  icon: typeof Shuffle;
}> = [
  {
    value: "random",
    label: PRACTICE_MODE_LABELS.random,
    description: "从所选范围随机抽题",
    icon: Shuffle,
  },
  {
    value: "sequential",
    label: PRACTICE_MODE_LABELS.sequential,
    description: "按题库顺序逐轮完成",
    icon: ListOrdered,
  },
  {
    value: "smart",
    label: PRACTICE_MODE_LABELS.smart,
    description: "优先薄弱知识点与推荐题",
    icon: Sparkles,
  },
];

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
  resumeDraft,
  onResumeDraft,
  onDiscardDraft,
}: {
  initial: PracticeLaunchParams;
  loading: boolean;
  error: string | null;
  onStart: (config: PracticeSetupConfig) => void;
  resumeDraft: PracticeState | null;
  onResumeDraft: () => void;
  onDiscardDraft: () => void;
}) {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  useResetPracticeScrollOnMount("[data-practice-setup]");
  const [subjectId, setSubjectId] = useState<number | null>(
    initial.subjectId ?? null,
  );
  const [subjectName, setSubjectName] = useState("");
  const [mode, setMode] = useState<PracticeMode>(
    initial.mode === "similar" ? "random" : (initial.mode ?? "random"),
  );
  const [count, setCount] = useState(() =>
    normalizePracticeCount(initial.count),
  );
  const [recent] = useState<Array<{ id: number; name: string }>>(
    () => (userId != null ? readRecentSubjects(userId) : []),
  );
  const [scopeDismissed, setScopeDismissed] = useState(false);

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

  const subjectExists =
    subjectId != null &&
    flatSubjects.some((item) => item.node.subject_id === subjectId);
  const lockedByRedo = Boolean(initial.questionIds?.length);
  const effectiveSubjectId = subjectExists
    ? subjectId
    : lockedByRedo
      ? (initial.subjectId ?? null)
      : (flatSubjects[0]?.node.subject_id ?? null);
  const selected = useMemo(
    () =>
      flatSubjects.find(
        (item) => item.node.subject_id === effectiveSubjectId,
      ),
    [effectiveSubjectId, flatSubjects],
  );
  const displaySubjectName =
    subjectName ||
    selected?.node.display_name ||
    selected?.node.subject_name ||
    "";

  useEffect(() => {
    if (flatSubjects.length === 0) return;
    if (subjectExists) return;
    const first = flatSubjects[0];
    setSubjectId(first.node.subject_id);
    setSubjectName(
      first.node.display_name || first.node.subject_name || "未命名科目",
    );
  }, [flatSubjects, subjectExists]);

  useEffect(() => {
    if (!selected) return;
    setSubjectName(
      selected.node.display_name ||
        selected.node.subject_name ||
        "未命名科目",
    );
  }, [selected]);

  const selectedSubjectHasChildren = (selected?.node.children?.length ?? 0) > 0;
  const sequentialBlocked = mode === "sequential" && selectedSubjectHasChildren;
  const canStart =
    effectiveSubjectId != null &&
    !loading &&
    !sequentialBlocked &&
    !subjects.isLoading;
  const launchKnowledgePointId =
    initial.knowledgePointId != null &&
    effectiveSubjectId === initial.subjectId
      ? initial.knowledgePointId
      : undefined;
  const scopedKnowledgePointId = scopeDismissed
    ? undefined
    : launchKnowledgePointId;
  const scopeApplies = mode === "random" && scopedKnowledgePointId != null;
  const scopeLabel =
    scopedKnowledgePointId != null
      ? initial.knowledgePointName?.trim() ||
        `知识点 #${scopedKnowledgePointId}`
      : "";

  const handleStart = () => {
    if (effectiveSubjectId == null || !canStart) return;
    if (userId != null) {
      writeRecentSubjects(userId, {
        id: effectiveSubjectId,
        name: displaySubjectName || "科目",
      });
    }
    onStart({
      subjectId: effectiveSubjectId,
      subjectName: displaySubjectName || "科目",
      mode: initial.questionIds?.length ? "random" : mode,
      count: initial.questionIds?.length
        ? Math.min(50, initial.questionIds.length)
        : count,
      knowledgePointId: scopeApplies ? scopedKnowledgePointId : undefined,
      includeDescendants:
        scopeApplies
          ? (initial.includeDescendants ?? false)
          : undefined,
      questionIds: initial.questionIds,
    });
  };

  const modeLabel = practiceModeLabel(mode);
  const resumeModeLabel = resumeDraft?.session
    ? practiceModeLabel(resumeDraft.session.mode)
    : "";
  const effectiveCount = lockedByRedo
    ? Math.min(50, initial.questionIds?.length ?? 0)
    : count;
  const estimatedMinutes = estimatePracticeMinutes(effectiveCount);
  const countIndex = Math.max(0, PRACTICE_COUNT_STOPS.indexOf(count));
  const summaryStatus = loading
    ? "正在取题"
    : sequentialBlocked
      ? "需选子科目"
      : canStart
        ? "可开始"
        : "准备中";

  return (
    <div data-practice-setup className="mx-auto w-full max-w-6xl space-y-5">
      <header className="flex flex-col gap-4 border-b border-border/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-primary">
            {displaySubjectName || "408 练习"}
          </p>
          <h1 className="mt-2 text-[32px] font-medium leading-none tracking-[-0.04em] text-foreground sm:text-[36px]">
            开始一组练习
          </h1>
        </div>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-md border border-border/70 bg-card px-2.5 py-1.5 text-[11px] tabular-nums text-muted-foreground">
          <Clock3 className="h-3 w-3" aria-hidden="true" />
          约 {estimatedMinutes} 分钟
        </span>
      </header>

      {resumeDraft?.session ? (
        <div className="rounded-2xl border border-border/70 bg-accent/30 px-5 py-4 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Play className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-primary">
                  上次练习未交卷
                </p>
                <p className="mt-1 truncate text-sm font-medium text-foreground">
                  {resumeDraft.session.subjectName || "练习"} ·{" "}
                  {resumeModeLabel}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  已答 {countAnswered(resumeDraft.session)} /{" "}
                  {resumeDraft.session.questions.length} 题 · 24 小时内可继续
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button type="button" onClick={onResumeDraft}>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                继续练习
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={onDiscardDraft}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                放弃
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {lockedByRedo ? (
        <div className="rounded-2xl border border-border/70 bg-accent/30 px-5 py-3 text-sm font-medium text-foreground sm:px-6">
          错题重练 · {initial.questionIds?.length ?? 0} 道题
        </div>
      ) : null}

      {scopedKnowledgePointId != null ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-accent/25 px-4 py-2.5">
          <p className="flex min-w-0 items-center gap-2 text-xs text-foreground">
            <Target className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">
              知识点专项：{scopeLabel}
              {scopeApplies && initial.includeDescendants
                ? " · 含子知识点"
                : ""}
              {!scopeApplies ? " · 仅随机模式生效" : ""}
            </span>
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={() => setScopeDismissed(true)}
          >
            <X className="h-3 w-3" aria-hidden="true" />
            改为全科目
          </Button>
        </div>
      ) : null}

      <LearnerSurface className="shadow-[0_26px_64px_-50px_rgba(37,99,138,0.45)]">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            <section className="px-5 py-5 sm:px-7 sm:py-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.12em] text-primary">
                    01
                  </p>
                  <h2 className="mt-1 text-[19px] font-semibold tracking-[-0.02em] text-foreground">
                    选择科目
                  </h2>
                </div>
                {recent.length > 0 && !lockedByRedo ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">
                      最近
                    </span>
                    {recent.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSubjectId(item.id);
                          setSubjectName(item.name);
                        }}
                        className={`inline-flex min-h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          effectiveSubjectId === item.id
                            ? "border-primary/35 bg-accent text-accent-foreground"
                            : "border-border/80 bg-card text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <BookOpenCheck
                          className="h-3 w-3"
                          aria-hidden="true"
                        />
                        {item.name}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {subjects.isLoading ? (
                <div className="mt-4" aria-hidden="true">
                  {Array.from({ length: 3 }).map((_, index) => (
                    <div
                      key={index}
                      className={`grid grid-cols-[30px_minmax(0,1fr)_20px] items-center gap-3 py-3.5 ${
                        index > 0 ? "border-t border-border/60" : ""
                      }`}
                    >
                      <span className="h-3 w-5 animate-pulse rounded bg-secondary/70 motion-reduce:animate-none" />
                      <div className="space-y-1.5">
                        <span className="block h-3.5 w-2/5 animate-pulse rounded bg-secondary/70 motion-reduce:animate-none" />
                        <span className="block h-3 w-1/4 animate-pulse rounded bg-secondary/60 motion-reduce:animate-none" />
                      </div>
                      <span className="h-5 w-5 animate-pulse rounded-full bg-secondary/70 motion-reduce:animate-none" />
                    </div>
                  ))}
                </div>
              ) : subjects.isError ? (
                <p className="mt-4 text-xs text-destructive">
                  科目加载失败，请稍后重试。
                </p>
              ) : flatSubjects.length === 0 ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  当前没有可用科目，请联系管理员启用科目。
                </p>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="选择科目"
                  className="mt-4"
                >
                  {flatSubjects.map(({ node, depth }, index) => {
                    const active = node.subject_id === effectiveSubjectId;
                    const label =
                      node.display_name ||
                      node.subject_name ||
                      "未命名科目";
                    const meta =
                      depth > 0
                        ? "子科目"
                        : node.children.length > 0
                          ? `含 ${node.children.length} 个子科目`
                          : null;
                    return (
                      <button
                        key={node.subject_id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={lockedByRedo}
                        onClick={() => {
                          setSubjectId(node.subject_id);
                          setSubjectName(label);
                        }}
                        className={`grid w-full grid-cols-[30px_minmax(0,1fr)_20px] items-center gap-3 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${
                          index > 0 ? "border-t border-border/60" : ""
                        } ${active ? "bg-accent/25" : "hover:bg-secondary/20"}`}
                      >
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-medium text-foreground">
                            {label}
                          </span>
                          {meta ? (
                            <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                              {meta}
                            </span>
                          ) : null}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`grid h-5 w-5 place-items-center rounded-full border ${
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-transparent"
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="border-t border-border/60 px-5 py-5 sm:px-7 sm:py-6">
              <div>
                <p className="font-mono text-[10px] tracking-[0.12em] text-primary">
                  02
                </p>
                <h2 className="mt-1 text-[19px] font-semibold tracking-[-0.02em] text-foreground">
                  选择模式
                </h2>
              </div>
              <div
                role="radiogroup"
                aria-label="选择练习模式"
                className="mt-4"
              >
                {MODES.map((item, index) => {
                  const Icon = item.icon;
                  const active = mode === item.value;
                  const blocked =
                    item.value === "sequential" &&
                    selectedSubjectHasChildren;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={blocked || lockedByRedo}
                      onClick={() => {
                        setMode(item.value);
                      }}
                      className={`grid w-full grid-cols-[20px_minmax(0,1fr)_16px] items-center gap-3 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 ${
                        index > 0 ? "border-t border-border/60" : ""
                      } ${active ? "bg-accent/25" : "hover:bg-secondary/20"}`}
                    >
                      <Icon
                        className={`h-4 w-4 ${
                          active ? "text-primary" : "text-muted-foreground"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-medium text-foreground">
                          {item.label}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                          {blocked ? "需选择子科目" : item.description}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 rounded-full border ${
                          active
                            ? "border-[4px] border-primary"
                            : "border-border"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="border-t border-border/60 px-5 py-5 sm:px-7 sm:py-6">
              <p className="font-mono text-[10px] tracking-[0.12em] text-primary">
                03
              </p>
              <div className="mt-1 flex items-end justify-between gap-4">
                <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-foreground">
                  题量
                </h2>
                <p className="shrink-0 text-right">
                  <span className="font-mono text-3xl font-medium tabular-nums text-foreground">
                    {String(effectiveCount).padStart(2, "0")}
                  </span>
                  <span className="ml-1 text-xs text-muted-foreground">题</span>
                </p>
              </div>
              {lockedByRedo ? (
                <p className="mt-4 text-xs leading-5 text-muted-foreground">
                  本次固定为 {effectiveCount} 道错题
                </p>
              ) : (
                <div className="mt-5">
                  <Slider
                    value={[countIndex]}
                    onValueChange={(values) => {
                      const next = PRACTICE_COUNT_STOPS[values[0] ?? 0];
                      if (next !== undefined) setCount(next);
                    }}
                    min={0}
                    max={PRACTICE_COUNT_STOPS.length - 1}
                    step={1}
                    disabled={loading}
                    aria-label="选择题量"
                    aria-valuetext={`${count} 题`}
                  />
                  <div
                    role="group"
                    aria-label="题量快捷选择"
                    className="mt-2 flex justify-between font-mono text-[10px] tabular-nums text-muted-foreground"
                  >
                    {PRACTICE_COUNT_STOPS.map((stop) => (
                      <button
                        key={stop}
                        type="button"
                        aria-label={`${stop} 题`}
                        aria-pressed={stop === count}
                        onClick={() => setCount(stop)}
                        className={`rounded px-1 py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          stop === count
                            ? "font-semibold text-primary"
                            : ""
                        }`}
                      >
                        {stop}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          <aside
            data-practice-summary
            className="border-t border-dashed border-border/70 bg-secondary/20 px-5 py-5 sm:px-6 sm:py-6 lg:flex lg:flex-col lg:border-l lg:border-t-0"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="font-mono text-[10px] tracking-[0.12em] text-primary">
                本组练习
              </p>
              <span
                className={`rounded-full border px-2 py-1 text-[10px] ${
                  canStart
                    ? "border-primary/25 bg-accent/40 text-primary"
                    : "border-border/70 bg-secondary/40 text-muted-foreground"
                }`}
              >
                {summaryStatus}
              </span>
            </div>
            <p className="mt-6 font-mono text-[76px] font-medium leading-[0.82] tracking-[-0.08em] text-foreground">
              {String(effectiveCount).padStart(2, "0")}
              <span className="ml-2 font-sans text-xs font-normal tracking-normal text-muted-foreground">
                题
              </span>
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              {lockedByRedo ? "错题重练" : modeLabel} · 约 {estimatedMinutes}{" "}
              分钟
            </p>
            <div className="my-5 h-px bg-border/60" />
            <dl className="space-y-3 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">科目</dt>
                <dd className="max-w-[70%] truncate text-right font-medium text-foreground">
                  {displaySubjectName || "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">模式</dt>
                <dd className="font-medium text-foreground">
                  {lockedByRedo ? "错题重练" : modeLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">范围</dt>
                <dd className="max-w-[70%] truncate text-right font-medium text-foreground">
                  {lockedByRedo
                    ? "所选错题"
                    : scopeApplies
                      ? scopeLabel
                      : "全科目"}
                </dd>
              </div>
            </dl>
            <Button
              type="button"
              onClick={handleStart}
              disabled={!canStart}
              className="mt-6 w-full lg:mt-auto"
            >
              {loading ? "正在取题…" : "开始练习"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </aside>
        </div>
      </LearnerSurface>

      {error ? (
        <p
          role="alert"
          className="bg-destructive-light px-4 py-3 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
