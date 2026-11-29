"use client";

import type { CopyableQuestion } from "@/lib/question-copy";
import { QuestionCopyButton } from "./question-copy-button";
import { useQuestionCopy } from "./use-question-copy";

export function QuestionCopyControl({
  question,
  onMessage,
  className,
}: {
  question: CopyableQuestion | undefined;
  onMessage: (message: string) => void;
  className?: string;
}) {
  const { copyingQuestion, copyQuestion } = useQuestionCopy(question, onMessage);
  const unavailable = question?.available === false;
  return (
    <span
      className={className}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <QuestionCopyButton
        disabled={!question || unavailable || copyingQuestion}
        busy={copyingQuestion}
        onCopy={() => void copyQuestion()}
      />
    </span>
  );
}
