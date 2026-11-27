"use client";

import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { MathFormula } from "@/components/ui/math-formula";
import { resolveAssetUrl } from "@/lib/asset-url";
import {
  normalizeQuestionOptions,
  parseMultiBlankChoiceAnswer,
  resolveQuestionBlankOptionGroups,
  resolveQuestionOptions,
  updateMultiBlankChoiceAnswer,
  type NormalizedQuestionOption,
} from "@/lib/question-options";
import type { PracticeQuestion } from "@/lib/api/learner-types";
import {
  isMultiBlankQuestion,
  toggleMultipleChoice,
} from "@/lib/learner/practice";

function OptionImage({ imageUrl, optionKey }: { imageUrl: string; optionKey: string }) {
  const [failed, setFailed] = useState(false);
  const src = resolveAssetUrl(imageUrl);
  if (!src) {
    return (
      <span className="text-xs text-muted-foreground">
        （图片选项 {optionKey} 无法加载）
      </span>
    );
  }
  if (failed) {
    return (
      <span className="text-xs text-muted-foreground">
        （图片选项 {optionKey} 加载失败）
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- option images are legacy external assets
    <img
      src={src}
      alt={`选项 ${optionKey}`}
      className="max-h-36 max-w-full rounded-lg border border-border/60 object-contain"
      onError={() => setFailed(true)}
    />
  );
}

function OptionContent({ option }: { option: NormalizedQuestionOption }) {
  if (option.text) {
    return (
      <span className="min-w-0 whitespace-pre-wrap text-sm leading-6">
        <MathFormula text={option.text} />
      </span>
    );
  }
  if (option.imageUrl) {
    return <OptionImage imageUrl={option.imageUrl} optionKey={option.key} />;
  }
  return <span className="text-sm text-muted-foreground">—</span>;
}

function optionStateClass(active: boolean) {
  return active
    ? "border-primary/45 bg-accent text-accent-foreground shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
    : "border-border bg-card text-foreground hover:border-primary/25 hover:bg-secondary/50 disabled:cursor-not-allowed disabled:opacity-60";
}

export function PracticeQuestionInput({
  question,
  answer,
  onChange,
  disabled = false,
}: {
  question: PracticeQuestion;
  answer: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const questionType = question.question_type;
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (questionType === "fill_blank" || questionType === "subjective") {
    return (
      <label className="block">
        <span className="text-xs font-medium text-muted-foreground">
          {questionType === "fill_blank" ? "填写答案" : "作答"}
        </span>
        <textarea
          value={answer}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          rows={questionType === "subjective" ? 6 : 3}
          placeholder={
            questionType === "fill_blank"
              ? "输入填空答案；多个空可用分号分隔"
              : "输入你的回答"
          }
          className="mt-2 w-full resize-y rounded-xl border border-border bg-card px-3 py-2.5 text-sm leading-6 text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>
    );
  }

  if (isMultiBlankQuestion(question)) {
    const groups = resolveQuestionBlankOptionGroups(
      question as unknown as Record<string, unknown>,
    );
    if (groups.length > 0) {
      const parsed = new Map(
        parseMultiBlankChoiceAnswer(answer).map((item) => [
          item.blankId,
          item.optionKey,
        ]),
      );
      const isMulti = questionType === "multi_blank_multiple_choice";
      return (
        <div className="space-y-4">
          {groups.map((group) => {
            const current = parsed.get(group.id) ?? "";
            const selected = new Set(
              current
                .split(",")
                .map((item) => item.trim().toUpperCase())
                .filter(Boolean),
            );
            return (
              <fieldset key={group.id}>
                <legend className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span className="grid h-6 min-w-6 place-items-center rounded-md bg-accent px-1.5 text-[11px] font-bold text-accent-foreground">
                    {group.id}
                  </span>
                  该空选项{isMulti ? "（可多选）" : ""}
                </legend>
                <div className="grid gap-2">
                  {group.options.map((option) => {
                    const active = selected.has(option.key.toUpperCase());
                    return (
                      <button
                        key={`${group.id}-${option.key}`}
                        type="button"
                        aria-pressed={active}
                        disabled={disabled}
                        onClick={() =>
                          onChange(
                            updateMultiBlankChoiceAnswer(
                              answer,
                              groups.map((item) => item.id),
                              group.id,
                              option.key,
                              isMulti,
                            ),
                          )
                        }
                        className={`flex min-h-11 w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${optionStateClass(active)}`}
                      >
                        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md bg-secondary text-[10px] font-bold text-secondary-foreground">
                          {active ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            option.key
                          )}
                        </span>
                        <OptionContent option={option} />
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </div>
      );
    }
  }

  const rawOptions = resolveQuestionOptions(
    question as unknown as Record<string, unknown>,
  );
  const normalized = normalizeQuestionOptions(rawOptions);
  const options =
    questionType === "true_false" && normalized.length === 0
      ? [
          { key: "A", text: "正确" },
          { key: "B", text: "错误" },
        ]
      : normalized;

  if (options.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
        这道题暂无可选项，请直接填写答案。
      </p>
    );
  }

  const isMultiple = questionType === "multiple_choice";
  const selectedKeys = new Set(
    answer
      .split(",")
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean),
  );
  const selectedIndex = options.findIndex((option) =>
    selectedKeys.has(option.key.toUpperCase()),
  );
  const rovingIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const moveFocus = (index: number) => {
    const next = (index + options.length) % options.length;
    optionRefs.current[next]?.focus();
    if (!isMultiple) onChange(options[next].key);
  };

  return (
    <div
      role={isMultiple ? "group" : "radiogroup"}
      aria-label={isMultiple ? "多选题选项" : "单选题选项"}
      className="grid gap-2"
    >
      {options.map((option, index) => {
        const active = selectedKeys.has(option.key.toUpperCase());
        return (
          <button
            key={option.key}
            ref={(node) => {
              optionRefs.current[index] = node;
            }}
            type="button"
            role={isMultiple ? "checkbox" : "radio"}
            aria-checked={active}
            tabIndex={isMultiple || index === rovingIndex ? 0 : -1}
            disabled={disabled}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowRight") {
                event.preventDefault();
                moveFocus(index + 1);
              } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
                event.preventDefault();
                moveFocus(index - 1);
              }
            }}
            onClick={() => {
              if (isMultiple) {
                onChange(toggleMultipleChoice(answer, option.key));
              } else {
                onChange(option.key);
              }
            }}
            className={`flex min-h-11 w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${optionStateClass(active)}`}
          >
            <span
              className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md text-[10px] font-bold ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground"
              }`}
            >
              {active ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                option.key
              )}
            </span>
            <OptionContent option={option} />
          </button>
        );
      })}
    </div>
  );
}
