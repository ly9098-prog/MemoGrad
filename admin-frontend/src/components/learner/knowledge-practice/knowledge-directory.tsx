"use client";

import { useId, useState } from "react";
import { ChevronDown, ListTree } from "lucide-react";
import { outlineLabel, type KnowledgeBranch } from "@/lib/knowledge-outline";
import type { KnowledgePracticePoint } from "@/lib/learner/knowledge-practice";
import styles from "./knowledge-practice.module.css";

function DirectoryBranch({ branch, selectedId, onSelect }: {
  branch: KnowledgeBranch<KnowledgePracticePoint>;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const { item, children } = branch;
  const label = outlineLabel(item);
  const select = <button type="button" aria-pressed={selectedId === item.knowledge_point_id}
    className={styles.directoryItem} onClick={() => onSelect(item.knowledge_point_id)}>
    <span>{label}</span><small>{item.question_count ?? "—"}</small>
  </button>;
  return <li>
    <div className={styles.branchRow}>
      {children.length > 0 ? <button
        type="button"
        className={styles.branchToggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        aria-label={`${expanded ? "收起" : "展开"}${label}`}
        onClick={() => setExpanded((value) => !value)}
      >
        <ChevronDown size={14} aria-hidden="true" />
      </button> : <span className={styles.branchSpacer} aria-hidden="true" />}
      {select}
    </div>
    {children.length > 0 && <div
      id={panelId}
      className={styles.branchPanel}
      data-expanded={expanded ? "true" : "false"}
      inert={!expanded}
      aria-hidden={!expanded}
    >
      <div className={styles.branchClip}>
        <ul>{children.map(child => <DirectoryBranch key={child.item.knowledge_point_id} branch={child} selectedId={selectedId} onSelect={onSelect} />)}</ul>
      </div>
    </div>}
  </li>;
}

export function KnowledgeDirectory({ tree, selectedId, subjectName, onSelect }: {
  tree: KnowledgeBranch<KnowledgePracticePoint>[];
  selectedId: number | null;
  subjectName: string;
  onSelect: (id: number | null) => void;
}) {
  const [open, setOpen] = useState(true);
  const panelId = useId();
  return <section className={styles.directory}>
    <button
      type="button"
      className={styles.directoryHeading}
      aria-expanded={open}
      aria-controls={panelId}
      onClick={() => setOpen((value) => !value)}
    >
      <span><ListTree size={17} aria-hidden="true" />知识点目录</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <div
      id={panelId}
      className={styles.directoryPanel}
      data-expanded={open ? "true" : "false"}
      inert={!open}
      aria-hidden={!open}
    >
      <div className={styles.directoryClip}>
        <nav className={styles.directoryBody} aria-label="选择练习知识范围">
          <button type="button" className={styles.allScope} aria-pressed={selectedId == null} onClick={() => onSelect(null)}>
            <span>全部知识点</span><small>{subjectName}</small>
          </button>
          {tree.length ? <ul className={styles.tree}>{tree.map(branch => <DirectoryBranch key={branch.item.knowledge_point_id} branch={branch} selectedId={selectedId} onSelect={onSelect} />)}</ul>
            : <p className={styles.directoryEmpty}>本科目还没有知识点目录</p>}
        </nav>
      </div>
    </div>
  </section>;
}
