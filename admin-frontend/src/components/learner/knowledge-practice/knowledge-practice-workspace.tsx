"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, BookOpen, Search } from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { ApiError } from "@/lib/api/errors";
import { learnerGet } from "@/lib/learner/api";
import { buildKnowledgeTree } from "@/lib/knowledge-outline";
import {
  filterKnowledgePracticePoints, knowledgePracticeCount, knowledgePracticeHref,
  knowledgePracticeLocation, knowledgeScopeCounts, knowledgeScopeIds, mapKnowledgeMapCatalog,
  knowledgePracticeSubjects, resolveKnowledgePracticeSubject,
  type KnowledgeMapOverview, type KnowledgeMapSubjectResponse, type KnowledgePracticeSort,
} from "@/lib/learner/knowledge-practice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { LearnerEmpty } from "@/components/learner/ui/learner-ui";
import { KnowledgeDirectory } from "./knowledge-directory";
import { KnowledgeOverview } from "./knowledge-overview";
import { KnowledgePracticeList } from "./knowledge-practice-list";
import styles from "./knowledge-practice.module.css";

export function KnowledgePracticeLoading() {
  return <div role="status" className={styles.loading} aria-label="正在加载知识点练习">
    <BookOpen size={26} aria-hidden="true" /><p>正在整理知识点与练习进度…</p>
    <div className={styles.loadingLines} aria-hidden="true"><span /><span /><span /></div>
  </div>;
}

function LoadError({ onRetry, catalogMissing = false }: { onRetry: () => void; catalogMissing?: boolean }) {
  return <div role="alert" className={styles.error}>
    <h2>{catalogMissing ? "知识点目录已变化" : "知识点暂时没有加载成功"}</h2><p>{catalogMissing ? "当前科目目录可能已更新，请重新读取可用知识点。" : "请检查网络后重试，已有练习记录不会受影响。"}</p>
    <Button variant="secondary" onClick={onRetry}>重新加载</Button>
  </div>;
}

