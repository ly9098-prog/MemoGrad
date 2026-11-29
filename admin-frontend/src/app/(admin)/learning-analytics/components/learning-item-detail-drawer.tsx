"use client";

import type { ReactNode } from "react";
import { QuestionCopyControl } from "@/components/questions/question-copy-control";
import { Drawer } from "@/components/ui/drawer";
import type { LearningQuestionSnapshot } from "@/lib/api/types";
import styles from "../learning-analytics.module.css";
import { LearningQuestion } from "./learning-question";

export type LearningDetailFact = {
  label: string;
  value: ReactNode;
};

export function LearningItemDetailDrawer({
  open,
  title,
  question,
  facts,
  onClose,
  onCopyMessage,
}: {
  open: boolean;
  title: string;
  question?: LearningQuestionSnapshot;
  facts: LearningDetailFact[];
  onClose: () => void;
  onCopyMessage: (message: string) => void;
}) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      ariaLabel={title}
      title={title}
      className="w-full max-w-[760px]"
    >
      {question ? (
        <div className="space-y-5">
          <div className="flex justify-end">
            <QuestionCopyControl
              question={question}
              onMessage={onCopyMessage}
            />
          </div>
          <LearningQuestion question={question} showAnswer={false} />
          <dl className={styles.detailFacts}>
            {facts.map((fact) => (
              <div key={fact.label} className={styles.detailFact}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </Drawer>
  );
}
