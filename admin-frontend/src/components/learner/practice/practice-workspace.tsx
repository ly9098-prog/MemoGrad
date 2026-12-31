"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/auth/auth-store";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { learnerPost } from "@/lib/learner/api";
import { ChapterPracticeError, requestPracticeBatch } from "@/lib/learner/practice-request";
import type {
  PracticeBatchSubmitResponse,
} from "@/lib/api/learner-types";
import {
  buildPracticeConfigFromLaunch,
  buildSubmitPayload,
  EmptyPracticeBatchError,
  initialPracticeState,
  parsePracticeLaunchParams,
  practiceModeLabel,
  practiceReducer,
  resolvePracticeSetup,
  type PracticeSetupConfig,
  type PracticeSubmissionSnapshot,
} from "@/lib/learner/practice";
import {
  invalidateLearnerKnowledgeQueries,
  rememberPendingKnowledgeRefresh,
} from "@/lib/learner/knowledge-practice-refresh";
import { PracticeSetup } from "./practice-setup";
import { PracticeSessionView } from "./practice-session";
import { PracticeResultView } from "./practice-result";

export function PracticeSkeleton() {
  return (
    <div role="status" className="grid min-h-[60dvh] place-items-center text-sm text-muted-foreground">
      正在准备练习…
    </div>
  );
}

export function PracticeWorkspace() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const learnerUser = useAuthStore((state) => state.learnerUser);
  const userId = learnerUser?.id ?? null;
  const [state, dispatch] = useReducer(practiceReducer, initialPracticeState);
  const [ready, setReady] = useState(false);
  const handledAutostartRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);

  const launch = useMemo(
    () => parsePracticeLaunchParams(searchParams),
    [searchParams],
  );
  const autostartKey =
    launch.autostart && launch.subjectId
      ? `${launch.subjectId}|${launch.mode ?? ""}|${launch.count ?? ""}|${launch.knowledgePointId ?? ""}|${launch.includeDescendants ? 1 : 0}|${launch.questionIds?.join(",") ?? ""}`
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
      const effectiveConfig = resolvePracticeSetup({
        ...config,
        returnTo: launch.returnTo,
      });
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: "START_LOADING", config: effectiveConfig });

      try {
        const { response, config: batchConfig } = await requestPracticeBatch(effectiveConfig, controller.signal);
        if (controller.signal.aborted || !mountedRef.current) return;
        dispatch({
          type: "LOADED",
          response,
          // Keep the selected mode for the paper and draft. Submission uses the server’s session.mode.
          config: { ...batchConfig, mode: effectiveConfig.mode },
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
              : error instanceof ChapterPracticeError
                ? error.message
                : getErrorMessage(error),
        });
      }
    },
    [launch, router],
  );

  useEffect(() => {
    if (userId == null) return;

    if (autostartKey && handledAutostartRef.current !== autostartKey) {
      handledAutostartRef.current = autostartKey;
      const config = buildPracticeConfigFromLaunch(launch);
      if (config) void startPractice(config);
      setReady(true);
      return;
    }
    if (!autostartKey) handledAutostartRef.current = null;
    setReady(true);
  }, [autostartKey, launch, startPractice, userId]);

  const submit = useCallback(
    async (current?: { questionId: number; seconds: number }) => {
      const session = state.session;
      if (!session || submittingRef.current) return;
      // 固定同一份提交快照：网络超时后重试发送完全相同的载荷，
      // 命中后端按 request_id 的幂等重放，而不是因时间变化触发 409。
      let snapshot: PracticeSubmissionSnapshot | null =
        state.submission?.sessionId === session.requestId
          ? state.submission
          : null;
      if (!snapshot) {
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
      }
      submittingRef.current = true;
      dispatch({ type: "SUBMIT_START", submission: snapshot });
      try {
        const response = await learnerPost<PracticeBatchSubmitResponse>(
          "/practice/batch-submit",
          snapshot.payload,
          { timeoutMs: 120_000 },
        );
        if (!mountedRef.current) return;
        if (userId != null) {
          if (session.returnTo?.startsWith("/practice/knowledge")) {
            rememberPendingKnowledgeRefresh({ userId, requestId: snapshot.sessionId });
          }
        }
        dispatch({
          type: "SUBMIT_SUCCESS",
          response,
          finishedAtMs: snapshot.finishedAtMs,
        });
        if (userId != null) {
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["learner", userId, "trends", 365] }),
            queryClient.invalidateQueries({ queryKey: ["learner", userId, "dashboard-v2"] }),
            invalidateLearnerKnowledgeQueries(queryClient, userId),
          ]);
        }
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
    [queryClient, state.session, state.submission, userId],
  );

  const resetPractice = (destination = "/practice") => {
    abortRef.current?.abort();
    dispatch({ type: "RESET" });
    if (destination === "/practice") router.replace(destination);
    else router.push(destination);
  };

  const navigateToQuestion = useCallback(
    (index: number) => dispatch({ type: "NAVIGATE", index }),
    [],
  );
  const answerQuestion = useCallback((questionId: number, value: string) => {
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
  const exitDestination = exitPath.split("?", 1)[0];
  const exitLabel =
    exitDestination === "/mistakes"
      ? "返回错题本"
      : exitDestination === "/practice/knowledge"
        ? "返回知识点练习"
        : exitDestination === "/practice"
        ? "返回练习"
        : "返回工作台";
  const exitPractice = () => resetPractice(exitPath);
  const saveAndExit = () => resetPractice(exitPath);

  if (state.phase === "result" && state.result) {
    return (
      <PracticeResultView
        result={state.result}
        exitLabel={exitLabel}
        onNewPractice={() => resetPractice()}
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
        modeLabel={practiceModeLabel(state.config?.mode ?? state.session.mode, state.config?.questionIds)}
        submitting={state.phase === "submitting"}
        error={state.error}
        onAnswer={answerQuestion}
        onToggleMark={toggleQuestionMark}
        onSetUsedTime={addQuestionTime}
        onBackground={addBackgroundTime}
        onNavigate={navigateToQuestion}
        onSubmit={submit}
        onExit={saveAndExit}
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
    />
  );
}
