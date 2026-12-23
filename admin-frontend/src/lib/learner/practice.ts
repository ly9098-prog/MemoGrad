import {
  parseMultiBlankChoiceAnswer,
  resolveQuestionBlankOptionGroups,
} from "@/lib/question-options";
import type {
  PracticeBatchSubmitResponse,
  PracticeMode,
  PracticeQuestion,
  PracticeQuestionsResponse,
  PracticeAnswerResult,
  SequentialPracticeProgress,
} from "@/lib/api/learner-types";
import { canonicalizeQuestionType } from "@/lib/question-types";

export { questionStemText } from "./question-text";

export const PRACTICE_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
/**
 * 后端批次 token 从发题时起 24 小时失效，且允许 5 分钟时钟偏差。
 * 草稿按 `startedAtMs`（发题之后）再留 5 分钟余量，确保恢复后仍能提交。
 */
export const PRACTICE_DRAFT_MAX_AGE_MS =
  PRACTICE_DRAFT_TTL_MS - 5 * 60 * 1000;
const PRACTICE_DRAFT_PREFIX = "learner:practice:draft";
const PRACTICE_DRAFT_VERSION = 3;

export class EmptyPracticeBatchError extends Error {
  constructor(cycleCompleted: boolean) {
    super(
      cycleCompleted
        ? "本轮顺序练习已完成，请重新开始一轮。"
        : "当前范围暂无可用题目，请更换科目或知识点后重试。",
    );
    this.name = "EmptyPracticeBatchError";
  }
}

export type PracticePhase =
  | "configuring"
  | "loading"
  | "answering"
  | "submitting"
  | "result"
  | "error";

export type PracticeSetupConfig = {
  subjectId: number;
  subjectName: string;
  mode: PracticeMode;
  count: number;
  knowledgePointId?: number;
  includeDescendants?: boolean;
  questionIds?: number[];
  returnTo?: string;
};

export type PracticeSession = {
  /** 提交幂等 id（后端 `submission_request_id`），用于 session.request_id。 */
  requestId: string;
  /** 推荐反馈 id（后端 `request_id`），用于 answers[].request_id，可为空。 */
  recommendationRequestId: string | null;
  batchToken: string;
  subjectId: number;
  subjectName: string;
  mode: PracticeMode;
  questions: PracticeQuestion[];
  answers: Record<string, string>;
  usedTime: Record<string, number>;
  marked: Record<string, boolean>;
  currentIndex: number;
  startedAtMs: number;
  backgroundMs: number;
  sequentialProgress: SequentialPracticeProgress | null;
  returnTo: string | null;
};

export type PracticeResultState = {
  response: PracticeBatchSubmitResponse;
  questions: PracticeQuestion[];
  answers: Record<string, string>;
  finishedAtMs: number;
  durationSec: number;
  subjectId: number;
  subjectName: string;
  requestId: string;
  returnTo: string | null;
};

export type PracticeSubmissionSnapshot = {
  sessionId: string;
  payload: ReturnType<typeof buildSubmitPayload>;
  finishedAtMs: number;
};

export type PracticeState = {
  phase: PracticePhase;
  config: PracticeSetupConfig | null;
  session: PracticeSession | null;
  result: PracticeResultState | null;
  submission: PracticeSubmissionSnapshot | null;
  error: string | null;
};

export const initialPracticeState: PracticeState = {
  phase: "configuring",
  config: null,
  session: null,
  result: null,
  submission: null,
  error: null,
};

export type PracticeAction =
  | { type: "RESET" }
  | { type: "START_LOADING"; config: PracticeSetupConfig }
  | {
      type: "LOADED";
      response: PracticeQuestionsResponse;
      config: PracticeSetupConfig;
      startedAtMs: number;
    }
  | { type: "LOAD_ERROR"; error: string }
  | { type: "ANSWER"; questionId: number; value: string }
  | { type: "NAVIGATE"; index: number }
  | { type: "TOGGLE_MARK"; questionId: number }
  | { type: "ADD_USED_TIME"; questionId: number; seconds: number }
  | { type: "ADD_BACKGROUND_MS"; ms: number }
  | { type: "SUBMIT_START"; submission: PracticeSubmissionSnapshot }
  | {
      type: "SUBMIT_SUCCESS";
      response: PracticeBatchSubmitResponse;
      finishedAtMs: number;
    }
  | { type: "SUBMIT_ERROR"; error: string }
  | { type: "CLEAR_ERROR" }
  | { type: "RESTORE"; state: PracticeState };

