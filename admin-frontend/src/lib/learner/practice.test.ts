import { describe, expect, it } from "vitest";
import type {
  PracticeBatchSubmitResponse,
  PracticeQuestion,
  PracticeQuestionsResponse,
} from "@/lib/api/learner-types";
import {
  buildPracticeHref,
  buildResultRows,
  buildResultState,
  buildSubmitPayload,
  clearPracticeDraft,
  computeAccuracy,
  createPracticeSession,
  EmptyPracticeBatchError,
  formatDuration,
  initialPracticeState,
  isQuestionAnswered,
  loadPracticeDraft,
  normalizePracticeCount,
  parsePracticeLaunchParams,
  PRACTICE_DRAFT_MAX_AGE_MS,
  practiceModeLabel,
  practiceChoiceKeys,
  practiceReducer,
  resolvePracticeSetup,
  safeReturnTo,
  savePracticeDraft,
  serializeMultipleChoice,
  shouldOfferPracticeResume,
  toggleMultipleChoice,
  estimatePracticeMinutes,
  type PracticeState,
} from "./practice";

function question(overrides: Partial<PracticeQuestion> = {}): PracticeQuestion {
  return {
    id: 1,
    question_version_id: 11,
    question_version: 1,
    subject_id: 2,
    subject_code: "ds",
    subject_name: "数据结构",
    question_type: "single_choice",
    content: { stem: "题干" },
    options: { A: "选项 A", B: "选项 B" },
    knowledge_points: [],
    difficulty: 3,
    image_url: [],
    ...overrides,
  };
}

function response(questions: PracticeQuestion[]): PracticeQuestionsResponse {
  return {
    questions,
    total: questions.length,
    mode: "random",
    trace_id: "trace-1",
    request_id: "rec-1",
    sequential_progress: null,
    knowledge_scope: null,
    batch_token: "batch-token-1234567890",
    submission_request_id: "sub-1",
  };
}

const CONFIG = {
  subjectId: 2,
  subjectName: "数据结构",
  mode: "random" as const,
  count: 2,
};

