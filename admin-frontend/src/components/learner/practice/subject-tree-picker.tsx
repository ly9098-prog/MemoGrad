"use client";

import { useId } from "react";
import type { LearnerSubjectNode } from "@/lib/api/learner-types";
import { learnerSubjectLabel } from "@/lib/learner/subjects";
import styles from "./practice-setup.module.css";

type SubjectTreePickerProps = {
  nodes: LearnerSubjectNode[];
  selectedId: number | null;
  disabled?: boolean;
  onSelect: (node: LearnerSubjectNode) => void;
};

export function SubjectTreePicker({ nodes, selectedId, disabled, onSelect }: SubjectTreePickerProps) {
  const name = useId();

  function choice(node: LearnerSubjectNode) {
    return (
      <label key={node.subject_id} className={styles.choice}>
        <input
          type="radio"
          name={name}
          checked={node.subject_id === selectedId}
          disabled={disabled}
          onChange={() => onSelect(node)}
        />
        <span>{learnerSubjectLabel(node)}</span>
      </label>
    );
  }

  function branch(node: LearnerSubjectNode) {
    if (!node.children?.length) return choice(node);
    return (
      <div key={node.subject_id} className={styles.branch} role="group" aria-label={learnerSubjectLabel(node)}>
        {choice(node)}
        <div className={styles.children}>{node.children.map(branch)}</div>
      </div>
    );
  }

  return (
    <div className={styles.subjects} role="radiogroup" aria-label="选择科目">
      {nodes.map(branch)}
    </div>
  );
}
