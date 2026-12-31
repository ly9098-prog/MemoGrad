"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { KnowledgeSearchScheduler } from "@/lib/learner/knowledge-practice-search";
import styles from "./knowledge-practice.module.css";

export function KnowledgeSearch({
  value,
  onCommit,
  resetKey,
}: {
  value: string;
  onCommit: (value: string) => void;
  resetKey?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const lastCommittedRef = useRef(value);
  const valueRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  const schedulerRef = useRef<KnowledgeSearchScheduler | null>(null);

  useEffect(() => {
    onCommitRef.current = onCommit;
  }, [onCommit]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    const scheduler = new KnowledgeSearchScheduler((next) => {
      lastCommittedRef.current = next;
      onCommitRef.current(next);
    });
    scheduler.reset(valueRef.current);
    schedulerRef.current = scheduler;
    return () => {
      scheduler.dispose();
      schedulerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scheduler = schedulerRef.current;
    if (!scheduler || scheduler.isComposing) return;
    if (value === lastCommittedRef.current) return;
    scheduler.reset(value);
    lastCommittedRef.current = value;
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    const next = valueRef.current;
    schedulerRef.current?.reset(next);
    draftRef.current = next;
    setDraft(next);
  }, [resetKey]);

  function updateDraft(next: string) {
    draftRef.current = next;
    setDraft(next);
  }

  function clearSearch() {
    draftRef.current = "";
    setDraft("");
    lastCommittedRef.current = "";
    schedulerRef.current?.clear();
    inputRef.current?.focus();
  }

  return <div className={styles.search} role="search">
    <Search size={17} aria-hidden="true" />
    <Input
      ref={inputRef}
      type="search"
      enterKeyHint="search"
      autoComplete="off"
      spellCheck={false}
      name="q"
      value={draft}
      placeholder="搜索知识点或路径"
      aria-label="搜索当前范围的知识点或路径"
      variant="ghost"
      onChange={(event) => {
        const next = event.currentTarget.value;
        const nativeEvent = event.nativeEvent as Event & { isComposing?: boolean };
        updateDraft(next);
        schedulerRef.current?.change(next, Boolean(nativeEvent.isComposing));
      }}
      onCompositionStart={(event) => {
        schedulerRef.current?.beginComposition(event.currentTarget.value);
      }}
      onCompositionEnd={(event) => {
        const next = event.currentTarget.value;
        updateDraft(next);
        schedulerRef.current?.endComposition(next);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          schedulerRef.current?.flush(draftRef.current);
        } else if (event.key === "Escape" && draftRef.current) {
          event.preventDefault();
          clearSearch();
        }
      }}
    />
    {draft ? <button
      type="button"
      className={styles.searchClear}
      aria-label="清空搜索"
      onMouseDown={(event) => event.preventDefault()}
      onClick={clearSearch}
    >
      <X size={14} aria-hidden="true" />
    </button> : null}
  </div>;
}