export function createPracticeSession(
  response: PracticeQuestionsResponse,
  config: PracticeSetupConfig,
  startedAtMs: number,
): PracticeSession {
  if (response.questions.length === 0) {
    throw new EmptyPracticeBatchError(
      Boolean(response.sequential_progress?.cycle_completed),
    );
  }
  if (!response.batch_token || !response.submission_request_id) {
    throw new Error("练习批次缺少提交凭证，请重新开始");
  }
  return {
    requestId: response.submission_request_id,
    recommendationRequestId: response.request_id ?? null,
    batchToken: response.batch_token,
    subjectId: config.subjectId,
    subjectName:
      config.subjectName || response.questions[0]?.subject_name || "练习",
    mode: response.mode,
    questions: response.questions,
    answers: {},
    usedTime: {},
    marked: {},
    currentIndex: 0,
    startedAtMs,
    backgroundMs: 0,
    sequentialProgress: response.sequential_progress ?? null,
    returnTo: safeReturnTo(config.returnTo) ?? null,
  };
}

export function isMultiBlankQuestion(question: PracticeQuestion): boolean {
  return (
    question.question_type === "multi_blank_choice" ||
    question.question_type === "multi_blank_multiple_choice"
  );
}

export function isQuestionAnswered(
  question: PracticeQuestion,
  answer: string | undefined,
): boolean {
  const value = (answer ?? "").trim();
  if (!value) return false;

  if (isMultiBlankQuestion(question)) {
    const groups = resolveQuestionBlankOptionGroups(
      question as unknown as Record<string, unknown>,
    );
    if (groups.length === 0) return true;
    const parsed = parseMultiBlankChoiceAnswer(value);
    return groups.every((group) =>
      parsed.some((item) => item.blankId === group.id && item.optionKey.trim()),
    );
  }

  return true;
}

export function serializeMultipleChoice(keys: string[]): string {
  return Array.from(
    new Set(keys.map((key) => key.trim().toUpperCase()).filter(Boolean)),
  )
    .sort()
    .join(",");
}

export function toggleMultipleChoice(answer: string, key: string): string {
  const normalized = key.trim().toUpperCase();
  if (!normalized) return "";
  const current = answer
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
  return serializeMultipleChoice(
    current.includes(normalized)
      ? current.filter((item) => item !== normalized)
      : [...current, normalized],
  );
}

/** Normalize choice answers using the formats accepted by the practice grader. */
export function practiceChoiceKeys(answer: string, questionType: string): Set<string> {
  const type = canonicalizeQuestionType(questionType);
  const normalized = answer.trim().toLowerCase();
  if (type === "true_false") {
    if (["a", "true", "对", "是", "正确", "t", "yes", "1"].includes(normalized)) {
      return new Set(["A"]);
    }
    if (["b", "false", "错", "否", "错误", "f", "no", "0"].includes(normalized)) {
      return new Set(["B"]);
    }
  }
  const values = type === "multiple_choice"
    ? normalized.split(/[;,；，、/\s]+/).filter(Boolean)
    : [normalized];
  const keys = values.length === 1 && type === "multiple_choice"
    ? [...values[0]]
    : values;
  return new Set(keys.map((value) => value.toUpperCase()).filter(Boolean));
}

export function countAnswered(session: PracticeSession): number {
  return session.questions.filter((question) =>
    isQuestionAnswered(question, session.answers[String(question.id)]),
  ).length;
}

export function practiceDurationSeconds(session: PracticeSession, nowMs: number): number {
  return Math.max(0, Math.round((nowMs - session.startedAtMs - session.backgroundMs) / 1000));
}

