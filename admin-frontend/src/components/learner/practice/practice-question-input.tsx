"use client";

import { useRef, useState } from "react";
import styles from "./practice-session.module.css";
import { MathFormula } from "@/components/ui/math-formula";
import { Textarea } from "@/components/ui/textarea";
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
      <span className="min-w-0 overflow-x-auto whitespace-pre-wrap text-[15px] leading-7">
        <MathFormula text={option.text} />
      </span>
    );
  }
  if (option.imageUrl) {
    return <OptionImage imageUrl={option.imageUrl} optionKey={option.key} />;
  }
  return <span className="text-sm text-muted-foreground">—</span>;
}

export function practiceOptions(question: PracticeQuestion): NormalizedQuestionOption[] {
  const normalized = normalizeQuestionOptions(resolveQuestionOptions(question));
  if (question.question_type === "true_false" && !normalized.length) {
    return [{ key: "A", text: "正确" }, { key: "B", text: "错误" }];
  }
  return normalized;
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
        <Textarea
          value={answer}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          rows={questionType === "subjective" ? 6 : 3}
          placeholder={
            questionType === "fill_blank"
              ? "输入填空答案；多个空可用分号分隔"
              : "输入你的回答"
          }
          className="mt-2"
        />
      </label>
    );
  }

  if (isMultiBlankQuestion(question)) {
    const groups = resolveQuestionBlankOptionGroups(question);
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
                <div className="grid gap-1">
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
                        className={styles.option}
                      >
                        <span className={styles.letter}>{option.key}</span>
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

  const options = practiceOptions(question);

  if (options.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
        这道题暂无可选项。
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
      className="grid gap-1"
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
            className={styles.option}
          >
            <span className={styles.letter}>{option.key}</span>
            <OptionContent option={option} />
          </button>
        );
      })}
    </div>
  );
}
