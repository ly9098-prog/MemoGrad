"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthStore } from "@/lib/auth/auth-store";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { learnerGet, learnerPost } from "@/lib/learner/api";
import type {
  PracticeBatchSubmitResponse,
  PracticeQuestionsResponse,
} from "@/lib/api/learner-types";
import {
  buildSubmitPayload,
  clearPracticeDraft,
  EmptyPracticeBatchError,
  initialPracticeState,
  loadPracticeDraft,
  parsePracticeLaunchParams,
  practiceReducer,
  savePracticeDraft,
  shouldOfferPracticeResume,
  type PracticeSetupConfig,
  type PracticeState,
} from "@/lib/learner/practice";
import { PracticeSetup } from "./practice-setup";
import { PracticeSessionView } from "./practice-session";
import { PracticeResultView } from "./practice-result";

function PracticeSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <div className="border-b border-border pb-5">
        <div className="h-3 w-16 animate-pulse rounded bg-muted" />
        <div className="mt-3 h-8 w-64 animate-pulse rounded bg-muted" />
        <div className="mt-3 h-4 w-full max-w-xl animate-pulse rounded bg-muted" />
      </div>
      <div className="h-40 animate-pulse rounded-[18px] bg-muted motion-reduce:animate-none" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-28 animate-pulse rounded-[18px] bg-muted motion-reduce:animate-none" />
        <div className="h-28 animate-pulse rounded-[18px] bg-muted motion-reduce:animate-none" />
      </div>
    </div>
  );
}