export function buildSubmitPayload(
  session: PracticeSession,
  finishedAtMs: number,
  usedTimeOverrides: Record<string, number> = {},
) {
  const answeredQuestions: PracticeQuestion[] = [];
  const skippedQuestionIds: number[] = [];

  for (const question of session.questions) {
    const answer = session.answers[String(question.id)];
    if (isQuestionAnswered(question, answer)) answeredQuestions.push(question);
    else skippedQuestionIds.push(question.id);
  }

  const answers = answeredQuestions.map((question) => ({
    question_id: question.id,
    user_answer: session.answers[String(question.id)] ?? "",
    used_time: Math.max(
      0,
      Math.round(
        usedTimeOverrides[String(question.id)] ??
          session.usedTime[String(question.id)] ??
          0,
      ),
    ),
    request_id: session.recommendationRequestId,
  }));

  const wallSec = Math.max(
    0,
    Math.floor((finishedAtMs - session.startedAtMs) / 1000),
  );
  const activeSec = practiceDurationSeconds(session, finishedAtMs);

  // 后端契约：逐题用时合计 ≤ duration_sec + 5s，且 duration_sec 最多
  // 比 started_at/finished_at 墙钟时长多 2s。逐题计时与墙钟的舍入漂移
  // 可能超过这 7s 余量并导致整批提交被拒，故仅在超出时按比例收敛。
  const maxAnswerTimeTotal = wallSec + 7;
  const rawUsedTimeTotal = answers.reduce(
    (sum, answer) => sum + answer.used_time,
    0,
  );
  if (rawUsedTimeTotal > maxAnswerTimeTotal) {
    const scale = maxAnswerTimeTotal / rawUsedTimeTotal;
    for (const answer of answers) {
      answer.used_time = Math.floor(answer.used_time * scale);
    }
  }
  const usedTimeTotal = answers.reduce(
    (sum, answer) => sum + answer.used_time,
    0,
  );
  const durationSec = Math.min(
    Math.max(activeSec, usedTimeTotal - 5),
    wallSec + 2,
  );

  return {
    batch_token: session.batchToken,
    answers,
    skipped_question_ids: skippedQuestionIds,
    session: {
      request_id: session.requestId,
      subject_id: session.subjectId,
      mode: session.mode,
      started_at: new Date(session.startedAtMs).toISOString(),
      finished_at: new Date(finishedAtMs).toISOString(),
      duration_sec: durationSec,
      question_count: session.questions.length,
      answered_count: answeredQuestions.length,
      status: "completed" as const,
    },
  };
}

export function buildResultState(
  session: PracticeSession,
  response: PracticeBatchSubmitResponse,
  finishedAtMs: number,
): PracticeResultState {
  return {
    response,
    questions: session.questions,
    answers: session.answers,
    finishedAtMs,
    durationSec: practiceDurationSeconds(session, finishedAtMs),
    subjectId: session.subjectId,
    subjectName: session.subjectName,
    requestId: session.requestId,
    returnTo: session.returnTo,
  };
}

export function practiceReducer(
  state: PracticeState,
  action: PracticeAction,
): PracticeState {
  switch (action.type) {
    case "RESET":
      return initialPracticeState;
    case "START_LOADING":
      return {
        ...initialPracticeState,
        phase: "loading",
        config: action.config,
      };
    case "LOADED": {
      try {
        const session = createPracticeSession(
          action.response,
          action.config,
          action.startedAtMs,
        );
        return {
          phase: "answering",
          config: action.config,
          session,
          result: null,
          submission: null,
          error: null,
        };
      } catch (error) {
        return {
          ...state,
          phase: "error",
          error: error instanceof Error ? error.message : "练习加载失败",
        };
      }
    }
    case "LOAD_ERROR":
      return { ...state, phase: "error", error: action.error };
    case "ANSWER": {
      if (!state.session) return state;
      const key = String(action.questionId);
      return {
        ...state,
        session: {
          ...state.session,
          answers: { ...state.session.answers, [key]: action.value },
        },
        submission: null,
      };
    }
    case "NAVIGATE": {
      if (!state.session) return state;
      const index = Math.min(
        Math.max(0, action.index),
        Math.max(0, state.session.questions.length - 1),
      );
      if (index === state.session.currentIndex) return state;
      return {
        ...state,
        session: { ...state.session, currentIndex: index },
      };
    }
    case "TOGGLE_MARK": {
      if (!state.session) return state;
      const key = String(action.questionId);
      const marked = { ...state.session.marked };
      if (marked[key]) delete marked[key];
      else marked[key] = true;
      return { ...state, session: { ...state.session, marked } };
    }
    case "ADD_USED_TIME": {
      if (!state.session) return state;
      const key = String(action.questionId);
      const seconds = Math.max(0, Math.round(action.seconds));
      if (seconds === 0) return state;
      return {
        ...state,
        session: {
          ...state.session,
          usedTime: {
            ...state.session.usedTime,
            [key]: (state.session.usedTime[key] ?? 0) + seconds,
          },
        },
      };
    }
    case "ADD_BACKGROUND_MS": {
      if (!state.session) return state;
      return {
        ...state,
        session: {
          ...state.session,
          backgroundMs: state.session.backgroundMs + Math.max(0, action.ms),
        },
      };
    }
    case "SUBMIT_START":
      return {
        ...state,
        phase: "submitting",
        submission: action.submission,
        error: null,
      };
    case "SUBMIT_SUCCESS": {
      if (!state.session) return state;
      return {
        ...state,
        phase: "result",
        result: buildResultState(
          state.session,
          action.response,
          action.finishedAtMs,
        ),
        submission: null,
        error: null,
      };
    }
    case "SUBMIT_ERROR":
      if (state.phase === "result") return state;
      return {
        ...state,
        phase: "answering",
        error: action.error,
      };
    case "CLEAR_ERROR":
      return { ...state, error: null };
    case "RESTORE":
      return action.state;
    default:
      return state;
  }
}

