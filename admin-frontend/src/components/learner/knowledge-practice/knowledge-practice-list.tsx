import { useState } from "react";
import { ArrowUpRight, BookOpen, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LearnerEmpty, LearnerLinkButton } from "@/components/learner/ui/learner-ui";
import { knowledgePracticeHref, type KnowledgePracticePoint } from "@/lib/learner/knowledge-practice";
import { outlineLabel } from "@/lib/knowledge-outline";
import styles from "./knowledge-practice.module.css";

export function KnowledgePracticeList({ points, count, returnTo, filtered, onReset }: {
  points: KnowledgePracticePoint[]; count: number; returnTo: string; filtered: boolean; onReset: () => void;
}) {
  const [limit, setLimit] = useState(20);
  if (!points.length) return <LearnerEmpty icon={filtered ? <SearchX size={20} /> : <BookOpen size={20} />}
    title={filtered ? "没有找到匹配的知识点" : "这里还没有知识点"}
    description={filtered ? "试试其他关键词，或清除列表筛选。" : "可以切换其他科目，稍后再来看看。"}
    action={filtered ? <Button variant="secondary" onClick={onReset}>清除筛选</Button> : undefined} />;
  return <>
    <ol className={styles.practiceList}>
      {points.slice(0, limit).map((point, index) => <li key={point.knowledge_point_id} className={styles.practiceRow}>
        <span className={styles.rowNumber}>{String(index + 1).padStart(2, "0")}</span>
        <div className={styles.rowContent}>
          <p className={styles.breadcrumb}>{point.outline_path?.slice(0, -1).join(" / ") || point.chapter_name || point.subject_name}</p>
          <h3>{outlineLabel(point)}</h3>
            <p className={styles.rowMeta}><span>{point.question_count == null ? "题量暂不可用" : `${point.question_count} 道题`}</span><span>{point.answered_count == null ? "知识点作答统计暂不可用" : `答题记录 ${point.answered_count}`}</span></p>
        </div>
        <div className={styles.rowAction}>
          {point.question_count == null ? <span className={styles.noQuestions}>题量暂不可用</span>
            : point.question_count === 0 ? <span className={styles.noQuestions}>暂未收录题目</span>
              : <LearnerLinkButton size="sm" variant="secondary" className={styles.practiceAction}
            href={knowledgePracticeHref(point.subject_id, point, count, returnTo)} prefetch={false}>
            练这一点<span className="sr-only">：{outlineLabel(point)}</span><ArrowUpRight size={15} aria-hidden="true" />
          </LearnerLinkButton>}
        </div>
      </li>)}
    </ol>
    {points.length > limit && <div className={styles.loadMore}><Button variant="ghost" onClick={() => setLimit(value => value + 20)}>再显示 {Math.min(20, points.length - limit)} 个知识点</Button></div>}
  </>;
}