export function KnowledgePracticeWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const userId = useAuthStore(state => state.learnerUser?.id);
  const overview = useQuery({
    queryKey: ["learner", userId, "knowledge-map-overview"],
    queryFn: ({ signal }) => learnerGet<KnowledgeMapOverview>("/knowledge-map/overview", undefined, { signal }),
    enabled: userId != null, staleTime: 30_000,
  });
  const subjectOptions = useMemo(() => knowledgePracticeSubjects(overview.data), [overview.data]);
  const hasSubjectParam = params.has("subject_id");
  const requestedSubjectId = parsePositiveId(params.get("subject_id"));
  const subject = hasSubjectParam && requestedSubjectId == null
    ? null
    : resolveKnowledgePracticeSubject(subjectOptions, hasSubjectParam ? requestedSubjectId : null);
  const subjectId = subject?.subject_id;
  const catalog = useQuery({
    queryKey: ["learner", userId, "knowledge-practice", subjectId],
    queryFn: async ({ signal }) => {
      const response = await learnerGet<KnowledgeMapSubjectResponse>(`/knowledge-map/subjects/${subjectId}`, undefined, { signal });
      if (response.subject.subject_id !== subjectId) throw new Error("知识点目录返回了其他科目的数据");
      return mapKnowledgeMapCatalog(response);
    },
    enabled: userId != null && subjectId != null && overview.data?.scope_ready === true, staleTime: 30_000,
  });
  const items = useMemo(() => catalog.data?.items ?? [], [catalog.data]);
  const hasScopeParam = params.has("knowledge_point_id");
  const requestedScopeId = parsePositiveId(params.get("knowledge_point_id"));
  const scope = !hasScopeParam || requestedScopeId == null ? null : items.find(item => item.knowledge_point_id === requestedScopeId) ?? null;
  const scopeId = scope?.knowledge_point_id ?? null;
  const keyword = params.get("q") ?? "";
  useEffect(() => {
    const input = searchInputRef.current;
    if (input && input.value !== keyword) input.value = keyword;
  }, [keyword]);
  const sort: KnowledgePracticeSort = params.get("sort") === "questions" ? "questions" : "outline";
  const count = knowledgePracticeCount(params.get("count"));
  const onlyAvailable = params.get("available") === "1";
  const location = knowledgePracticeLocation({ subjectId, scopeId, keyword, sort, count, onlyAvailable });
  const update = (next: Partial<Parameters<typeof knowledgePracticeLocation>[0]>) => {
    router.replace(knowledgePracticeLocation({ subjectId, scopeId, keyword, sort, count, onlyAvailable, ...next }), { scroll: false });
  };
  const tree = useMemo(() => buildKnowledgeTree(items), [items]);
  const points = filterKnowledgePracticePoints(items, scopeId, keyword, onlyAvailable, sort);
  const counts = catalog.data ? knowledgeScopeCounts(catalog.data, scopeId) : null;
  const scopeCount = knowledgeScopeIds(items, scopeId).size;
  const name = scope?.name ?? subject?.subject_name ?? "当前科目";
  const filtered = Boolean(keyword.trim() || onlyAvailable);
  const loading = overview.isLoading || (subjectId != null && catalog.isLoading);
  const unavailable = !overview.isPending && overview.data?.scope_ready !== true;
  const failed = overview.isError || catalog.isError;
  const catalogMissing = catalog.error instanceof ApiError && catalog.error.status === 404;

  return <div className={styles.page} data-knowledge-practice>
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>MemoGrad · 专项训练</p><h1>按知识点练习</h1><p className={styles.intro}>沿着知识脉络，给每一次练习一个清晰的落点。</p></div>
      <div className={styles.headerLinks}><Link href="/practice"><ArrowLeft size={15} aria-hidden="true" />常规练习</Link><Link href="/knowledge-graph">知识图谱<ArrowUpRight size={15} aria-hidden="true" /></Link></div>
    </header>
    <section className={styles.subjectBar} aria-label="练习科目">
      <div><span className={styles.sectionLabel}>练习科目</span><Select value={String(subjectId ?? "")}
        onChange={value => update({ subjectId: Number(value), scopeId: null, keyword: "" })}
        options={subjectOptions.map(item => ({ value: String(item.subject_id), label: item.subject_name }))}
        placeholder="选择科目" disabled={overview.isLoading || subjectOptions.length === 0} className={styles.subjectSelect} /></div>
      <p>选一个知识点，专心练一组。</p>
    </section>
    {loading ? <KnowledgePracticeLoading /> : failed ? <LoadError catalogMissing={catalogMissing} onRetry={() => { void overview.refetch(); if (subjectId != null) void catalog.refetch(); }} />
      : unavailable ? <LearnerEmpty icon={<BookOpen />} title="当前知识点目录暂不可用" description="考纲目录尚未准备好，题量与练习范围暂时无法确认。" />
      : hasSubjectParam && (requestedSubjectId == null || !subject)
        ? <LearnerEmpty icon={<BookOpen />} title="指定科目不可用" description="练习链接中的科目无效或已不可用，请返回当前可练习的科目。" action={<Button variant="secondary" onClick={() => update({ subjectId: subjectOptions[0]?.subject_id, scopeId: null })}>返回可用科目</Button>} />
      : !subject ? <LearnerEmpty icon={<BookOpen />} title="当前没有可用的练习科目" description="科目与题目准备好后，会在这里展示。" />
      : hasScopeParam && (requestedScopeId == null || !scope)
        ? <LearnerEmpty icon={<BookOpen />} title="指定知识点不可用" description="该知识点不属于当前科目或已不可用，练习范围没有自动扩大。" action={<Button variant="secondary" onClick={() => update({ scopeId: null })}>查看全部知识点</Button>} />
      : <div className={styles.workspace}>
        <KnowledgeDirectory tree={tree} selectedId={scopeId} subjectName={subject.subject_name} onSelect={id => update({ scopeId: id, keyword: "" })} />
        <section className={styles.content} aria-labelledby="knowledge-list-title">
          <div className={styles.listHeading}><div><span className={styles.sectionLabel}>练习清单</span><h2 id="knowledge-list-title">{scope ? scope.name : "从这里，逐点突破"}</h2></div><span className={styles.resultCount}>{points.length} 个知识点</span></div>
          <form className={styles.search} role="search" onSubmit={event => { event.preventDefault(); update({ keyword: String(new FormData(event.currentTarget).get("q") ?? "") }); }}>
            <Search size={17} aria-hidden="true" /><Input ref={searchInputRef} name="q" defaultValue={keyword} placeholder="搜索知识点或路径" aria-label="搜索当前范围的知识点或路径" variant="ghost" />
            <Button variant="ghost" size="sm" type="submit">搜索</Button>
          </form>
          <div className={styles.filters}><label className={styles.availability}><input type="checkbox" checked={onlyAvailable} onChange={event => update({ onlyAvailable: event.target.checked })} />只看有题知识点</label>
            <Select value={sort} onChange={value => update({ sort: value === "questions" ? "questions" : "outline" })} options={[{ value: "outline", label: "按目录顺序" }, { value: "questions", label: "题量由多到少" }]} />
          </div>
          {filtered && <div className={styles.filterNote}><span>{keyword.trim() ? `关键词「${keyword.trim()}」` : "仅显示有题知识点"} · 当前目录范围内搜索</span><Button size="sm" variant="ghost" onClick={() => update({ keyword: "", onlyAvailable: false })}>清除筛选</Button></div>}
          <KnowledgePracticeList key={`${subjectId}:${scopeId}:${keyword}:${onlyAvailable}:${sort}`} points={points} count={count} returnTo={location} filtered={filtered} onReset={() => update({ keyword: "", onlyAvailable: false })} />
        </section>
        <KnowledgeOverview counts={counts} name={name} pointCount={scopeCount} count={count} onCount={value => update({ count: value })}
          href={subjectId != null && scope != null && scopeCount > 0 ? knowledgePracticeHref(subjectId, scope, count, location) : null} />
      </div>}
  </div>;
}

function parsePositiveId(value: string | null): number | null {
  if (value == null || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}