export function computeAccuracy(correct: number, total: number): number {
  if (!Number.isFinite(correct) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, (correct / total) * 100));
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分 ${rest} 秒`;
  return `${rest} 秒`;
}

export const PRACTICE_MAX_QUESTIONS = 50;
export const PRACTICE_COUNT_STOPS = [5, 10, 20, 30, 40, 50] as const;

type PracticeCount = (typeof PRACTICE_COUNT_STOPS)[number];

export const PRACTICE_MODE_LABELS: Record<PracticeMode, string> = {
  random: "随机挑战",
  sequential: "顺序推进",
  smart: "智能推荐",
  similar: "相似题",
};

export function practiceModeLabel(mode: PracticeMode, questionIds?: number[]): string {
  if (questionIds?.length) return "错题重练";
  return PRACTICE_MODE_LABELS[mode] ?? PRACTICE_MODE_LABELS.random;
}

export function normalizePracticeCount(
  value: number | null | undefined,
): PracticeCount {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return PRACTICE_COUNT_STOPS[0];
  }
  return PRACTICE_COUNT_STOPS.reduce<PracticeCount>(
    (best, stop) =>
      Math.abs(stop - numeric) < Math.abs(best - numeric) ? stop : best,
    PRACTICE_COUNT_STOPS[0],
  );
}

export function normalizePracticeMode(
  mode: PracticeMode | null | undefined,
): PracticeMode {
  return mode === "similar" ? "random" : (mode ?? "random");
}

/**
 * Single source of truth for every practice entry point.  Redo launches lock
 * the batch to targeted random questions; regular launches use the discrete
 * count stops exposed by the setup screen.
 */
export function resolvePracticeSetup(
  config: PracticeSetupConfig,
): PracticeSetupConfig {
  const questionIds = config.questionIds?.length
    ? Array.from(new Set(config.questionIds)).slice(0, PRACTICE_MAX_QUESTIONS)
    : undefined;
  return {
    ...config,
    mode: questionIds?.length ? "random" : normalizePracticeMode(config.mode),
    count: questionIds?.length
      ? questionIds.length
      : normalizePracticeCount(config.count),
    questionIds,
  };
}

export function buildPracticeConfigFromLaunch(
  launch: PracticeLaunchParams,
): PracticeSetupConfig | null {
  if (launch.subjectId == null) return null;
  return resolvePracticeSetup({
    subjectId: launch.subjectId,
    subjectName: "",
    mode: launch.mode ?? "random",
    count: launch.count ?? PRACTICE_COUNT_STOPS[0],
    knowledgePointId: launch.knowledgePointId,
    includeDescendants: launch.includeDescendants,
    questionIds: launch.questionIds,
    returnTo: launch.returnTo,
  });
}

export function estimatePracticeMinutes(count: number): number {
  const safe = Math.max(
    PRACTICE_COUNT_STOPS[0],
    Math.min(PRACTICE_MAX_QUESTIONS, Number.isFinite(count) ? count : 0),
  );
  return Math.max(5, Math.round(safe * 1.5));
}

export type PracticeResultRow = {
  question: PracticeQuestion;
  answer: string;
  result: PracticeAnswerResult | null;
  status: "correct" | "wrong" | "skipped";
  /** 在本组题目中的原始序号（0 基）。 */
  index: number;
};

export function buildResultRows(
  result: PracticeResultState,
): PracticeResultRow[] {
  const byQuestion = new Map(
    result.response.results.map((item) => [item.question_id, item]),
  );
  return result.questions.map((question, index) => {
    const answer = result.answers[String(question.id)] ?? "";
    const item = byQuestion.get(question.id) ?? null;
    const status: PracticeResultRow["status"] = item
      ? item.is_correct
        ? "correct"
        : "wrong"
      : "skipped";
    return { question, answer, result: item, status, index };
  });
}

// ── URL / 深链 ──

type SearchParamsLike = { get(name: string): string | null };

function positiveInt(value: string | null): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function parseQuestionIds(value: string | null): number[] | undefined {
  if (!value) return undefined;
  const ids = value
    .split(",")
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isInteger(item) && item > 0);
  return ids.length > 0
    ? Array.from(new Set(ids)).slice(0, PRACTICE_MAX_QUESTIONS)
    : undefined;
}

export type PracticeLaunchParams = {
  subjectId?: number;
  mode?: PracticeMode;
  count?: number;
  knowledgePointId?: number;
  knowledgePointName?: string;
  includeDescendants?: boolean;
  questionIds?: number[];
  autostart?: boolean;
  returnTo?: string;
};

export function parsePracticeLaunchParams(
  searchParams: SearchParamsLike,
): PracticeLaunchParams {
  const rawMode = searchParams.get("mode");
  const mode: PracticeMode | undefined =
    rawMode === "random" ||
    rawMode === "sequential" ||
    rawMode === "smart" ||
    rawMode === "similar"
      ? rawMode
      : undefined;
  const rawCount = positiveInt(searchParams.get("count"));
  return {
    subjectId: positiveInt(searchParams.get("subject_id")),
    mode,
    count: rawCount
      ? Math.min(PRACTICE_MAX_QUESTIONS, Math.max(1, rawCount))
      : undefined,
    knowledgePointId: positiveInt(searchParams.get("knowledge_point_id")),
    knowledgePointName:
      searchParams.get("knowledge_point_name")?.trim().slice(0, 100) ||
      undefined,
    includeDescendants:
      searchParams.get("include_descendants") === "1" ||
      searchParams.get("include_descendants") === "true",
    questionIds: parseQuestionIds(searchParams.get("question_ids")),
    autostart:
      searchParams.get("autostart") === "1" ||
      searchParams.get("autostart") === "true",
    returnTo: searchParams.get("return_to") ?? undefined,
  };
}

function hasPracticeLaunchIntent(launch: PracticeLaunchParams): boolean {
  return Boolean(
    launch.autostart ||
      launch.subjectId ||
      launch.mode ||
      launch.knowledgePointId ||
      launch.questionIds?.length,
  );
}

/**
 * A saved draft must never take over a plain `/practice` visit. The setup page
 * offers it explicitly instead, so leaving a session cannot re-open a question
 * without the learner choosing to continue.
 *
 * A finished session (`result`) is not resumable: its batch has already been
 * submitted and the draft is cleared, so offering it would show a stale
 * "unsubmitted" card that cannot actually be continued.
 */
export function shouldOfferPracticeResume(
  launch: PracticeLaunchParams,
  draft: PracticeState | null,
): draft is PracticeState {
  return (
    Boolean(draft?.session) &&
    (draft?.phase === "answering" || draft?.phase === "submitting") &&
    !hasPracticeLaunchIntent(launch)
  );
}

/** 仅接受站内绝对路径，阻断开放重定向与协议相对地址。 */
export function safeReturnTo(value: string | undefined | null): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (value.includes("\\") || value.includes("://")) return null;
  // WHATWG URL parsing strips tabs/newlines, so `/\t/evil.example` would
  // otherwise become the protocol-relative `//evil.example`.
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const origin = "https://practice.invalid";
    const parsed = new URL(value, origin);
    if (parsed.origin !== origin) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function buildPracticeHref(params: {
  subjectId?: number;
  mode?: PracticeMode;
  count?: number;
  knowledgePointId?: number;
  knowledgePointName?: string;
  includeDescendants?: boolean;
  questionIds?: number[];
  autostart?: boolean;
  returnTo?: string;
}): string {
  const query = new URLSearchParams();
  if (params.subjectId) query.set("subject_id", String(params.subjectId));
  if (params.mode) query.set("mode", params.mode);
  if (params.count) query.set("count", String(params.count));
  if (params.knowledgePointId) {
    query.set("knowledge_point_id", String(params.knowledgePointId));
  }
  if (params.knowledgePointName?.trim()) {
    query.set("knowledge_point_name", params.knowledgePointName.trim());
  }
  if (params.includeDescendants) query.set("include_descendants", "1");
  if (params.questionIds?.length) {
    query.set("question_ids", params.questionIds.join(","));
  }
  if (params.autostart) query.set("autostart", "1");
  if (params.returnTo) query.set("return_to", params.returnTo);
  const text = query.toString();
  return text ? `/practice?${text}` : "/practice";
}

