import { ChevronDown, ListTree } from "lucide-react";
import { outlineLabel, type KnowledgeBranch } from "@/lib/knowledge-outline";
import type { KnowledgePracticePoint } from "@/lib/learner/knowledge-practice";
import styles from "./knowledge-practice.module.css";

function DirectoryBranch({ branch, selectedId, onSelect }: {
  branch: KnowledgeBranch<KnowledgePracticePoint>;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}) {
  const { item, children } = branch;
  const label = outlineLabel(item);
  const select = <button type="button" aria-pressed={selectedId === item.knowledge_point_id}
    className={styles.directoryItem} onClick={() => onSelect(item.knowledge_point_id)}>
    <span>{label}</span><small>{item.question_count ?? "—"}</small>
  </button>;
  return <li>{children.length ? <details open className={styles.branch}>
    <summary aria-label={`展开或收起${label}`}><ChevronDown size={14} aria-hidden="true" /></summary>
    {select}
    <ul>{children.map(child => <DirectoryBranch key={child.item.knowledge_point_id} branch={child} selectedId={selectedId} onSelect={onSelect} />)}</ul>
  </details> : <div className={styles.leaf}>{select}</div>}</li>;
}

export function KnowledgeDirectory({ tree, selectedId, subjectName, onSelect }: {
  tree: KnowledgeBranch<KnowledgePracticePoint>[];
  selectedId: number | null;
  subjectName: string;
  onSelect: (id: number | null) => void;
}) {
  return <details className={styles.directory} open>
    <summary className={styles.directoryHeading}><span><ListTree size={17} aria-hidden="true" />知识点目录</span><ChevronDown size={16} aria-hidden="true" /></summary>
    <nav className={styles.directoryBody} aria-label="选择练习知识范围">
      <button type="button" className={styles.allScope} aria-pressed={selectedId == null} onClick={() => onSelect(null)}>
        <span>全部知识点</span><small>{subjectName}</small>
      </button>
      {tree.length ? <ul className={styles.tree}>{tree.map(branch => <DirectoryBranch key={branch.item.knowledge_point_id} branch={branch} selectedId={selectedId} onSelect={onSelect} />)}</ul>
        : <p className={styles.directoryEmpty}>本科目还没有知识点目录</p>}
      <p className={styles.directoryNote}>目录关联题量含子知识点；后端按知识点关系抽题，实际发题数以练习服务返回为准。</p>
    </nav>
  </details>;
}