describe("practice helpers", () => {
  it("normalizes review choice keys with the practice grader's accepted formats", () => {
    expect([...practiceChoiceKeys("AC", "multiple_choice")]).toEqual(["A", "C"]);
    expect([...practiceChoiceKeys("A；C", "multiple_choice")]).toEqual(["A", "C"]);
    expect([...practiceChoiceKeys("错误", "true_false")]).toEqual(["B"]);
    expect([...practiceChoiceKeys("true", "true_false")]).toEqual(["A"]);
  });

  it("serializes multiple choice answers in stable order", () => {
    expect(serializeMultipleChoice(["b", "A", "B", "a"])).toBe("A,B");
    expect(toggleMultipleChoice("A,B", "B")).toBe("A");
    expect(toggleMultipleChoice("A", "B")).toBe("A,B");
  });

  it("treats every multi-blank group as required", () => {
    const q = question({
      question_type: "multi_blank_choice",
      content: {
        stem: "（①）和（②）",
        blank_option_groups: [
          { id: "①", options: [{ key: "A", text: "a" }, { key: "B", text: "b" }] },
          { id: "②", options: [{ key: "A", text: "a" }, { key: "B", text: "b" }] },
        ],
      },
    });
    expect(isQuestionAnswered(q, "①:A")).toBe(false);
    expect(isQuestionAnswered(q, "①:A;②:B")).toBe(true);
  });

  it("builds a submit payload with skipped questions and background time", () => {
    const questions = [question({ id: 1 }), question({ id: 2 })];
    const session = createPracticeSession(response(questions), CONFIG, 1_000);
    session.answers = { "1": "A", "2": "B" };
    session.usedTime = { "1": 4 };

    const payload = buildSubmitPayload(session, 11_000, { "2": 3 });
    expect(payload.answers).toEqual([
      {
        question_id: 1,
        user_answer: "A",
        used_time: 4,
        request_id: "rec-1",
      },
      {
        question_id: 2,
        user_answer: "B",
        used_time: 3,
        request_id: "rec-1",
      },
    ]);
    expect(payload.skipped_question_ids).toEqual([]);
    expect(payload.session).toMatchObject({
      request_id: "sub-1",
      subject_id: 2,
      mode: "random",
      duration_sec: 10,
      question_count: 2,
      answered_count: 2,
      status: "completed",
    });
  });

  it("keeps per-question timings inside the backend duration contract", () => {
    const questions = [question({ id: 1 }), question({ id: 2 })];
    const session = createPracticeSession(response(questions), CONFIG, 1_000);
    session.answers = { "1": "A", "2": "B" };
    session.usedTime = { "1": 10, "2": 10 };

    const payload = buildSubmitPayload(session, 11_000);
    const usedTimeTotal = payload.answers.reduce(
      (sum, answer) => sum + answer.used_time,
      0,
    );

    expect(payload.session.duration_sec).toBeLessThanOrEqual(10 + 2);
    expect(usedTimeTotal).toBeLessThanOrEqual(
      payload.session.duration_sec + 5,
    );
    expect(
      payload.answers.every(
        (answer) => answer.used_time <= payload.session.duration_sec + 5,
      ),
    ).toBe(true);
  });

  it("uses the submission id for session and the recommendation id for answers", () => {
    const session = createPracticeSession(
      response([question({ id: 1 })]),
      CONFIG,
      0,
    );
    expect(session.requestId).toBe("sub-1");
    expect(session.recommendationRequestId).toBe("rec-1");

    const nullRecommendation = createPracticeSession(
      { ...response([question({ id: 1 })]), request_id: null },
      CONFIG,
      0,
    );
    expect(nullRecommendation.recommendationRequestId).toBeNull();
    expect(
      buildSubmitPayload(
        { ...nullRecommendation, answers: { "1": "A" } },
        1_000,
      ).answers[0].request_id,
    ).toBeNull();
  });

  it("rejects a batch without a token", () => {
    expect(() =>
      createPracticeSession(
        { ...response([question({ id: 1 })]), batch_token: null },
        CONFIG,
        0,
      ),
    ).toThrow("提交凭证");
  });

  it("distinguishes an empty batch and a completed sequential cycle", () => {
    expect(() => createPracticeSession(response([]), CONFIG, 0)).toThrow(
      EmptyPracticeBatchError,
    );
    try {
      createPracticeSession(
        {
          ...response([]),
          sequential_progress: {
            subject_id: 2,
            total_questions: 10,
            completed_questions: 10,
            remaining_questions: 0,
            cycle_completed: true,
            next_question_id: null,
          },
        },
        { ...CONFIG, mode: "sequential" },
        0,
      );
    } catch (error) {
      expect(error).toBeInstanceOf(EmptyPracticeBatchError);
      expect((error as Error).message).toContain("重新开始一轮");
    }
  });

  it("moves through loading, answering and result phases", () => {
    const questions = [question({ id: 1 }), question({ id: 2 })];
    let state = practiceReducer(initialPracticeState, {
      type: "START_LOADING",
      config: CONFIG,
    });
    expect(state.phase).toBe("loading");

    state = practiceReducer(state, {
      type: "LOADED",
      response: response(questions),
      config: CONFIG,
      startedAtMs: 1_000,
    });
    expect(state.phase).toBe("answering");
    expect(state.session?.questions).toHaveLength(2);

    state = practiceReducer(state, {
      type: "ANSWER",
      questionId: 1,
      value: "A",
    });
    state = practiceReducer(state, {
      type: "ADD_USED_TIME",
      questionId: 1,
      seconds: 8,
    });
    state = practiceReducer(state, {
      type: "ADD_USED_TIME",
      questionId: 1,
      seconds: 5,
    });
    expect(state.session?.usedTime["1"]).toBe(13);
    state = practiceReducer(state, {
      type: "ADD_BACKGROUND_MS",
      ms: 5_000,
    });
    expect(buildSubmitPayload(state.session!, 30_000).session.duration_sec).toBe(24);
    expect(state.session?.answers["1"]).toBe("A");

    const submit: PracticeBatchSubmitResponse = {
      results: [
        {
          question_id: 1,
          is_correct: true,
          correct_answer: "A",
          status: "correct",
          analysis: null,
          knowledge_points: [],
          is_wrong_added: false,
          wrong_question_id: null,
          error_diagnosis: null,
        },
      ],
      total_correct: 1,
      total_wrong: 0,
      total_skipped: 1,
      trace_id: "trace-1",
      knowledge_session: null,
    };
    state = practiceReducer(state, {
      type: "SUBMIT_SUCCESS",
      response: submit,
      finishedAtMs: 30_000,
    });
    expect(state.phase).toBe("result");
    expect(state.result?.durationSec).toBe(24);

    const rows = buildResultRows(state.result!);
    expect(rows.map((row) => row.status)).toEqual(["correct", "skipped"]);
  });

  it("computes accuracy and duration safely", () => {
    expect(computeAccuracy(1, 4)).toBe(25);
    expect(computeAccuracy(1, 0)).toBe(0);
    expect(formatDuration(65)).toBe("1 分 5 秒");
    expect(formatDuration(3_665)).toBe("1 小时 1 分");
  });

  it("parses deep links and builds practice hrefs", () => {
    const params = parsePracticeLaunchParams(
      new URLSearchParams(
        "subject_id=2&mode=smart&count=999&knowledge_point_id=9&knowledge_point_name=%E4%BA%8C%E5%8F%89%E6%A0%91&include_descendants=1&question_ids=3,4,4&autostart=1",
      ),
    );
    expect(params).toMatchObject({
      subjectId: 2,
      mode: "smart",
      count: 50,
      knowledgePointId: 9,
      knowledgePointName: "二叉树",
      includeDescendants: true,
      questionIds: [3, 4],
      autostart: true,
    });
    expect(
      buildPracticeHref({
        subjectId: 2,
        mode: "random",
        knowledgePointId: 9,
        knowledgePointName: "二叉树",
        questionIds: [3, 4],
        autostart: true,
      }),
    ).toBe(
      "/practice?subject_id=2&mode=random&knowledge_point_id=9&knowledge_point_name=%E4%BA%8C%E5%8F%89%E6%A0%91&question_ids=3%2C4&autostart=1",
    );
    expect(safeReturnTo("/mistakes")).toBe("/mistakes");
    expect(safeReturnTo("//evil.example")).toBeNull();
    expect(safeReturnTo("https://evil.example")).toBeNull();
    expect(safeReturnTo("/\t/evil.example")).toBeNull();
    expect(safeReturnTo("/\n/evil.example")).toBeNull();
    expect(safeReturnTo("/\\evil.example")).toBeNull();
    expect(safeReturnTo("/practice?tab=wrong#list")).toBe(
      "/practice?tab=wrong#list",
    );
    expect(safeReturnTo(undefined)).toBeNull();
  });

  it("normalizes every practice entry through one setup resolver", () => {
    expect(
      resolvePracticeSetup({
        subjectId: 2,
        subjectName: "数据结构",
        mode: "similar",
        count: 18,
      }),
    ).toMatchObject({ mode: "random", count: 20 });
    expect(
      resolvePracticeSetup({
        subjectId: 2,
        subjectName: "数据结构",
        mode: "smart",
        count: 3,
        questionIds: [9, 9, 8],
      }),
    ).toMatchObject({ mode: "random", count: 2, questionIds: [9, 8] });
  });

  it("persists and expires drafts", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    };
    const questions = [question({ id: 1 })];
    const startedAtMs = Date.now();
    const state = practiceReducer(initialPracticeState, {
      type: "LOADED",
      response: response(questions),
      config: CONFIG,
      startedAtMs,
    });
    const next: PracticeState = {
      ...state,
      session: { ...state.session!, answers: { "1": "A" } },
    };

    savePracticeDraft(7, next, storage);
    expect(
      loadPracticeDraft(7, startedAtMs + 60_000, storage)?.session?.answers["1"],
    ).toBe("A");
    expect(
      loadPracticeDraft(7, startedAtMs + 25 * 60 * 60 * 1000, storage),
    ).toBeNull();

    savePracticeDraft(7, next, storage);
    clearPracticeDraft(7, storage);
    expect(loadPracticeDraft(7, Date.now(), storage)).toBeNull();
  });

  it("persists an in-flight submission snapshot for idempotent retry", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    };
    const state = practiceReducer(initialPracticeState, {
      type: "LOADED",
      response: response([question({ id: 1 })]),
      config: CONFIG,
      startedAtMs: 1_000,
    });
    const answered = practiceReducer(state, {
      type: "ANSWER",
      questionId: 1,
      value: "A",
    });
    const payload = buildSubmitPayload(answered.session!, 9_000);
    const submitting = practiceReducer(answered, {
      type: "SUBMIT_START",
      submission: {
        sessionId: answered.session!.requestId,
        payload,
        finishedAtMs: 9_000,
      },
    });

    savePracticeDraft(7, submitting, storage);
    const restored = loadPracticeDraft(7, 9_500, storage);
    expect(restored?.phase).toBe("answering");
    expect(restored?.submission?.payload).toEqual(payload);
    expect(
      practiceReducer(restored!, { type: "ANSWER", questionId: 1, value: "B" })
        .submission,
    ).toBeNull();
  });

  it("offers a saved draft only for a plain practice entry", () => {
    const state = practiceReducer(initialPracticeState, {
      type: "LOADED",
      response: response([question({ id: 1 })]),
      config: CONFIG,
      startedAtMs: 1_000,
    });

    expect(shouldOfferPracticeResume({}, state)).toBe(true);
    expect(shouldOfferPracticeResume({}, null)).toBe(false);
    expect(shouldOfferPracticeResume({ subjectId: 2 }, state)).toBe(false);
    expect(shouldOfferPracticeResume({ mode: "smart" }, state)).toBe(false);
    expect(shouldOfferPracticeResume({ autostart: true }, state)).toBe(false);
    // A finished session was already submitted; it must not reappear as an
    // "unsubmitted" draft on the setup page.
    expect(
      shouldOfferPracticeResume({}, { ...state, phase: "result" }),
    ).toBe(false);
  });

  it("drops drafts whose batch token is about to expire", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    };
    const startedAtMs = Date.now();
    const state = practiceReducer(initialPracticeState, {
      type: "LOADED",
      response: response([question({ id: 1 })]),
      config: CONFIG,
      startedAtMs,
    });
    savePracticeDraft(7, state, storage);

    // Session is still within the draft TTL, but the 24h batch token issued at
    // start time is about to expire, so the draft must not be offered.
    const nearlyExpired = startedAtMs + PRACTICE_DRAFT_MAX_AGE_MS + 1;
    expect(loadPracticeDraft(7, nearlyExpired, storage)).toBeNull();
  });

  it("tracks the active question index for draft resume", () => {
    const state = practiceReducer(initialPracticeState, {
      type: "LOADED",
      response: response([question({ id: 1 }), question({ id: 2 })]),
      config: CONFIG,
      startedAtMs: 1_000,
    });
    const navigated = practiceReducer(state, { type: "NAVIGATE", index: 1 });
    expect(navigated.session?.currentIndex).toBe(1);
    expect(practiceReducer(navigated, { type: "NAVIGATE", index: 1 })).toBe(
      navigated,
    );
    expect(
      practiceReducer(navigated, { type: "NAVIGATE", index: 99 }).session
        ?.currentIndex,
    ).toBe(1);
  });

  it("normalizes practice count to the allowed discrete stops", () => {
    expect(normalizePracticeCount(undefined)).toBe(5);
    expect(normalizePracticeCount(0)).toBe(5);
    expect(normalizePracticeCount(7)).toBe(5);
    expect(normalizePracticeCount(8)).toBe(10);
    expect(normalizePracticeCount(18)).toBe(20);
    expect(normalizePracticeCount(50)).toBe(50);
    expect(normalizePracticeCount(80)).toBe(50);
    expect(estimatePracticeMinutes(5)).toBe(8);
    expect(estimatePracticeMinutes(50)).toBe(75);
  });

  it("labels every practice mode consistently", () => {
    expect(practiceModeLabel("random")).toBe("随机挑战");
    expect(practiceModeLabel("random", [42])).toBe("错题重练");
    expect(practiceModeLabel("sequential")).toBe("顺序推进");
    expect(practiceModeLabel("smart")).toBe("智能推荐");
    expect(practiceModeLabel("similar")).toBe("相似题");
  });

  it("builds result rows and keeps skipped items", () => {
    const questions = [question({ id: 1 }), question({ id: 2 })];
    const session = createPracticeSession(response(questions), CONFIG, 0);
    const result = buildResultState(
      session,
      {
        results: [
          {
            question_id: 1,
            is_correct: false,
            correct_answer: "B",
            status: "wrong",
            analysis: "解析",
            knowledge_points: [],
            is_wrong_added: true,
            wrong_question_id: 9,
            error_diagnosis: null,
          },
        ],
        total_correct: 0,
        total_wrong: 1,
        total_skipped: 1,
        trace_id: null,
        knowledge_session: null,
      },
      1_000,
    );
    expect(buildResultRows(result).map((row) => row.status)).toEqual([
      "wrong",
      "skipped",
    ]);
  });
});
