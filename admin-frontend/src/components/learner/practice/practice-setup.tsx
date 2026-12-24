"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, X } from "lucide-react";
import { learnerGet } from "@/lib/learner/api";
import type {
  LearnerSubjectNode,
  PracticeMode,
} from "@/lib/api/learner-types";
import type {
  PracticeLaunchParams,
  PracticeSetupConfig,
} from "@/lib/learner/practice";
import {
  estimatePracticeMinutes,
  normalizePracticeMode,
  normalizePracticeCount,
  PRACTICE_MAX_QUESTIONS,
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
import {
  readRecentPracticeSubjects,
  writeRecentPracticeSubject,
  type RecentPracticeSubject,
} from "@/lib/learner/practice-prefs";
import common from "./practice.module.css";
import styles from "./practice-setup.module.css";
import { useResetPracticeScrollOnMount } from "./practice-scroll";
import { MiniProgram } from "../ui/mini-program";
import { SubjectTreePicker } from "./subject-tree-picker";

const SUBJECT_COVERS: Readonly<Partial<Record<string, string>>> = {
  data_structure: "/images/practice-data_structure.webp",
  数据结构: "/images/practice-data_structure.webp",
  computer_organization: "/images/practice-computer_organization.webp",
  计算机组成原理: "/images/practice-computer_organization.webp",
  operating_system: "/images/practice-operating_system.webp",
  操作系统: "/images/practice-operating_system.webp",
  computer_network: "/images/practice-computer_network.webp",
  计算机网络: "/images/practice-computer_network.webp",
};

const MODES: Array<{
  value: PracticeMode;
  label: string;
  description: string;
}> = [
  {
    value: "random",
    label: PRACTICE_MODE_LABELS.random,
    description: "从所选范围随机抽题",
  },
  {
    value: "sequential",
    label: PRACTICE_MODE_LABELS.sequential,
    description: "按章节诊断推进，题量自动确定",
  },
  {
    value: "smart",
    label: PRACTICE_MODE_LABELS.smart,
    description: "优先薄弱知识点与推荐题",
  },
];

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
  useResetPracticeScrollOnMount("[data-practice-setup]");
  const [subjectId, setSubjectId] = useState<number | null>(
    initial.subjectId ?? null,
  );
  const [mode, setMode] = useState<PracticeMode>(
    normalizePracticeMode(initial.mode),
  );
  const [count, setCount] = useState(() =>
    normalizePracticeCount(initial.count),
  );
  const [recent] = useState<RecentPracticeSubject[]>(
    () => (userId != null ? readRecentPracticeSubjects(userId) : []),
  );
  const [scopeDismissed, setScopeDismissed] = useState(false);

  const subjects = useQuery({
    queryKey: ["learner", userId, "practice-subjects", "available"],
    queryFn: () => learnerGet<LearnerSubjectNode[]>("/practice/subjects", { available_only: true }),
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
    selected?.node.display_name || selected?.node.subject_name || "";
  const coverImage =
    SUBJECT_COVERS[selected?.node.subject_code ?? ""] ??
    SUBJECT_COVERS[displaySubjectName];
  const coverTimer = useRef<number | null>(null);
  const [coverTransition, setCoverTransition] = useState<{ from: string | null; to: string | null } | null>(null);
  useEffect(() => () => {
    if (coverTimer.current != null) window.clearTimeout(coverTimer.current);
  }, []);
  const selectSubject = (nextId: number) => {
    const next = flatSubjects.find((item) => item.node.subject_id === nextId)?.node;
    const nextName = next?.display_name || next?.subject_name || "";
    const nextImage = SUBJECT_COVERS[next?.subject_code ?? ""] ?? SUBJECT_COVERS[nextName] ?? null;
    const sameSubject = nextId === effectiveSubjectId;
    if (!sameSubject) {
      setCoverTransition({ from: coverImage ?? null, to: nextImage });
      if (coverTimer.current != null) window.clearTimeout(coverTimer.current);
      coverTimer.current = window.setTimeout(() => {
        setCoverTransition(null);
        coverTimer.current = null;
      }, 480);
    }
    setSubjectId(nextId);
  };

  const selectedSubjectHasChildren = selected?.node.has_children ?? (selected?.node.children?.length ?? 0) > 0;
  const sequentialBlocked = !lockedByRedo && mode === "sequential" && selectedSubjectHasChildren;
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
  const automaticCount = !lockedByRedo && mode === "sequential";
  const effectiveCount = lockedByRedo
    ? Math.min(PRACTICE_MAX_QUESTIONS, initial.questionIds?.length ?? 0)
    : count;

  const handleStart = () => {
    if (effectiveSubjectId == null || !canStart) return;
    if (userId != null) {
      writeRecentPracticeSubject(userId, {
        id: effectiveSubjectId,
        name: displaySubjectName || "科目",
      });
    }
    onStart({
      subjectId: effectiveSubjectId,
      subjectName: displaySubjectName || "科目",
      mode: initial.questionIds?.length ? "random" : mode,
      count: effectiveCount,
      knowledgePointId: scopeApplies ? scopedKnowledgePointId : undefined,
      includeDescendants:
        scopeApplies
          ? (initial.includeDescendants ?? false)
          : undefined,
      questionIds: initial.questionIds,
    });
  };

  const availableRecent = recent.filter(({ id }) => flatSubjects.some(({ node }) => node.subject_id === id));
  const modeLabel = practiceModeLabel(mode, initial.questionIds);
  const countLabel = automaticCount ? "自动题量" : effectiveCount + " 题";
  const countIndex = Math.max(0, PRACTICE_COUNT_STOPS.indexOf(count));
  const duration = automaticCount ? "题量由章节诊断确定" : `预计用时 ${estimatePracticeMinutes(effectiveCount)} 分钟`;

  return (
    <div data-practice-setup className={`${common.workspace} ${styles.setup}`}>
      <div className={styles.settings}>
        <header className={styles.heading}>
          <h1>{lockedByRedo ? "错题重练" : "刷题练习"}</h1>
          <div className={styles.shortcuts}>
            <MiniProgram />
            <Link href="/mistakes">错题本 <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </div>
        </header>

        <section className={styles.section}>
          <div className={styles.line}>
            <h2>练习科目</h2>
            {availableRecent.length > 0 && !lockedByRedo && (
              <div className={styles.recent}>
                <span>最近</span>
                {availableRecent.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={loading}
                    aria-pressed={effectiveSubjectId === item.id}
                    onClick={() => selectSubject(item.id)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {subjects.isLoading ? (
            <p role="status" className={styles.message}>正在加载科目…</p>
          ) : subjects.isError ? (
            <div role="alert" className={styles.message}>
              科目加载失败
              <Button variant="ghost" onClick={() => void subjects.refetch()}>重新加载</Button>
            </div>
          ) : lockedByRedo ? (
            <p className={styles.message}>{displaySubjectName || "错题本"} · 本次练习所选的 {effectiveCount} 道错题</p>
          ) : flatSubjects.length === 0 ? (
            <p className={styles.message}>当前没有可用科目，请联系管理员启用科目。</p>
          ) : (
            <SubjectTreePicker
              nodes={subjects.data ?? []}
              selectedId={effectiveSubjectId}
              disabled={loading}
              onSelect={(node) => selectSubject(node.subject_id)}
            />
          )}
          {scopedKnowledgePointId != null && (
            <div className={styles.scope}>
              <span>
                知识点专项 · {scopeLabel}
                {scopeApplies && initial.includeDescendants ? "（含子知识点）" : ""}
                {!scopeApplies ? "（仅随机模式生效）" : ""}
              </span>
              <Button variant="ghost" size="sm" disabled={loading} onClick={() => setScopeDismissed(true)}>
                <X size={16} aria-hidden="true" />改为全科目
              </Button>
            </div>
          )}
        </section>

        {!lockedByRedo && (
          <>
            <section className={styles.section}>
              <h2>练习模式</h2>
              <div role="radiogroup" aria-label="选择练习模式" className={styles.modes}>
                {MODES.map((item) => {
                  const blocked = item.value === "sequential" && selectedSubjectHasChildren;
                  return (
                    <label key={item.value} className={styles.choice}>
                      <input
                        type="radio"
                        name="practice-mode"
                        checked={mode === item.value}
                        disabled={blocked || loading}
                        onChange={() => setMode(item.value)}
                      />
                      <span>{item.label}</span>
                      <small>{blocked ? "选择子科目后可用" : item.description}</small>
                    </label>
                  );
                })}
              </div>
            </section>
            <section className={styles.section}>
              <div className={styles.line}>
                <h2>练习题量</h2>
                <span className={styles.count}>{automaticCount ? "由章节诊断自动确定" : countLabel}</span>
              </div>
              <div className={styles.scale}>
                <Slider
                  value={[countIndex]}
                  onValueChange={([index]) => {
                    const next = PRACTICE_COUNT_STOPS[index];
                    if (!automaticCount && next !== undefined) setCount(next);
                  }}
                  min={0}
                  max={PRACTICE_COUNT_STOPS.length - 1}
                  step={1}
                  disabled={loading || automaticCount}
                  aria-label="选择题量"
                  aria-valuetext={automaticCount ? "由章节诊断自动确定" : countLabel}
                />
                <div className={styles.stops} role="group" aria-label="题量快捷选择">
                  {PRACTICE_COUNT_STOPS.map((stop) => (
                    <button
                      key={stop}
                      type="button"
                      aria-label={stop + " 题"}
                      aria-pressed={!automaticCount && stop === count}
                      disabled={loading || automaticCount}
                      onClick={() => setCount(stop)}
                    >
                      {stop}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      <aside className={styles.preview} aria-label="本组练习">
        <div className={styles.previewInner}>
          <div className={styles.book} aria-hidden="true">
            <div className={styles.cover}>
              {coverTransition ? (
                <>
                  {coverTransition.from && <span className={`${styles.coverArt} ${styles.coverArtFrom}`} style={{ backgroundImage: `url("${coverTransition.from}")` }} />}
                  {coverTransition.to && <span className={`${styles.coverArt} ${styles.coverArtTo}`} style={{ backgroundImage: `url("${coverTransition.to}")` }} />}
                </>
              ) : coverImage ? (
                <span className={styles.coverArt} style={{ backgroundImage: `url("${coverImage}")` }} />
              ) : null}
              <span className={styles.imprint}>MemoGrad</span>
              <strong data-long={displaySubjectName.length > 7}>{displaySubjectName || "练习册"}</strong>
              <span className={styles.coverMeta}>{modeLabel} · {countLabel}</span>
            </div>
          </div>
          <div className={styles.start}>
            <div className={styles.summary} aria-live="polite">
              <strong>{displaySubjectName || "练习"} · {modeLabel} · {countLabel}</strong>
              <span>{sequentialBlocked ? "顺序推进需选择子科目" : duration}</span>
            </div>
            <Button type="button" onClick={handleStart} disabled={!canStart}>
              {loading ? "正在取题…" : "开始练习"}
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
      </aside>
    </div>
  );
}
