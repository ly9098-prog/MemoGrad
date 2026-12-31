"use client";

import { useState } from "react";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import type { WrongQuestionFilters } from "@/lib/api/learner-types";
import {
  WRONG_QUESTION_ERROR_TYPES,
  countActiveFilters,
} from "@/lib/learner/mistakes";
import { Button } from "@/components/ui/button";
import { CustomSelect, type SelectOption } from "@/components/ui/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/lib/use-debounced-value";

export function MistakesFilters({
  filters,
  subjects,
  disabled = false,
  onChange,
  onReset,
}: {
  filters: WrongQuestionFilters;
  subjects: SelectOption[];
  disabled?: boolean;
  onChange: (next: WrongQuestionFilters) => void;
  onReset: () => void;
}) {
  const activeCount = countActiveFilters(filters);
  const committedTopic = filters.topic ?? "";
  const [topicDraftState, setTopicDraftState] = useState({
    committed: committedTopic,
    value: committedTopic,
  });
  const topicDraft =
    topicDraftState.committed === committedTopic
      ? topicDraftState.value
      : committedTopic;
  const setTopicDraft = (value: string) => {
    setTopicDraftState({ committed: committedTopic, value });
  };
  const keyword = filters.keyword ?? "";
  const [searchDraft, setSearchDraft] = useState({ value: keyword, committed: keyword });
  const [composing, setComposing] = useState(false);

  if (searchDraft.committed !== keyword) {
    setSearchDraft({ value: keyword, committed: keyword });
  }

  const commitSearch = (value: string) => {
    const nextKeyword = value.trim();
    if (disabled || composing || nextKeyword === keyword) return;
    onChange({ ...filters, keyword: nextKeyword || undefined });
  };

  useDebouncedValue(
    disabled || composing ? keyword : searchDraft.value,
    300,
    commitSearch,
  );

  const commitTopic = () => {
    const next = topicDraft.trim();
    if ((filters.topic ?? "") === next) return;
    onChange({ ...filters, topic: next || undefined });
  };

  return (
    <fieldset
      disabled={disabled}
      aria-busy={disabled || undefined}
      className={`m-0 min-w-0 border-x-0 border-t-0 border-b border-border/60 px-5 py-4 transition-opacity sm:px-6 ${
        disabled ? "opacity-65" : ""
      }`}
    >
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-baseline gap-2 text-[13px] font-semibold text-foreground">
            筛选
            {activeCount > 0 ? (
              <span className="text-[11px] font-normal tabular-nums text-primary">{activeCount} 项生效</span>
            ) : (
              <span className="text-[11px] font-normal text-muted-foreground">搜索题干，或按科目、错因与知识点筛选</span>
            )}
          </h2>
        </div>
        {activeCount > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="whitespace-nowrap"
            onClick={() => {
              setSearchDraft({ value: "", committed: keyword });
              onReset();
            }}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            重置
          </Button>
        ) : (
          <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground/70" aria-hidden="true" />
        )}
      </div>
      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          aria-label="搜索错题题干"
          value={searchDraft.value}
          onChange={(event) => setSearchDraft({ value: event.target.value, committed: keyword })}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={(event) => {
            setSearchDraft({ value: event.currentTarget.value, committed: keyword });
            setComposing(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              commitSearch(searchDraft.value);
            }
          }}
          placeholder="搜索错题题干关键词"
          maxLength={200}
          autoComplete="off"
          enterKeyHint="search"
          className="h-10 pl-10 pr-10"
        />
        {searchDraft.value && (
          <button
            type="button"
            aria-label="清空错题搜索"
            onClick={() => {
              setSearchDraft({ value: "", committed: keyword });
              onChange({ ...filters, keyword: undefined });
            }}
            className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-[1.1fr_1fr_1.2fr]">
        <label className="block text-[11px] text-muted-foreground">
          科目
          <CustomSelect
            className="mt-1.5 h-10"
            searchable
            clearable={false}
            searchPlaceholder="搜索有错题的科目"
            menuClassName="max-h-[min(360px,60dvh)]"
            value={filters.subject_id != null ? String(filters.subject_id) : ""}
            onChange={(value) => {
              const next = Number(value);
              onChange({
                ...filters,
                subject_id: Number.isInteger(next) && next > 0 ? next : undefined,
              });
            }}
            placeholder="全部科目"
            aria-label="筛选科目"
            options={[
              { value: "", label: "全部科目" },
              ...subjects,
            ]}
          />
        </label>

        <div className="min-w-0 text-[11px] text-muted-foreground">
          <label htmlFor="mistakes-topic-filter" className="block">
            知识点
          </label>
          <div className="relative mt-1.5">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="mistakes-topic-filter"
              type="text"
              value={topicDraft}
              onChange={(event) => setTopicDraft(event.target.value)}
              onBlur={commitTopic}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              placeholder="输入后回车筛选"
              autoComplete="off"
              enterKeyHint="search"
              inputMode="search"
              className="h-10 pl-9 pr-9"
            />
            {topicDraft ? (
              <button
                type="button"
                aria-label="清除知识点筛选"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setTopicDraft("");
                  onChange({ ...filters, topic: undefined });
                }}
                className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="min-w-0 text-[11px] text-muted-foreground md:col-span-2 xl:col-span-1">
          <span className="block">加入日期</span>
          <DateRangePicker
            className="mt-1.5 w-full sm:w-full"
            dateLabel="错题加入日期"
            from={filters.date_from ?? ""}
            to={filters.date_to ?? ""}
            placeholder="全部日期"
            onChange={(range) =>
              onChange({
                ...filters,
                date_from: range.from || undefined,
                date_to: range.to || undefined,
              })
            }
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] text-muted-foreground">错因</span>
        <button
          type="button"
          aria-pressed={!filters.error_type}
          onClick={() => onChange({ ...filters, error_type: undefined })}
          className={`inline-flex min-h-7 items-center rounded-full border px-2.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            !filters.error_type
              ? "border-primary/40 bg-accent text-accent-foreground"
              : "border-border/70 bg-card text-muted-foreground hover:text-foreground"
          }`}
        >
          全部
        </button>
        {WRONG_QUESTION_ERROR_TYPES.map((item) => {
          const active = filters.error_type === item.value;
          return (
            <button
              key={item.value}
              type="button"
              aria-pressed={active}
              onClick={() =>
                onChange({
                  ...filters,
                  error_type: active ? undefined : item.value,
                })
              }
              className={`inline-flex min-h-7 items-center rounded-full border px-2.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? "border-primary/40 bg-accent text-accent-foreground"
                  : "border-border/70 bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
