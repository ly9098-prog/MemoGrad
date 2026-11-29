"use client";

import { Check } from "lucide-react";
import type { LearnerSubjectNode } from "@/lib/api/learner-types";
import { learnerSubjectLabel } from "@/lib/learner/subjects";
import { cn } from "@/lib/utils";

type SubjectTreePickerProps = {
  nodes: LearnerSubjectNode[];
  selectedId: number | null;
  disabled?: boolean;
  onSelect: (node: LearnerSubjectNode) => void;
};

function SelectionMark({
  active,
  compact = false,
}: {
  active: boolean;
  compact?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full border transition-colors",
        compact ? "h-4 w-4" : "h-[18px] w-[18px]",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-transparent",
      )}
    >
      <Check className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
    </span>
  );
}

function SubjectTile({
  node,
  active,
  disabled,
  onSelect,
}: {
  node: LearnerSubjectNode;
  active: boolean;
  disabled: boolean;
  onSelect: (node: LearnerSubjectNode) => void;
}) {
  const label = learnerSubjectLabel(node);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={() => onSelect(node)}
      className={cn(
        "flex min-h-10 w-full items-center justify-between gap-3 rounded-[9px] border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        active
          ? "border-primary/35 bg-accent text-foreground"
          : "border-border/65 bg-card/55 text-foreground/85 hover:border-primary/25 hover:bg-secondary/30",
      )}
    >
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium">{label}</span>
        {node.children.length > 0 ? (
          <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
            {node.children.length} 个方向
          </span>
        ) : null}
      </span>
      <SelectionMark active={active} compact />
    </button>
  );
}

function SubjectGroup({
  node,
  selectedId,
  disabled,
  onSelect,
}: {
  node: LearnerSubjectNode;
  selectedId: number | null;
  disabled: boolean;
  onSelect: (node: LearnerSubjectNode) => void;
}) {
  const label = learnerSubjectLabel(node);
  const parentActive = node.subject_id === selectedId;
  const selectedChild =
    node.children.find((child) => child.subject_id === selectedId) ?? null;
  const meta = selectedChild
    ? `已选 · ${learnerSubjectLabel(selectedChild)}`
    : parentActive
      ? `全部 · ${node.children.length} 个方向`
      : `${node.children.length} 个方向`;

  return (
    <section
      role="group"
      aria-label={`${label}子科目`}
      className="border-b border-border/60 py-4 last:border-b-0"
    >
      <div className="grid gap-3 sm:grid-cols-[172px_minmax(0,1fr)] sm:items-start sm:gap-5">
        <button
          type="button"
          role="radio"
          aria-checked={parentActive}
          disabled={disabled}
          onClick={() => onSelect(node)}
          className={cn(
            "-ml-2 flex min-w-0 items-start gap-3 rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            parentActive ? "bg-accent/40" : "hover:bg-secondary/30",
          )}
        >
          <span className="pt-0.5">
            <SelectionMark active={parentActive} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold text-foreground">
              {label}
            </span>
            <span
              className={cn(
                "mt-1 block truncate text-[11px]",
                selectedChild ? "text-primary" : "text-muted-foreground",
              )}
            >
              {meta}
            </span>
          </span>
        </button>
        <div className="grid gap-2 sm:grid-cols-2">
          {node.children.map((child) => (
            <SubjectTile
              key={child.subject_id}
              node={child}
              active={child.subject_id === selectedId}
              disabled={disabled}
              onSelect={onSelect}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function SubjectLeaf({
  node,
  active,
  disabled,
  onSelect,
}: {
  node: LearnerSubjectNode;
  active: boolean;
  disabled: boolean;
  onSelect: (node: LearnerSubjectNode) => void;
}) {
  return (
    <div className="border-b border-border/60 last:border-b-0">
      <button
        type="button"
        role="radio"
        aria-checked={active}
        disabled={disabled}
        onClick={() => onSelect(node)}
        className={cn(
          "-ml-2 flex min-h-11 w-[calc(100%+8px)] items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          active ? "bg-accent/40" : "hover:bg-secondary/30",
        )}
      >
        <SelectionMark active={active} />
        <span className="truncate text-[14px] font-semibold text-foreground">
          {learnerSubjectLabel(node)}
        </span>
      </button>
    </div>
  );
}

export function SubjectTreePicker({
  nodes,
  selectedId,
  disabled = false,
  onSelect,
}: SubjectTreePickerProps) {
  return (
    <div
      role="radiogroup"
      aria-label="选择科目"
      className="mt-4 border-t border-border/60"
    >
      {nodes.map((node) =>
        node.children.length > 0 ? (
          <SubjectGroup
            key={node.subject_id}
            node={node}
            selectedId={selectedId}
            disabled={disabled}
            onSelect={onSelect}
          />
        ) : (
          <SubjectLeaf
            key={node.subject_id}
            node={node}
            active={node.subject_id === selectedId}
            disabled={disabled}
            onSelect={onSelect}
          />
        ),
      )}
    </div>
  );
}
