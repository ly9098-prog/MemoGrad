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

function childrenOf(node: LearnerSubjectNode): LearnerSubjectNode[] {
  return Array.isArray(node.children) ? node.children : [];
}

function selectedDescendant(
  node: LearnerSubjectNode,
  selectedId: number | null,
): LearnerSubjectNode | null {
  if (selectedId == null) return null;
  for (const child of childrenOf(node)) {
    if (child.subject_id === selectedId) return child;
    const nested = selectedDescendant(child, selectedId);
    if (nested) return nested;
  }
  return null;
}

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
  const children = childrenOf(node);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={() => onSelect(node)}
      className={cn(
        "flex min-h-9 w-full items-center justify-between gap-2 rounded-[9px] border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        active
          ? "border-primary/35 bg-accent text-foreground"
          : "border-border/65 bg-card/55 text-foreground/85 hover:border-primary/25 hover:bg-secondary/30",
      )}
    >
      <span className="min-w-0">
        <span className="block truncate text-[12px] font-medium">
          {learnerSubjectLabel(node)}
        </span>
        {children.length > 0 ? (
          <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
            {children.length} 个方向
          </span>
        ) : null}
      </span>
      <SelectionMark active={active} compact />
    </button>
  );
}

function SubjectBranch({
  node,
  selectedId,
  disabled,
  onSelect,
  depth,
}: {
  node: LearnerSubjectNode;
  selectedId: number | null;
  disabled: boolean;
  onSelect: (node: LearnerSubjectNode) => void;
  depth: number;
}) {
  const children = childrenOf(node);
  const label = learnerSubjectLabel(node);
  const parentActive = node.subject_id === selectedId;
  const selectedChild = selectedDescendant(node, selectedId);
  const meta = selectedChild
    ? `已选 · ${learnerSubjectLabel(selectedChild)}`
    : parentActive
      ? `全部 · ${children.length} 个方向`
      : `${children.length} 个方向`;
  const hasNested = children.some((child) => childrenOf(child).length > 0);

  const parent = (
    <button
      type="button"
      role="radio"
      aria-checked={parentActive}
      disabled={disabled}
      onClick={() => onSelect(node)}
      className={cn(
        "-ml-2 flex min-w-0 items-start gap-2.5 rounded-lg px-2 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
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
            "mt-0.5 block truncate text-[10px]",
            selectedChild ? "text-primary" : "text-muted-foreground",
          )}
        >
          {meta}
        </span>
      </span>
    </button>
  );

  if (depth === 0) {
    return (
      <section
        role="group"
        aria-label={`${label}子科目`}
        className="border-b border-border/60 py-3 last:border-b-0"
      >
        <div className="grid gap-2.5 sm:grid-cols-[156px_minmax(0,1fr)] sm:items-start sm:gap-4">
          {parent}
          <div
            className={cn(
              "grid gap-2",
              hasNested ? "grid-cols-1" : "sm:grid-cols-2 xl:grid-cols-4",
            )}
          >
            {children.map((child) =>
              childrenOf(child).length > 0 ? (
                <SubjectBranch
                  key={child.subject_id}
                  node={child}
                  selectedId={selectedId}
                  disabled={disabled}
                  onSelect={onSelect}
                  depth={depth + 1}
                />
              ) : (
                <SubjectTile
                  key={child.subject_id}
                  node={child}
                  active={child.subject_id === selectedId}
                  disabled={disabled}
                  onSelect={onSelect}
                />
              ),
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="rounded-xl border border-border/60 bg-secondary/20 p-2.5">
      {parent}
      <div
        role="group"
        aria-label={`${label}子科目`}
        className="mt-2 grid gap-2 border-l border-border/70 pl-3 sm:grid-cols-2"
      >
        {children.map((child) =>
          childrenOf(child).length > 0 ? (
            <SubjectBranch
              key={child.subject_id}
              node={child}
              selectedId={selectedId}
              disabled={disabled}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ) : (
            <SubjectTile
              key={child.subject_id}
              node={child}
              active={child.subject_id === selectedId}
              disabled={disabled}
              onSelect={onSelect}
            />
          ),
        )}
      </div>
    </div>
  );
}

export function SubjectTreePicker({
  nodes,
  selectedId,
  disabled = false,
  onSelect,
}: SubjectTreePickerProps) {
  const groups = nodes.filter((node) => childrenOf(node).length > 0);
  const leaves = nodes.filter((node) => childrenOf(node).length === 0);

  return (
    <div
      role="radiogroup"
      aria-label="选择科目"
      className="mt-3 border-t border-border/60"
    >
      {groups.map((node) => (
        <SubjectBranch
          key={node.subject_id}
          node={node}
          selectedId={selectedId}
          disabled={disabled}
          onSelect={onSelect}
          depth={0}
        />
      ))}
      {leaves.length > 0 ? (
        <div className="grid gap-2 py-3 sm:grid-cols-2">
          {leaves.map((node) => (
            <SubjectTile
              key={node.subject_id}
              node={node}
              active={node.subject_id === selectedId}
              disabled={disabled}
              onSelect={onSelect}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
