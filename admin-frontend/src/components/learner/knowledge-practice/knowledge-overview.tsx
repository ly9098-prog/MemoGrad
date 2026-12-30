import { ArrowRight, CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { LearnerLinkButton } from "@/components/learner/ui/learner-ui";
import { PRACTICE_COUNT_STOPS } from "@/lib/learner/practice";
import type { KnowledgePracticeCounts } from "@/lib/learner/knowledge-practice";
import styles from "./knowledge-practice.module.css";

export function KnowledgeOverview({ counts, name, pointCount, count, onCount, href }: {
  counts: KnowledgePracticeCounts | null;
  name: string;
  pointCount: number;
  count: number;
  onCount: (count: number) => void;
  href: string | null;
}) {
  const answered = counts?.answered_count;
  const coverage = counts?.coverage_ratio == null ? null : counts.coverage_ratio * 100;
  return <aside className={styles.overview} aria-label="当前范围学习概览">
    <div className={styles.overviewTitle}><span>当前范围</span><CircleHelp size={16} aria-hidden="true" /></div>
    <h2>{name}</h2>
    <p className={styles.scopeMeta}>{pointCount} 个知识点{pointCount > 1 ? " · 含子知识点" : ""}</p>
    <div className={styles.total}><strong>{counts?.question_count ?? "—"}</strong><span>道目录关联题</span></div>
    <div className={styles.coverageLabel}><span>知识点可靠覆盖</span><strong>{coverage == null ? "—" : `${coverage.toFixed(1)}%`}</strong></div>
    <div className={styles.coverageTrack} role={coverage == null ? undefined : "progressbar"} aria-label="知识点可靠覆盖" aria-valuenow={coverage ?? undefined} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${coverage ?? 0}%` }} />
    </div>
    <dl className={styles.metrics}>
      <div><dt>答题记录</dt><dd>{answered ?? "—"}</dd></div>
      <div><dt>范围知识点</dt><dd>{pointCount}</dd></div>
      <div><dt>答对记录</dt><dd>{counts?.correct_count ?? "—"}</dd></div>
      <div><dt>答错记录</dt><dd>{counts?.wrong_count ?? "—"}</dd></div>
      <div><dt>近期错题记录</dt><dd>{counts?.recent_wrong_count ?? "—"}</dd></div>
    </dl>
    <div className={styles.launch}>
      <label className={styles.countLabel}><span>每组题量</span><Select value={String(count)} onChange={value => onCount(Number(value))} options={PRACTICE_COUNT_STOPS.map(value => ({ value: String(value), label: `${value} 题` }))} /></label>
      {href && counts?.question_count != null && counts.question_count > 0 ? <LearnerLinkButton href={href} prefetch={false}>开始练习<ArrowRight size={16} aria-hidden="true" /></LearnerLinkButton>
        : <Button disabled>{pointCount === 0 ? "暂无知识点" : !href ? "请选择具体知识点" : counts?.question_count === 0 ? "暂无目录关联题" : "练习范围暂不可用"}</Button>}
      <p>按当前知识点范围随机抽题，上限 {count} 题；实际发题数量以练习服务返回为准。</p>
    </div>
    <p className={styles.statNote}>题量是考纲目录关联统计，不代表练习服务本次题池的精确数量；多父知识点可能让实际抽题范围更大。可靠覆盖率沿用学习看板口径；答题记录按知识点累计，跨点可能重复。搜索和列表筛选不改变本范围。{answered == null ? " 本知识点范围的作答概览暂不可用。" : ""}</p>
  </aside>;
}
