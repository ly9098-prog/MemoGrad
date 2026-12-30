import type { PracticeQuestionsResponse } from "@/lib/api/learner-types";
import { learnerGet } from "./api";
import { EmptyPracticeBatchError, PRACTICE_MAX_QUESTIONS, type PracticeSetupConfig } from "./practice";

export class ChapterPracticeError extends Error {}

type ChapterRecommendation = {
  knowledge_point_id?: number;
  route_params?: { count?: number; include_descendants?: number | boolean };
};

type ChapterDiagnosis = {
  subject_id?: number;
  primary_recommendation?: ChapterRecommendation;
  recommendations?: ChapterRecommendation[];
};

/** Resolve diagnosis and batch together so manual and deep-link starts agree. */
export async function requestPracticeBatch(config: PracticeSetupConfig, signal: AbortSignal) {
  let effective = config;
  const chapterMode = config.mode === "sequential" && !config.questionIds?.length;
  if (chapterMode) {
    const diagnosis = await learnerGet<ChapterDiagnosis>(
      "/study-hub/knowledge-diagnosis",
      { subject_id: config.subjectId, days: 30 },
      { signal },
    );
    signal.throwIfAborted();
    const primary = diagnosis.primary_recommendation ?? diagnosis.recommendations?.[0];
    if (diagnosis.subject_id !== config.subjectId) throw new ChapterPracticeError("章节推荐学科不匹配，请重试");
    if (!primary) throw new ChapterPracticeError("当前学科暂无可推荐章节，请选择其他学科或练习模式");
    const count = Number(primary.route_params?.count);
    const knowledgePointId = Number(primary.knowledge_point_id);
    if (!Number.isSafeInteger(count) || count < 1 || count > PRACTICE_MAX_QUESTIONS ||
        !Number.isSafeInteger(knowledgePointId) || knowledgePointId <= 0) {
      throw new ChapterPracticeError("章节推荐暂不可用，请重试");
    }
    effective = {
      ...config, mode: "random", count, knowledgePointId,
      includeDescendants: primary.route_params?.include_descendants === true ||
        primary.route_params?.include_descendants === 1,
    };
  }
  signal.throwIfAborted();
  const response = await learnerGet<PracticeQuestionsResponse>(
    "/practice/questions",
    {
      subject_id: effective.subjectId, count: effective.count,
      mode: effective.questionIds?.length ? "random" : effective.mode,
      knowledge_point_id: effective.knowledgePointId,
      include_descendants: effective.knowledgePointId != null ? (effective.includeDescendants ? 1 : 0) : undefined,
      question_ids: effective.questionIds?.length ? effective.questionIds.join(",") : undefined,
      ...(chapterMode ? { exclude_answered: false, use_leitner: true } : {}),
    },
    { signal },
  );
  signal.throwIfAborted();
  // Fail before the workspace treats the launch as successful and clears its URL.
  if (response.questions.length === 0) {
    throw new EmptyPracticeBatchError(Boolean(response.sequential_progress?.cycle_completed));
  }
  if (chapterMode) {
    const scope = response.knowledge_scope;
    if (!scope || scope.root_knowledge_point_id !== effective.knowledgePointId ||
        scope.include_descendants !== effective.includeDescendants) {
      throw new ChapterPracticeError("章节题目范围不匹配，请重试");
    }
  }
  return { response, config: effective };
}
