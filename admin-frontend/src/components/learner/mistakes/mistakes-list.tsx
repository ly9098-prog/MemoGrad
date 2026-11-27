"use client";

import { ArrowRight, Clock3, Eye, RotateCcw } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import type { WrongQuestionItem } from "@/lib/api/learner-types";
import {
  errorTypeLabel,
  formatMasteryPercent,
  formatReviewDue,
  masteryPercentValue,
  masteryStatus,
  masteryStatusLabel,
  masteryTone,
  wrongQuestionExcerpt,
} from "@/lib/learner/mistakes";

function knowledgePointNames(item: WrongQuestionItem): string {
  return (item.knowledge_points ?? [])
    .map((point) => {
      if (typeof point === "string") return point;
      if (point && typeof point === "object") {
        const record = point as Record<string, unknown>;
        return String(record.name ?? record.knowledge_point ?? "");
      }
      return "";
    })
    .filter(Boolean)
    .slice(0, 2)
    .join(" · ");
}

export function MistakeCard({
  item,
  selected,
  batchMode,
  onToggleSelect,
  onOpen,
  onRedo,
}: {
  item: WrongQuestionItem;
  selected: boolean;
  batchMode: boolean;
  onToggleSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onRedo: (item: WrongQuestionItem) => void;
}) {
  const status = masteryStatus(item);
  const kp = knowledgePointNames(item);

  return (
    <article
      className={`relative rounded-xl border bg-card p-3.5 transition-colors ${
        selected ? "border-primary/40 bg-accent/35" : "border-border hover:border-primary/20"
      }`}
    >
      <div className="flex items-start gap-3">
        {batchMode ? (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(item.id)}
            aria-label={`选择错题：${wrongQuestionExcerpt(item.content, 30)}`}
            className="mt-1 h-4 w-4 shrink-0 rounded border-border text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        ) : null}

        <button
          type="button"
          onClick={() => onOpen(item.id)}
          className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
            <span className="rounded-full bg-secondary px-1.5 py-0.5">
              {errorTypeLabel(item.error_type)}
            </span>
            {item.subject_name ? <span>{item.subject_name}</span> : null}
            {kp ? <span className="truncate">{kp}</span> : null}
          </div>
          <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-foreground">
            {wrongQuestionExcerpt(item.content, 120)}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
            <span>错 {item.wrong_count} 次</span>
            <span>复习 {item.review_record_count ?? item.review_count} 次</span>
            <span className="inline-flex items-center gap-1">
              <Clock3 className="h-2.5 w-2.5" aria-hidden="true" />
              {formatReviewDue(item.next_review_at)}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
              <span
                className={`block h-full rounded-full ${
                  status === "mastered"
                    ? "bg-success"
                    : status === "reviewing"
                      ? "bg-warning"
                      : "bg-destructive"
                }`}
                style={{
                  width: `${Math.max(2, masteryPercentValue(item.mastery_percent))}%`,
                }}
              />
            </div>
            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
              掌握 {formatMasteryPercent(item.mastery_percent)}
            </span>
          </div>
        </button>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusBadge
            tone={masteryTone(status)}
            variant="compact"
            className="whitespace-nowrap"
          >
            {masteryStatusLabel(status)}
          </StatusBadge>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => onOpen(item.id)}
              className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="查看错题详情"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onRedo(item)}
              className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-card text-primary transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="重练这道错题"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export function MistakeList({
  items,
  selectedIds,
  batchMode,
  onToggleSelect,
  onOpen,
  onRedo,
}: {
  items: WrongQuestionItem[];
  selectedIds: Set<number>;
  batchMode: boolean;
  onToggleSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onRedo: (item: WrongQuestionItem) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-xs leading-5 text-muted-foreground">
        当前条件下没有错题。
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <MistakeCard
          key={item.id}
          item={item}
          selected={selectedIds.has(item.id)}
          batchMode={batchMode}
          onToggleSelect={onToggleSelect}
          onOpen={onOpen}
          onRedo={onRedo}
        />
      ))}
    </div>
  );
}

export function TaskFlowGroup({
  title,
  total,
  items,
  onOpen,
  onRedo,
  onViewAll,
}: {
  title: string;
  total: number;
  items: WrongQuestionItem[];
  onOpen: (id: number) => void;
  onRedo: (item: WrongQuestionItem) => void;
  onViewAll: () => void;
}) {
  return (
    <section className="rounded-[18px] border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">
          {title}
          <span className="ml-2 text-[11px] font-normal text-muted-foreground">
            {total} 条
          </span>
        </h3>
        {total > items.length ? (
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            查看全部
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="mt-3">
        <MistakeList
          items={items}
          selectedIds={new Set()}
          batchMode={false}
          onToggleSelect={() => undefined}
          onOpen={onOpen}
          onRedo={onRedo}
        />
      </div>
    </section>
  );
}