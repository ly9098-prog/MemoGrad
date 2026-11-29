"use client";

import { useCallback, useState } from "react";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  buildQuestionCopyText,
  type CopyableQuestion,
} from "@/lib/question-copy";

export function useQuestionCopy(
  question: CopyableQuestion | undefined,
  onMessage: (message: string) => void,
) {
  const [copyingQuestion, setCopyingQuestion] = useState(false);

  const copyQuestion = useCallback(async () => {
    if (!question || copyingQuestion) return;
    setCopyingQuestion(true);
    try {
      await copyTextToClipboard(buildQuestionCopyText(question));
      onMessage("题干和选项已复制。");
    } catch {
      onMessage("复制失败，请检查浏览器剪贴板权限后重试。");
    } finally {
      setCopyingQuestion(false);
    }
  }, [copyingQuestion, onMessage, question]);

  return { copyingQuestion, copyQuestion };
}