export function PracticeWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const learnerUser = useAuthStore((state) => state.learnerUser);
  const userId = learnerUser?.id ?? null;
  const [state, dispatch] = useReducer(practiceReducer, initialPracticeState);
  const [resumeDraft, setResumeDraft] = useState<PracticeState | null>(null);
  const [ready, setReady] = useState(false);
  const bootstrappedRef = useRef(false);
  const handledAutostartRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const submissionRef = useRef<{
    sessionId: string;
    payload: ReturnType<typeof buildSubmitPayload>;
    finishedAtMs: number;
  } | null>(null);

  const launch = useMemo(
    () => parsePracticeLaunchParams(searchParams),
    [searchParams],
  );
  const autostartKey =
    launch.autostart && launch.subjectId
      ? `${launch.subjectId}|${launch.mode ?? ""}|${launch.knowledgePointId ?? ""}|${launch.includeDescendants ? 1 : 0}|${launch.questionIds?.join(",") ?? ""}`
      : null;
  const setupKey = useMemo(() => JSON.stringify(launch), [launch]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      // 仅标记卸载；不中止取题请求，避免 React StrictMode 的
      // mount → cleanup → remount 取消首个自动开局请求后无法重试。
      mountedRef.current = false;
    };
  }, []);

  const startPractice = useCallback(
    async (config: PracticeSetupConfig) => {
      const effectiveConfig: PracticeSetupConfig = {
        ...config,
        returnTo: launch.returnTo,
      };
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: "START_LOADING", config: effectiveConfig });

      const fetchQuestions = () =>
        learnerGet<PracticeQuestionsResponse>(
          "/practice/questions",
          {
            subject_id: effectiveConfig.subjectId,
            count: effectiveConfig.questionIds?.length
              ? Math.min(50, effectiveConfig.questionIds.length)
              : effectiveConfig.count,
            mode: effectiveConfig.questionIds?.length
              ? "random"
              : effectiveConfig.mode,
            knowledge_point_id: effectiveConfig.knowledgePointId,
            include_descendants:
              effectiveConfig.includeDescendants &&
              effectiveConfig.knowledgePointId != null
                ? 1
                : undefined,
            question_ids: effectiveConfig.questionIds?.length
              ? effectiveConfig.questionIds.join(",")
              : undefined,
          },
          { signal: controller.signal },
        );

      try {
        let response = await fetchQuestions();
        if (
          response.questions.length === 0 &&
          effectiveConfig.mode === "sequential" &&
          response.sequential_progress?.cycle_completed
        ) {
          await learnerPost("/practice/sequential/reset", {
            subject_id: effectiveConfig.subjectId,
          });
          response = await fetchQuestions();
        }
        if (controller.signal.aborted || !mountedRef.current) return;
        dispatch({
          type: "LOADED",
          response,
          config: effectiveConfig,
          startedAtMs: Date.now(),
        });
        router.replace("/practice");
      } catch (error) {
        if (controller.signal.aborted || !mountedRef.current) return;
        dispatch({
          type: "LOAD_ERROR",
          error:
            error instanceof EmptyPracticeBatchError
              ? error.message
              : getErrorMessage(error),
        });
      }
    },
    [launch.returnTo, router],
  );

  useEffect(() => {
    if (userId == null) return;

    if (autostartKey && handledAutostartRef.current !== autostartKey) {
      handledAutostartRef.current = autostartKey;
      clearPracticeDraft(userId);
      void startPractice({
        subjectId: launch.subjectId!,
        subjectName: "",
        mode: launch.questionIds?.length ? "random" : (launch.mode ?? "random"),
        count: launch.questionIds?.length
          ? Math.min(50, launch.questionIds.length)
          : (launch.count ?? 5),
        knowledgePointId: launch.knowledgePointId,
        includeDescendants: launch.includeDescendants,
        questionIds: launch.questionIds,
      });
      setReady(true);
      return;
    }
    if (!autostartKey) handledAutostartRef.current = null;

    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;

    if (
      launch.subjectId ||
      launch.mode ||
      launch.knowledgePointId ||
      launch.questionIds?.length
    ) {
      setReady(true);
      return;
    }

    const draft = loadPracticeDraft(userId);
    if (shouldOfferPracticeResume(launch, draft)) setResumeDraft(draft);
    setReady(true);
  }, [autostartKey, launch, startPractice, userId]);

  useEffect(() => {
    if (userId == null || !ready) return;
    savePracticeDraft(userId, state);
  }, [ready, state, userId]);

  const submit = useCallback(
    async (current?: { questionId: number; seconds: number }) => {
      const session = state.session;
      if (!session || submittingRef.current) return;
      submittingRef.current = true;
      // 固定同一份提交快照：网络超时后重试发送完全相同的载荷，
      // 命中后端按 request_id 的幂等重放，而不是因时间变化触发 409。
      let snapshot = submissionRef.current;
      if (!snapshot || snapshot.sessionId !== session.requestId) {
        const finishedAtMs = Date.now();
        snapshot = {
          sessionId: session.requestId,
          payload: buildSubmitPayload(
            session,
            finishedAtMs,
            current
              ? { [String(current.questionId)]: current.seconds }
              : {},
          ),
          finishedAtMs,
        };
        submissionRef.current = snapshot;
      }
      dispatch({ type: "SUBMIT_START" });
      try {
        const response = await learnerPost<PracticeBatchSubmitResponse>(
          "/practice/batch-submit",
          snapshot.payload,
          { timeoutMs: 120_000 },
        );
        if (!mountedRef.current) return;
        if (userId != null) clearPracticeDraft(userId);
        dispatch({
          type: "SUBMIT_SUCCESS",
          response,
          finishedAtMs: snapshot.finishedAtMs,
        });
      } catch (error) {
        if (!mountedRef.current) return;
        const message =
          error instanceof ApiError && error.status === 409
            ? "本次提交已处理或题目版本已变化，请返回结果或重新开始一组。"
            : getErrorMessage(error);
        dispatch({ type: "SUBMIT_ERROR", error: message });
      } finally {
        submittingRef.current = false;
      }
    },
    [state.session, userId],
  );

  const resetPractice = useCallback(() => {
    if (userId != null) clearPracticeDraft(userId);
    submissionRef.current = null;
    abortRef.current?.abort();
    dispatch({ type: "RESET" });
    setReady(true);
    router.replace("/practice");
  }, [router, userId]);

  const resumeSavedDraft = useCallback(() => {
    if (!resumeDraft) return;
    dispatch({
      type: "RESTORE",
      state: {
        ...resumeDraft,
        phase: resumeDraft.phase === "submitting" ? "answering" : resumeDraft.phase,
        error: null,
      },
    });
    setResumeDraft(null);
    router.replace("/practice");
  }, [resumeDraft, router]);

  const discardSavedDraft = useCallback(() => {
    if (userId != null) clearPracticeDraft(userId);
    setResumeDraft(null);
  }, [userId]);

  const navigateToQuestion = useCallback(
    (index: number) => dispatch({ type: "NAVIGATE", index }),
    [],
  );
  const answerQuestion = useCallback((questionId: number, value: string) => {
    // 答案变化后必须重新生成提交快照，避免重试发送旧答案。
    submissionRef.current = null;
    dispatch({ type: "ANSWER", questionId, value });
  }, []);
  const toggleQuestionMark = useCallback((questionId: number) => {
    dispatch({ type: "TOGGLE_MARK", questionId });
  }, []);
  const addQuestionTime = useCallback(
    (questionId: number, seconds: number) => {
      dispatch({ type: "ADD_USED_TIME", questionId, seconds });
    },
    [],
  );
  const addBackgroundTime = useCallback((ms: number) => {
    dispatch({ type: "ADD_BACKGROUND_MS", ms });
  }, []);
  const dismissError = useCallback(() => {
    dispatch({ type: "CLEAR_ERROR" });
  }, []);

  if (!ready) return <PracticeSkeleton />;

  const exitPath =
    state.result?.returnTo ?? state.session?.returnTo ?? "/practice";
  const exitLabel =
    exitPath === "/mistakes"
      ? "返回错题本"
      : exitPath === "/practice"
        ? "返回练习"
        : "返回工作台";
  const exitPractice = () => {
    if (exitPath !== "/practice") {
      router.push(exitPath);
      return;
    }
    abortRef.current?.abort();
    submissionRef.current = null;
    dispatch({ type: "RESET" });
    setReady(true);
    if (userId != null) {
      const draft = loadPracticeDraft(userId);
      setResumeDraft(
        draft && shouldOfferPracticeResume(launch, draft) ? draft : null,
      );
    }
    router.replace("/practice");
  };

  if (state.phase === "result" && state.result) {
    return (
      <PracticeResultView
        result={state.result}
        exitLabel={exitLabel}
        onNewPractice={resetPractice}
        onExit={exitPractice}
      />
    );
  }

  if (
    (state.phase === "answering" || state.phase === "submitting") &&
    state.session
  ) {
    return (
      <PracticeSessionView
        session={state.session}
        submitting={state.phase === "submitting"}
        error={state.error}
        onAnswer={answerQuestion}
        onToggleMark={toggleQuestionMark}
        onSetUsedTime={addQuestionTime}
        onBackground={addBackgroundTime}
        onNavigate={navigateToQuestion}
        onSubmit={submit}
        onExit={exitPractice}
        onDismissError={dismissError}
      />
    );
  }

  return (
    <PracticeSetup
      key={`${userId ?? "anonymous"}:${setupKey}`}
      initial={launch}
      loading={state.phase === "loading"}
      error={state.error}
      onStart={startPractice}
      resumeDraft={resumeDraft}
      onResumeDraft={resumeSavedDraft}
      onDiscardDraft={discardSavedDraft}
    />
  );
}
