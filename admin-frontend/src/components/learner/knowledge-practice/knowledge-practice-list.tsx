"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LearnerEmpty, LearnerLinkButton } from "@/components/learner/ui/learner-ui";
import { knowledgePracticeHref, type KnowledgePracticePoint } from "@/lib/learner/knowledge-practice";
import {
  calculateKnowledgeRowFlips,
  KNOWLEDGE_FLIP_DURATION_MS,
  KNOWLEDGE_FLIP_EASING,
  KNOWLEDGE_HEIGHT_DURATION_MS,
  KNOWLEDGE_HEIGHT_EASING,
  shouldAnimateKnowledgeHeight,
  type PositionedKnowledgeRow,
} from "@/lib/learner/knowledge-practice-motion";
import { outlineLabel } from "@/lib/knowledge-outline";
import styles from "./knowledge-practice.module.css";

export function KnowledgePracticeList({ points, count, returnTo, filtered, onReset, resetKey }: {
  points: KnowledgePracticePoint[];
  count: number;
  returnTo: string;
  filtered: boolean;
  onReset: () => void;
  resetKey?: string;
}) {
  const [limitState, setLimitState] = useState({ key: resetKey, limit: 20 });
  if (limitState.key !== resetKey) {
    setLimitState({ key: resetKey, limit: 20 });
  }
  const limit = limitState.key === resetKey ? limitState.limit : 20;
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const previousPositions = useRef(new Map<string, number>());
  const previousHeight = useRef<number | null>(null);
  const rowAnimations = useRef<Animation[]>([]);
  const heightAnimation = useRef<Animation | null>(null);
  const visiblePoints = useMemo(() => points.slice(0, limit), [points, limit]);
  const motionKey = `${visiblePoints.map((point) =>
    `${point.knowledge_point_id}:${point.question_count ?? "unknown"}:${point.answered_count ?? "unknown"}`,
  ).join("|")}|${limit}`;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const reducedMotion = typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

    for (const animation of rowAnimations.current) animation.cancel();
    rowAnimations.current = [];

    const listTop = listRef.current?.getBoundingClientRect().top ?? 0;
    const currentRows: PositionedKnowledgeRow[] = [];
    const rowElements = new Map<string, HTMLElement>();
    for (const row of Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-knowledge-point-id]") ?? [])) {
      const key = row.dataset.knowledgePointId;
      if (!key) continue;
      currentRows.push({ key, top: row.getBoundingClientRect().top - listTop });
      rowElements.set(key, row);
    }
    const flips = calculateKnowledgeRowFlips(previousPositions.current, currentRows, reducedMotion);
    for (const flip of flips) {
      const row = rowElements.get(flip.key);
      if (!row) continue;
      row.dataset.flipping = "true";
      const animation = row.animate([
        { transform: `translateY(${flip.delta}px)` },
        { transform: "translateY(0)" },
      ], {
        duration: KNOWLEDGE_FLIP_DURATION_MS,
        easing: KNOWLEDGE_FLIP_EASING,
      });
      rowAnimations.current.push(animation);
      const clear = () => {
        if (rowAnimations.current.includes(animation)) delete row.dataset.flipping;
      };
      animation.addEventListener("finish", clear, { once: true });
      animation.addEventListener("cancel", clear, { once: true });
    }
    previousPositions.current = new Map(currentRows.map((row) => [row.key, row.top]));

    const currentHeight = content.getBoundingClientRect().height;
    let startHeight = previousHeight.current;
    if (heightAnimation.current) {
      if (!reducedMotion) startHeight = viewport.getBoundingClientRect().height;
      heightAnimation.current.cancel();
      heightAnimation.current = null;
    }
    if (startHeight !== null && shouldAnimateKnowledgeHeight(startHeight, currentHeight, reducedMotion)) {
      viewport.dataset.animating = "true";
      const animation = viewport.animate([
        { height: `${startHeight}px` },
        { height: `${currentHeight}px` },
      ], {
        duration: KNOWLEDGE_HEIGHT_DURATION_MS,
        easing: KNOWLEDGE_HEIGHT_EASING,
      });
      heightAnimation.current = animation;
      const clear = () => {
        if (viewport.dataset.animating === "true") delete viewport.dataset.animating;
        if (heightAnimation.current === animation) heightAnimation.current = null;
      };
      animation.addEventListener("finish", clear, { once: true });
      animation.addEventListener("cancel", clear, { once: true });
    }
    previousHeight.current = currentHeight;
  }, [motionKey]);

  useEffect(() => () => {
    for (const animation of rowAnimations.current) animation.cancel();
    heightAnimation.current?.cancel();
  }, []);

  return <div ref={viewportRef} className={styles.listViewport} data-knowledge-list>
    <div ref={contentRef} className={styles.listContent}>
      {!points.length ? <LearnerEmpty icon={filtered ? <SearchX size={20} /> : <BookOpen size={20} />}
        title={filtered ? "没有找到匹配的知识点" : "这里还没有知识点"}
        description={filtered ? "试试其他关键词，或清除列表筛选。" : "可以切换其他科目，稍后再来看看。"}
        action={filtered ? <Button variant="secondary" onClick={onReset}>清除筛选</Button> : undefined} />
        : <>
          <ol ref={listRef} className={styles.practiceList}>
            {visiblePoints.map((point, index) => <li
              key={point.knowledge_point_id}
              data-knowledge-point-id={point.knowledge_point_id}
              className={styles.practiceRow}
            >
              <span className={styles.rowNumber}>{String(index + 1).padStart(2, "0")}</span>
              <div className={styles.rowContent}>
                <p className={styles.breadcrumb}>{point.outline_path?.slice(0, -1).join(" / ") || point.chapter_name || point.subject_name}</p>
                <h3>{outlineLabel(point)}</h3>
                <p className={styles.rowMeta}><span>{point.question_count == null ? "题量暂不可用" : `${point.question_count} 道题`}</span><span>{point.answered_count == null ? "知识点作答统计暂不可用" : `答题记录 ${point.answered_count}`}</span></p>
              </div>
              <div className={styles.rowAction}>
                {point.question_count == null ? <span className={styles.noQuestions}>题量暂不可用</span>
                  : point.question_count === 0 ? <span className={styles.noQuestions}>暂未收录题目</span>
                    : <LearnerLinkButton size="sm" variant="secondary" className={styles.practiceAction}
                      href={knowledgePracticeHref(point.subject_id, point, count, returnTo)} prefetch={false}>
                      练这一点<span className="sr-only">：{outlineLabel(point)}</span><ArrowUpRight size={15} aria-hidden="true" />
                    </LearnerLinkButton>}
              </div>
            </li>)}
          </ol>
          {points.length > limit && <div className={styles.loadMore}><Button variant="ghost" onClick={() => setLimitState({ key: resetKey, limit: limit + 20 })}>再显示 {Math.min(20, points.length - limit)} 个知识点</Button></div>}
        </>}
    </div>
  </div>;
}
