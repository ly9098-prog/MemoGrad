"use client";

import { ArrowDown } from "lucide-react";
import { nextKnowledgePracticeSort } from "@/lib/learner/knowledge-practice-motion";
import type { KnowledgePracticeSort } from "@/lib/learner/knowledge-practice";
import styles from "./knowledge-practice.module.css";

export function KnowledgeSortButton({
  sort,
  onSort,
}: {
  sort: KnowledgePracticeSort;
  onSort: (sort: KnowledgePracticeSort) => void;
}) {
  const next = nextKnowledgePracticeSort(sort);
  const label = sort === "outline" ? "按目录排序" : "题量由多到少";
  const nextLabel = next === "outline" ? "按目录排序" : "题量由多到少";
  return <button
    type="button"
    className={styles.sortButton}
    data-sort={sort}
    data-knowledge-sort
    aria-label={`${label}，点击切换到${nextLabel}`}
    onClick={() => onSort(next)}
  >
    <ArrowDown size={15} aria-hidden="true" className={styles.sortArrow} />
    <span>{label}</span>
  </button>;
}