// ── 草稿 ──

function practiceDraftKey(userId: number | string): string {
  return `${PRACTICE_DRAFT_PREFIX}:${userId}`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserSessionStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function savePracticeDraft(
  userId: number | string,
  state: PracticeState,
  storage: StorageLike | null = browserSessionStorage(),
): void {
  if (!storage) return;
  if (state.phase === "result") {
    // 结果页不作为草稿恢复；避免“继续练习”直接落回上一次结果。
    clearPracticeDraft(userId, storage);
    return;
  }
  if (
    !state.session ||
    state.phase === "configuring" ||
    state.phase === "loading"
  ) {
    return;
  }
  try {
    storage.setItem(
      practiceDraftKey(userId),
      JSON.stringify({
        version: PRACTICE_DRAFT_VERSION,
        savedAt: Date.now(),
        state: {
          ...state,
          submission:
            state.submission?.sessionId === state.session.requestId
              ? state.submission
              : null,
        },
      }),
    );
  } catch {
    // 隐私模式/配额不足时放弃草稿，不影响练习。
  }
}

export function loadPracticeDraft(
  userId: number | string,
  now: number = Date.now(),
  storage: StorageLike | null = browserSessionStorage(),
): PracticeState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(practiceDraftKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      version?: number;
      savedAt?: number;
      state?: PracticeState;
    };
    if (
      parsed.version !== PRACTICE_DRAFT_VERSION ||
      !parsed.state ||
      !parsed.state.session ||
      typeof parsed.savedAt !== "number" ||
      now - parsed.savedAt > PRACTICE_DRAFT_TTL_MS
    ) {
      storage.removeItem(practiceDraftKey(userId));
      return null;
    }
    const session = parsed.state.session;
    if (
      !Array.isArray(session.questions) ||
      session.questions.length === 0 ||
      typeof session.requestId !== "string" ||
      typeof session.batchToken !== "string" ||
      typeof session.startedAtMs !== "number" ||
      now - session.startedAtMs > PRACTICE_DRAFT_MAX_AGE_MS
    ) {
      storage.removeItem(practiceDraftKey(userId));
      return null;
    }
    const submission =
      parsed.state.submission?.sessionId === session.requestId &&
      parsed.state.submission.payload
        ? parsed.state.submission
        : null;
    // 页面关闭/休眠期间不计入本次练习时长。
    const gap = Math.max(0, now - parsed.savedAt);
    return {
      ...parsed.state,
      phase: "answering",
      submission,
      error: null,
      session: {
        ...session,
        backgroundMs: (session.backgroundMs ?? 0) + gap,
      },
    };
  } catch {
    return null;
  }
}

export function clearPracticeDraft(
  userId: number | string,
  storage: StorageLike | null = browserSessionStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(practiceDraftKey(userId));
  } catch {
    // ignore
  }
}
