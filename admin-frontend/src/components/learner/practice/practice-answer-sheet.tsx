"use client";

import { Flag } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { isQuestionAnswered, type PracticeSession } from "@/lib/learner/practice";

export function PracticeQuestionGrid({
  session,
  activeQuestionId,
  onJump,
  className,
}: {
  session: PracticeSession;
  activeQuestionId: number | null;
  onJump: (questionId: number) => void;
  className?: string;
}) {
  return (
    <div className={`grid grid-cols-5 gap-2 sm:grid-cols-6 ${className ?? ""}`}>
      {session.questions.map((question, index) => {
        const answered = isQuestionAnswered(
          question,
          session.answers[String(question.id)],
        );
        const marked = Boolean(session.marked[String(question.id)]);
        const current = activeQuestionId === question.id;
        return (
          <button
            key={question.id}
            type="button"
            aria-current={current ? "true" : undefined}
            aria-label={`跳到第 ${index + 1} 题${answered ? "，已答" : "，未答"}${
              marked ? "，已标记" : ""
            }`}
            onClick={() => onJump(question.id)}
            className={`relative grid min-h-11 place-items-center rounded-lg border text-[13px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              current
                ? "border-primary bg-primary text-primary-foreground"
                : answered
                  ? "border-primary/35 bg-accent text-accent-foreground"
                  : "border-border/70 bg-card text-muted-foreground hover:bg-secondary/60"
            }`}
          >
            {index + 1}
            {marked ? (
              <Flag
                className="absolute right-1 top-1 h-2.5 w-2.5 text-warning"
                aria-hidden="true"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function AnswerSheetLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm bg-primary" aria-hidden="true" />
        当前题
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm bg-accent" aria-hidden="true" />
        已答
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          className="h-2.5 w-2.5 rounded-sm border border-border bg-card"
          aria-hidden="true"
        />
        未答
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Flag className="h-3 w-3 text-warning" aria-hidden="true" />
        已标记
      </span>
    </div>
  );
}

export function AnswerSheet({
  open,
  onClose,
  session,
  activeQuestionId,
  onJump,
}: {
  open: boolean;
  onClose: () => void;
  session: PracticeSession;
  activeQuestionId: number | null;
  onJump: (questionId: number) => void;
}) {
  return (
    <Drawer open={open} onClose={onClose} title="答题卡" ariaLabel="答题卡">
      <div className="space-y-4">
        <AnswerSheetLegend />
        <PracticeQuestionGrid
          session={session}
          activeQuestionId={activeQuestionId}
          onJump={(questionId) => {
            onJump(questionId);
            onClose();
          }}
        />
      </div>
    </Drawer>
  );
}
