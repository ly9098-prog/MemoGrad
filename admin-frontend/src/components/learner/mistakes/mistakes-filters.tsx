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
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";

const FIELD_CLASS =
  "mt-1.5 h-10 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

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
    <section className="border-t border-border/60 px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-baseline gap-2 text-[13px] font-semibold text-foreground">
            筛选
            {activeCount > 0 ? (
              <span className="text-[11px] font-normal tabular-nums text-primary">{activeCount} 项生效</span>
            ) : (
              <span className="text-[11px] font-normal text-muted-foreground">按科目、错因、知识点与日期缩小范围</span>
            )}
          </h2>
        </div>
        {activeCount > 0 ? (
          <Button type="button" variant="ghost" size="sm" className="whitespace-nowrap" onClick={onReset}>
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            重置
          </Button>
        ) : (
          <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground/70" aria-hidden="true" />
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block text-[11px] text-muted-foreground">
          科目
          <CustomSelect
            className="mt-1.5"
            value={filters.subject_id != null ? String(filters.subject_id) : ""}
            onChange={(value) => {
              const next = Number(value);
              onChange({
                ...filters,
                subject_id: Number.isInteger(next) && next > 0 ? next : undefined,
              });
            }}
            placeholder="全部科目"
            aria-label="筛选科目"
            options={[
              { value: "", label: "全部科目" },
              ...subjects.map(({ node, depth }) => ({
                value: String(node.subject_id),
                label: `${"— ".repeat(Math.min(depth, 2))}${learnerSubjectLabel(node)}`,
              })),
            ]}
          />
        </label>

        <label className="block text-[11px] text-muted-foreground">
          错因
          <CustomSelect
            className="mt-1.5"
            value={filters.error_type ?? ""}
            onChange={(value) =>
              onChange({
                ...filters,
                error_type: value || undefined,
              })
            }
            placeholder="全部错因"
            aria-label="筛选错因"
            options={[
              { value: "", label: "全部错因" },
              ...WRONG_QUESTION_ERROR_TYPES.map((item) => ({
                value: item.value,
                label: item.label,
              })),
            ]}
          />
        </label>

        <label className="block text-[11px] text-muted-foreground">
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
            className={`${FIELD_CLASS} placeholder:text-muted-foreground/60`}
          />
        </label>

        <div className="block text-[11px] text-muted-foreground sm:col-span-2">
          加入日期
          <DateRangePicker
            className="mt-1.5 w-full sm:w-full"
            dateLabel="错题加入日期"
            from={filters.date_from ?? ""}
            to={filters.date_to ?? ""}
            placeholder="全部日期"
            onChange={(range) =>
              onChange({
                ...filters,
                date_from: range.from || undefined,
                date_to: range.to || undefined,
              })
            }
          />
        </div>
      </div>
    </section>
  );
}