"use client";

import { useCallback, useState } from "react";
import type { QuestionVersionSelection } from "@/components/questions/question-version-picker";
import { useQuestionVersion, useQuestionVersions } from "./use-question-queries";

type QuestionVersionHistoryState = {
  questionId: number | null;
  baseVersion: QuestionVersionSelection;
  compareVersion: QuestionVersionSelection | null;
  versionHistoryOpen: boolean;
};

export function useQuestionVersionHistory(
  questionId: number | null,
  enabled = true,
) {
  const [state, setState] = useState<QuestionVersionHistoryState>(() => ({
    questionId,
    baseVersion: "current",
    compareVersion: null,
    versionHistoryOpen: false,
  }));

  const isCurrentQuestion = state.questionId === questionId;
  const baseVersion = isCurrentQuestion ? state.baseVersion : "current";
  const compareVersion = isCurrentQuestion ? state.compareVersion : null;
  const versionHistoryOpen = isCurrentQuestion
    ? state.versionHistoryOpen
    : false;

  const effectiveQuestionId = enabled ? questionId : null;
  const versions = useQuestionVersions(effectiveQuestionId);
  const latestHistoricalVersion = versions.data?.items?.[0]?.version;
  const effectiveCompareVersion =
    compareVersion ??
    (versionHistoryOpen && latestHistoricalVersion !== undefined
      ? latestHistoricalVersion
      : null);
  const baseVersionDetail = useQuestionVersion(effectiveQuestionId, baseVersion);
  const compareVersionDetail = useQuestionVersion(
    effectiveQuestionId,
    effectiveCompareVersion,
  );

  const updateState = useCallback(
    (
      patch: Partial<
        Pick<
          QuestionVersionHistoryState,
          "baseVersion" | "compareVersion" | "versionHistoryOpen"
        >
      >,
    ) => {
      setState((current) => ({
        ...(current.questionId === questionId
          ? current
          : {
              questionId,
              baseVersion: "current" as QuestionVersionSelection,
              compareVersion: null,
              versionHistoryOpen: false,
            }),
        ...patch,
        questionId,
      }));
    },
    [questionId],
  );

  const setBaseVersion = useCallback(
    (value: QuestionVersionSelection) => updateState({ baseVersion: value }),
    [updateState],
  );

  const setCompareVersion = useCallback(
    (value: QuestionVersionSelection | null) =>
      updateState({ compareVersion: value }),
    [updateState],
  );

  const toggleVersionHistory = useCallback(() => {
    updateState({ versionHistoryOpen: !versionHistoryOpen });
  }, [updateState, versionHistoryOpen]);

  const swapVersions = useCallback(() => {
    if (effectiveCompareVersion === null) return;
    updateState({
      baseVersion: effectiveCompareVersion,
      compareVersion: baseVersion,
    });
  }, [baseVersion, effectiveCompareVersion, updateState]);

  return {
    versions,
    baseVersionDetail,
    compareVersionDetail,
    baseVersion,
    compareVersion: effectiveCompareVersion,
    versionHistoryOpen,
    setBaseVersion,
    setCompareVersion,
    toggleVersionHistory,
    swapVersions,
  };
}
