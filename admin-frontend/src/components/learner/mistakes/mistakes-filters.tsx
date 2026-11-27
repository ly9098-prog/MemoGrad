"use client";

import { useEffect, useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import type { WrongQuestionFilters } from "@/lib/api/learner-types";
import type { FlatLearnerSubject } from "@/lib/learner/subjects";
import { learnerSubjectLabel } from "@/lib/learner/subjects";
import {
  WRONG_QUESTION_ERROR_TYPES,
  countActiveFilters,
} from "@/lib/learner/mistakes";

export function MistakesFilters({
  filters,
  subjects,
  onChange,
  onReset,
}: {
  filters: WrongQuestionFilters;
  subjects: FlatLearnerSubject[];
  onChange: (next: WrongQuestionFilters) => void;
  onReset: () => void;
}) {
  const activeCount = countActiveFilters(filters);
  const [topicDraft, setTopicDraft] = useState(filters.topic ?? "");

  useEffect(() => {
    setTopicDraft(filters.topic ?? "");
  }, [filters.topic]);

  const commitTopic = () => {
    const next = topicDraft.trim();
    if ((filters.topic ?? "") === next) return;
    onChange({ ...filters, topic: next || undefined });
  };

  return (
    <section className="rounded-[18px] border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          筛选
          {activeCount > 0 ? (
            <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
              {activeCount}
            </span>
          ) : null}
        </h2>
        {activeCount > 0 ? (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            重置筛选
          </button>
        ) : null}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-[11px] text-muted-foreground">
          科目
          <select
            value={filters.subject_id ?? ""}
            onChange={(event) => {
              const value = Number(event.target.value);
              onChange({
                ...filters,
                subject_id: Number.isInteger(value) && value > 0 ? value : undefined,
              });
            }}
            className="mt-1.5 min-h-10 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">全部科目</option>
            {subjects.map(({ node, depth }) => (
              <option key={node.subject_id} value={node.subject_id}>
                {"— ".repeat(Math.min(depth, 2))}
                {learnerSubjectLabel(node)}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] text-muted-foreground">
          错因
          <select
            value={filters.error_type ?? ""}
            onChange={(event) =>
              onChange({
                ...filters,
                error_type: event.target.value || undefined,
              })
            }
            className="mt-1.5 min-h-10 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">全部错因</option>
            {WRONG_QUESTION_ERROR_TYPES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] text-muted-foreground">
          知识点
          <input
            type="text"
            value={topicDraft}
            onChange={(event) => setTopicDraft(event.target.value)}
            onBlur={commitTopic}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            placeholder="输入后回车筛选"
            className="mt-1.5 min-h-10 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        <label className="text-[11px] text-muted-foreground">
          加入日期起
          <input
            type="date"
            value={filters.date_from ?? ""}
            onChange={(event) =>
              onChange({
                ...filters,
                date_from: event.target.value || undefined,
              })
            }
            className="mt-1.5 min-h-10 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        <label className="text-[11px] text-muted-foreground">
          加入日期止
          <input
            type="date"
            value={filters.date_to ?? ""}
            onChange={(event) =>
              onChange({
                ...filters,
                date_to: event.target.value || undefined,
              })
            }
            className="mt-1.5 min-h-10 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
    </section>
  );
}