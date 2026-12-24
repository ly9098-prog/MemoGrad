"use client";

import { ArrowRight, Clock3, Eye, RotateCcw } from "lucide-react";
import type { WrongQuestionItem } from "@/lib/api/learner-types";
import { formatKnowledgePointNames } from "@/lib/learner/knowledge-points";
import {
  errorTypeLabel,
  formatReviewDue,
  groupWrongItemsBySubject,
  masteryPercentValue,
  masteryStatus,
  masteryStatusLabel,
  WRONG_QUESTION_GROUP_META,
  wrongQuestionExcerpt,
  wrongQuestionText,
} from "@/lib/learner/mistakes";
import { Button } from "@/components/ui/button";
import { CustomCheckbox } from "@/components/ui/custom-checkbox";
import { MathFormula } from "@/components/ui/math-formula";
import { ProgressRing } from "@/components/ui/progress-ring";
import { useStaggeredEntrance } from "@/components/motion/staggered-entrance";
import styles from "./mistakes.module.css";

const STATUS_TONE = {
  mastered: { text: "text-success", bar: "bg-success" },
  reviewing: { text: "text-warning-foreground", bar: "bg-warning" },
  unmastered: { text: "text-destructive", bar: "bg-destructive" },
} as const;

function MistakeCard({
  item,
  selected,
  batchMode,
  showSubject = true,
  onToggleSelect,
  onOpen,
  onRedo,
}: {
  item: WrongQuestionItem;
  selected: boolean;
  batchMode: boolean;
  showSubject?: boolean;
  onToggleSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onRedo: (item: WrongQuestionItem) => void;
}) {
  const status = masteryStatus(item);
  const tone = STATUS_TONE[status];
  const kp = formatKnowledgePointNames(item.knowledge_points, 2);
  const errorLabel = errorTypeLabel(item.error_type);
  const showErrorType = Boolean(errorLabel) && errorLabel !== "其他";

  return (
    <li
      className={`${styles.mistakeRow} group relative border-b border-border/60 transition-colors ${
        selected ? "bg-accent/30" : "hover:bg-secondary/25"
      }`}
    >
      <button
        type="button"
        onClick={() =>
          batchMode ? onToggleSelect(item.id) : onOpen(item.id)
        }
        aria-label={
          batchMode
            ? `选择错题：${wrongQuestionExcerpt(item.content, 30)}`
            : `查看错题详情：${wrongQuestionExcerpt(item.content, 30)}`
        }
        className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      <div className="pointer-events-none relative z-10 flex items-start gap-3.5 px-5 py-4.5 sm:gap-4 sm:px-6 sm:py-5">
        <span className="pointer-events-auto mt-0.5">
          <CustomCheckbox
            checked={selected}
            onCheckedChange={() => onToggleSelect(item.id)}
            aria-label={`选择错题：${wrongQuestionExcerpt(item.content, 30)}`}
          />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-4 text-muted-foreground">
            {showSubject && item.subject_name ? (
              <span className="font-medium text-foreground">{item.subject_name}</span>
            ) : null}
            {kp ? (
              <>
                {showSubject && item.subject_name ? (
                  <span className="text-border" aria-hidden="true">
                    ·
                  </span>
                ) : null}
                <span className="truncate">{kp}</span>
              </>
            ) : null}
            {showErrorType ? (
              <span className="rounded-md border border-border/50 bg-secondary/50 px-1.5 py-0.5 text-[10px] text-secondary-foreground">
                {errorLabel}
              </span>
            ) : null}
            <span
              className={`ms-auto inline-flex items-center gap-1 ${tone.text}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${tone.bar}`}
                aria-hidden="true"
              />
              {masteryStatusLabel(status)}
            </span>
          </div>
          <div className="mt-2 line-clamp-2 max-w-[880px] text-[14px] font-medium leading-6 text-foreground transition-colors sm:text-[15px] sm:leading-7 group-hover:text-primary">
            <MathFormula text={wrongQuestionText(item.content)} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] leading-4 text-muted-foreground">
            <span className="tabular-nums">错 {item.wrong_count} 次</span>
            <span className="tabular-nums">
              复习 {item.review_record_count ?? item.review_count} 次
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock3 className="h-3 w-3" aria-hidden="true" />
              {formatReviewDue(item.next_review_at)}
            </span>
            <span className="ms-auto inline-flex items-center gap-2 text-[11px] text-muted-foreground">
              掌握
              <ProgressRing
                value={masteryPercentValue(item.mastery_percent)}
                size={40}
                strokeWidth={4}
                ariaLabel={`掌握度 ${Math.round(masteryPercentValue(item.mastery_percent))}%`}
                indicatorClassName={tone.text}
              />
            </span>
          </div>
        </div>

        <div className="pointer-events-none relative z-20 flex shrink-0 flex-col gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpen(item.id)}
            className="pointer-events-auto h-8 gap-1.5 px-2 text-[11px]"
            aria-label="查看错题详情"
            title="查看错题详情"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span className="hidden md:inline">详情</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onRedo(item)}
            className="pointer-events-auto h-8 gap-1.5 px-2 text-[11px] text-primary hover:text-primary"
            aria-label="重练这道错题"
            title="重练这道错题"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span className="hidden md:inline">重练</span>
          </Button>
        </div>
      </div>
    </li>
  );
}

