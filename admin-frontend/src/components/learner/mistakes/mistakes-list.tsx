"use client";

import Link from "next/link";
import { ArrowRight, Clock3, Eye, RotateCcw } from "lucide-react";
import type { WrongQuestionItem } from "@/lib/api/learner-types";
import {
  errorTypeLabel,
  formatMasteryPercent,
  formatReviewDue,
  masteryPercentValue,
  masteryStatus,
  masteryStatusLabel,
  wrongQuestionExcerpt,
} from "@/lib/learner/mistakes";

const STATUS_TONE = {
  mastered: { text: "text-success", bar: "bg-success" },
  reviewing: { text: "text-warning-foreground", bar: "bg-warning" },
  unmastered: { text: "text-destructive", bar: "bg-destructive" },
} as const;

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
  const tone = STATUS_TONE[status];
  const kp = knowledgePointNames(item);
  const errorLabel = errorTypeLabel(item.error_type);
  const showErrorType = Boolean(errorLabel) && errorLabel !== "其他";

  return (
    <li
      className={`relative px-5 py-4 transition-colors sm:px-6 ${
        selected ? "bg-accent/30" : "hover:bg-secondary/20"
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
          className="min-w-0 flex-1 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[11px] leading-4 text-muted-foreground">
            {item.subject_name ? (
              <span className="font-medium text-foreground">{item.subject_name}</span>
            ) : null}
            {kp ? (
              <>
                {item.subject_name ? <span className="text-border">·</span> : null}
                <span className="truncate">{kp}</span>
              </>
            ) : null}
            {showErrorType ? (
              <>
                <span className="text-muted-foreground/40">·</span>
                <span>{errorLabel}</span>
              </>
            ) : null}
          </div>
          <p className="mt-1.5 line-clamp-2 text-[13px] leading-6 text-foreground">
            {wrongQuestionExcerpt(item.content, 120)}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-4 text-muted-foreground">
            <span className="tabular-nums">错 {item.wrong_count} 次</span>
            <span className="tabular-nums">
              复习 {item.review_record_count ?? item.review_count} 次
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock3 className="h-3 w-3" aria-hidden="true" />
              {formatReviewDue(item.next_review_at)}
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-secondary">
              <span
                className={`block h-full rounded-full ${tone.bar}`}
                style={{ width: `${Math.max(2, masteryPercentValue(item.mastery_percent))}%` }}
              />
            </div>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              掌握 {formatMasteryPercent(item.mastery_percent)}
            </span>
          </div>
        </button>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className={`text-[11px] font-medium leading-4 ${tone.text}`}>
            {masteryStatusLabel(status)}
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => onOpen(item.id)}
              className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="查看错题详情"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onRedo(item)}
              className="grid h-8 w-8 place-items-center rounded-md text-primary transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="重练这道错题"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </li>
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
      <p className="px-5 py-8 text-center text-xs leading-5 text-muted-foreground">
        当前条件下没有错题。
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border/60">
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
    </ul>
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
    <section className="border-t border-border/60">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-secondary/25 px-5 py-2.5 sm:px-6">
        <h3 className="flex items-baseline gap-2 text-[13px] font-semibold text-foreground">
          {title}
          <span className="text-[11px] font-normal tabular-nums text-muted-foreground">{total} 条</span>
        </h3>
        {total > items.length ? (
          <Link
            href="#"
            onClick={(event) => {
              event.preventDefault();
              onViewAll();
            }}
            className="inline-flex min-h-7 items-center gap-1 rounded text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            查看全部
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        ) : null}
      </header>
      <MistakeList
        items={items}
        selectedIds={new Set()}
        batchMode={false}
        onToggleSelect={() => undefined}
        onOpen={onOpen}
        onRedo={onRedo}
      />
    </section>
  );
}