function MistakeList({
  items,
  selectedIds,
  batchMode,
  showSubject = true,
  onToggleSelect,
  onOpen,
  onRedo,
}: {
  items: WrongQuestionItem[];
  selectedIds: Set<number>;
  batchMode: boolean;
  showSubject?: boolean;
  onToggleSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onRedo: (item: WrongQuestionItem) => void;
}) {
  const entranceRef = useStaggeredEntrance<HTMLUListElement>({
    itemCount: items.length,
    animationKey: items.map((item) => item.id).join(","),
  });
  if (items.length === 0) {
    return (
      <p className="px-5 py-8 text-center text-xs leading-5 text-muted-foreground">
        当前条件下没有错题。
      </p>
    );
  }
  return (
    <ul ref={entranceRef}>
      {items.map((item) => (
        <MistakeCard
          key={item.id}
          item={item}
          selected={selectedIds.has(item.id)}
          batchMode={batchMode}
          showSubject={showSubject}
          onToggleSelect={onToggleSelect}
          onOpen={onOpen}
          onRedo={onRedo}
        />
      ))}
    </ul>
  );
}

export function GroupedMistakeList({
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
    <div>
      {groupWrongItemsBySubject(items).map((group) => (
        <section
          key={group.subjectId}
          className={styles.groupBlock}
        >
          <header className={`${styles.groupHeading} flex items-center justify-between gap-3 px-5 py-3 sm:px-6`}>
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                aria-hidden="true"
              />
              <h3 className="truncate text-[13px] font-semibold text-foreground">
                {group.subjectName}
              </h3>
              <span className="shrink-0 rounded-full bg-card px-2 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                {group.items.length} 道
              </span>
            </div>
          </header>
          <MistakeList
            items={group.items}
            selectedIds={selectedIds}
            batchMode={batchMode}
            showSubject={false}
            onToggleSelect={onToggleSelect}
            onOpen={onOpen}
            onRedo={onRedo}
          />
        </section>
      ))}
    </div>
  );
}

export function TaskFlowGroup({
  groupKey,
  title,
  total,
  items,
  onOpen,
  onRedo,
  onViewAll,
  selectedIds,
  onToggleSelect,
}: {
  groupKey: string;
  title: string;
  total: number;
  items: WrongQuestionItem[];
  onOpen: (id: number) => void;
  onRedo: (item: WrongQuestionItem) => void;
  onViewAll: () => void;
  selectedIds: Set<number>;
  onToggleSelect: (id: number) => void;
}) {
  const meta = WRONG_QUESTION_GROUP_META[groupKey] ?? {
    dot: "bg-border",
    description: "",
  };
  return (
    <section
      id={`mistakes-group-${groupKey}`}
      className={`${styles.groupBlock} scroll-mt-4`}
      data-group={groupKey}
    >
      <header className={`${styles.groupHeading} flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6`}>
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`}
            aria-hidden="true"
          />
          <h3 className="flex items-baseline gap-2 text-[14px] font-semibold text-foreground">
            {title}
            <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-normal tabular-nums text-muted-foreground">
              {total} 条
            </span>
          </h3>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            {meta.description}
          </span>
          {total > items.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onViewAll}
              className="h-7 gap-1 px-1 text-xs font-medium text-primary hover:text-primary-hover"
            >
              查看全部
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </header>
      <MistakeList
        items={items}
        selectedIds={selectedIds}
        batchMode={false}
        onToggleSelect={onToggleSelect}
        onOpen={onOpen}
        onRedo={onRedo}
      />
    </section>
  );
}
