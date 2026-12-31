"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Loader2,
  RotateCcw,
  Target,
} from "lucide-react";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import { QuestionImageList } from "@/components/questions/question-image-list";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MessageToast } from "@/components/ui/message-toast";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/lib/auth/auth-store";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { learnerGet, learnerPost } from "@/lib/learner/api";
import type {
  PracticeQuestion,
  ReviewGradeResponse,
  ReviewNextBatchResponse,
  ReviewOverview,
  ReviewQuestion,
  ReviewTodayResult,
} from "@/lib/api/learner-types";
import {
  buildReviewDraftKey,
  buildReviewGradePayload,
  normalizeReviewBatchSize,
  parseReviewDraft,
  REVIEW_BATCH_OPTIONS,
  resolveEmptyReviewBatch,
  reviewBudgetDisplay,
  reviewExamPhaseLabel,
  type ReviewDraft,
  type ReviewGradePayload,
} from "@/lib/learner/review";
import { PracticeQuestionInput } from "../practice/practice-question-input";
import { LearnerEmpty, LearnerPageHeader, LearnerSegmented, LearnerSurface } from "../ui/learner-ui";
import { ReviewFeedback } from "./review-feedback";

type ReviewPhase = "loading" | "overview" | "answering" | "feedback" | "result" | "error";
type ToastState = { message: string; tone: "success" | "danger" } | null;
type MasterResponse = {
  schedule_id: number;
  mastered: boolean;
  occurrence_seq: number;
  active: boolean;
  changed: boolean;
};

function readDraft(userId: number, groupId: string): ReviewDraft | null {
  try {
    return parseReviewDraft(localStorage.getItem(buildReviewDraftKey(userId, groupId)));
  } catch {
    return null;
  }
}

function writeDraft(userId: number, groupId: string, draft: Omit<ReviewDraft, "groupId">) {
  try {
    localStorage.setItem(
      buildReviewDraftKey(userId, groupId),
      JSON.stringify({ groupId, ...draft }),
    );
  } catch {
    // Private browsing or quota failures must not block the review flow.
  }
}

function removeDraft(userId: number, groupId: string) {
  try {
    localStorage.removeItem(buildReviewDraftKey(userId, groupId));
  } catch {
    // Ignore storage failures.
  }
}

function reviewQuestionAsPracticeQuestion(question: ReviewQuestion): PracticeQuestion {
  return {
    id: question.question_id,
    question_version_id: question.question_version_id,
    question_version: 0,
    subject_id: question.subject_id ?? 0,
    subject_code: question.subject_code,
    subject_name: question.subject_name,
    question_type: question.question_type,
    content: question.content,
    options: question.options,
    knowledge_points: question.knowledge_points,
    difficulty: 0,
    image_url: Array.isArray(question.image_url) ? question.image_url : null,
  };
}

function OverviewStat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-medium tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

export function ReviewWorkspace() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.learnerUser?.id ?? null);
  const initialBatchSize = normalizeReviewBatchSize(Number(searchParams.get("batch_size")));
  const autostartRequested = searchParams.get("autostart") === "1";

  const [phase, setPhase] = useState<ReviewPhase>("loading");
  const [overview, setOverview] = useState<ReviewOverview | null>(null);
  const [batch, setBatch] = useState<ReviewNextBatchResponse | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [gradeAnswers, setGradeAnswers] = useState<Record<number, string>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [gradeResponse, setGradeResponse] = useState<ReviewGradeResponse | null>(null);
  const [todayResult, setTodayResult] = useState<ReviewTodayResult | null>(null);
  const [batchSize, setBatchSize] = useState(initialBatchSize);
  const [error, setError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [pendingPayload, setPendingPayload] = useState<ReviewGradePayload | null>(null);
  const [conflictRefreshRequired, setConflictRefreshRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const [masterTarget, setMasterTarget] = useState<ReviewQuestion | null>(null);
  const [masterBusy, setMasterBusy] = useState(false);
  const [lastMastered, setLastMastered] = useState<number | null>(null);
  const autostartHandledRef = useRef(false);
  const submittingRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);

  const fetchOverview = useCallback(async () => {
    return learnerGet<ReviewOverview>("/review/today/overview");
  }, []);

  const loadBatch = useCallback(
    async (size: number, freshOverview: ReviewOverview) => {
      if (!userId) return;
      if (freshOverview.today_remaining_count <= 0) {
        setPhase("overview");
        return;
      }
      const response = await learnerPost<ReviewNextBatchResponse>("/review/today/next-batch", {
        batch_size: size,
      });
      if (response.questions.length === 0) {
        const resolution = resolveEmptyReviewBatch(response);
        if (resolution.action === "show_result") {
          const result = await learnerGet<ReviewTodayResult>("/review/today/result");
          setTodayResult(result);
          setPhase("result");
          return;
        }
        if (resolution.syncOverview) {
          const latestOverview = await fetchOverview();
          setOverview(latestOverview);
        }
        if (resolution.action === "retry") {
          setToast({ message: "当前没有可领取的复习题，请稍后刷新后重试。", tone: "danger" });
        }
        setPhase("overview");
        return;
      }
      const draft = readDraft(userId, response.group_id);
      const restored = draft && draft.groupId === response.group_id ? draft : null;
      setBatch(response);
      setBatchSize(size);
      setAnswers(restored?.answers ?? {});
      setCurrentIndex(
        Math.min(restored?.currentIndex ?? 0, Math.max(0, response.questions.length - 1)),
      );
      setGradeResponse(null);
      setSubmitError("");
      setPendingPayload(null);
      setConflictRefreshRequired(false);
      startedAtRef.current = Date.now();
      setPhase("answering");
    },
    [fetchOverview, userId],
  );

  const startReview = useCallback(
    async (size = batchSize) => {
      if (busy) return;
      setBusy(true);
      setError("");
      setGradeResponse(null);
      setSubmitError("");
      setPendingPayload(null);
      setConflictRefreshRequired(false);
      try {
        const freshOverview = await fetchOverview();
        setOverview(freshOverview);
        await loadBatch(size, freshOverview);
      } catch (err) {
        setError(getErrorMessage(err));
        setPhase("error");
      } finally {
        setBusy(false);
      }
    },
    [batchSize, busy, fetchOverview, loadBatch],
  );

  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    void (async () => {
      setPhase("loading");
      try {
        const freshOverview = await fetchOverview();
        if (cancelled) return;
        setOverview(freshOverview);
        if (
          autostartRequested &&
          !autostartHandledRef.current &&
          freshOverview.today_remaining_count > 0
        ) {
          autostartHandledRef.current = true;
          setBusy(true);
          try {
            await loadBatch(initialBatchSize, freshOverview);
          } finally {
            if (!cancelled) setBusy(false);
          }
          return;
        }
        setPhase("overview");
      } catch (err) {
        if (!cancelled) {
          setError(getErrorMessage(err));
          setPhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [autostartRequested, fetchOverview, initialBatchSize, loadBatch, userId]);

  useEffect(() => {
    if (!userId || !batch || phase !== "answering") return;
    writeDraft(userId, batch.group_id, {
      answers,
      currentIndex,
      savedAtMs: Date.now(),
    });
  }, [answers, batch, currentIndex, phase, userId]);

  useEffect(() => {
    if (!lastMastered) return;
    const timer = window.setTimeout(() => setLastMastered(null), 6000);
    return () => window.clearTimeout(timer);
  }, [lastMastered]);

  const currentQuestion = batch?.questions[currentIndex] ?? null;
  const answeredCount = useMemo(
    () => (batch?.questions ?? []).filter((question) => (answers[question.question_id] ?? "").trim()).length,
    [answers, batch],
  );
  const remainingAfter = Math.max(
    0,
    (overview?.today_remaining_count ?? batch?.questions.length ?? 0) -
      (gradeResponse?.results.filter((result) => result.success).length ?? 0),
  );
  const answersLocked = Boolean(pendingPayload);

  const changeAnswer = (questionId: number, value: string) => {
    if (answersLocked || conflictRefreshRequired) return;
    setAnswers((current) => ({ ...current, [questionId]: value }));
    if (submitError) setSubmitError("");
  };

  const submitBatch = async () => {
    if (!batch || submittingRef.current || conflictRefreshRequired) return;
    let payload = pendingPayload;
    if (!payload) {
      const finishedAtMs = Date.now();
      payload = buildReviewGradePayload({
        questions: batch.questions,
        answers,
        groupId: batch.group_id,
        batchNo: batch.batch_no,
        startedAtMs: startedAtRef.current ?? finishedAtMs,
        finishedAtMs,
      });
      if (payload.reviews.length === 0) {
        setToast({ message: "请至少作答一道题再提交。", tone: "danger" });
        return;
      }
      setPendingPayload(payload);
    }
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError("");
    try {
      const response = await learnerPost<ReviewGradeResponse>("/review/grade-batch", payload, {
        timeoutMs: 120_000,
      });
      setPendingPayload(null);
      setGradeResponse(response);
      setConflictRefreshRequired(
        response.results.some((result) => !result.success && result.refresh_required),
      );
      setGradeAnswers(answers);
      if (userId && batch) removeDraft(userId, batch.group_id);
      setPhase("feedback");
      if (userId != null) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["learner", userId, "wrong-questions"] }),
          queryClient.invalidateQueries({ queryKey: ["learner", userId, "wrong-stats"] }),
          queryClient.invalidateQueries({ queryKey: ["learner", userId, "wrong-task-flow"] }),
          queryClient.invalidateQueries({ queryKey: ["learner", userId, "review-today"] }),
        ]);
      }
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 400 || err.status === 409)
      ) {
        setPendingPayload(null);
        setConflictRefreshRequired(true);
        setSubmitError("本次复习任务状态已变化，请刷新后领取最新题目；已成功题目不会重复计入。");
      } else {
        setSubmitError(
          getErrorMessage(err) ||
            "提交未确认，网络恢复后请重试同一份提交；重试不会重复计入。",
        );
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const continueAfterFeedback = async () => {
    if (busy) return;
    setBusy(true);
    setPendingPayload(null);
    setSubmitError("");
    setConflictRefreshRequired(false);
    try {
      const freshOverview = await fetchOverview();
      setOverview(freshOverview);
      if (freshOverview.today_remaining_count > 0) {
        await loadBatch(batchSize, freshOverview);
      } else {
        const result = await learnerGet<ReviewTodayResult>("/review/today/result");
        setTodayResult(result);
        setPhase("result");
      }
    } catch (err) {
      setToast({ message: getErrorMessage(err), tone: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const refreshAfterConflict = async () => {
    if (busy) return;
    if (userId && batch) removeDraft(userId, batch.group_id);
    await continueAfterFeedback();
  };

  const confirmMaster = async () => {
    if (!masterTarget || !userId || masterBusy) return;
    setMasterBusy(true);
    try {
      const result = await learnerPost<MasterResponse>(
        `/review/${masterTarget.schedule_id}/master`,
      );
      const masteredId = masterTarget.question_id;
      const serverTaskActive = result.active !== false;
      const changedByThisRequest = serverTaskActive && result.changed !== false;
      const nextQuestions =
        batch?.questions.filter((question) => question.question_id !== masteredId) ?? [];
      setBatch((current) => {
        if (!current) return current;
        const questions = current.questions.filter((question) => question.question_id !== masteredId);
        return { ...current, questions, batch_size: questions.length };
      });
      setAnswers((current) => {
        const next = { ...current };
        delete next[masteredId];
        return next;
      });
      setCurrentIndex((index) => Math.min(index, Math.max(0, nextQuestions.length - 1)));
      setLastMastered(changedByThisRequest ? masterTarget.schedule_id : null);
      setMasterTarget(null);
      setToast({
        message: changedByThisRequest
          ? "已标记掌握，可撤销；再次答错会重新加入复习。"
          : serverTaskActive
            ? "题目状态已同步，无需重复操作。"
            : "该题已移出复习计划。",
        tone: "success",
      });
      const freshOverview = await fetchOverview();
      setOverview(freshOverview);
      if (nextQuestions.length === 0) setPhase("overview");
    } catch (err) {
      setToast({ message: getErrorMessage(err), tone: "danger" });
    } finally {
      setMasterBusy(false);
    }
  };

  const undoMaster = async () => {
    if (!lastMastered) return;
    try {
      const result = await learnerPost<MasterResponse>(`/review/${lastMastered}/unmaster`);
      setLastMastered(null);
      if (result.active === false) {
        setToast({ message: "该题已移出复习计划，无法撤销。", tone: "danger" });
        await startReview(batchSize);
        return;
      }
      setToast({ message: "已撤销掌握，题目已恢复复习资格。", tone: "success" });
      await startReview(batchSize);
    } catch (err) {
      setToast({ message: getErrorMessage(err), tone: "danger" });
    }
  };

  if (phase === "loading") {
    return (
      <div className="grid min-h-[60dvh] place-items-center text-sm text-muted-foreground" role="status">
        <span className="inline-flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          正在整理今日复习…
        </span>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="space-y-5">
        <LearnerPageHeader eyebrow="今日复习" title="今天的复习计划暂时打不开" />
        <LearnerSurface>
          <LearnerEmpty
            icon={<Clock3 className="h-4 w-4" aria-hidden="true" />}
            title="加载失败"
            description={error || "请检查网络后重试。"}
            action={
              <Button type="button" onClick={() => void startReview(batchSize)}>
                重新加载
              </Button>
            }
          />
        </LearnerSurface>
      </div>
    );
  }

  if (phase === "overview" || !overview) {
    const due = overview?.today_due_count ?? 0;
    const remaining = overview?.today_remaining_count ?? 0;
    const completed = overview?.today_completed_count ?? 0;
    const progress = due > 0 ? Math.round((completed / due) * 100) : 0;
    const budgetDisplay = overview ? reviewBudgetDisplay(overview) : null;
    return (
      <div className="space-y-5">
        <LearnerPageHeader
          eyebrow="今日复习"
          title={remaining > 0 ? "把今天该复习的题做完" : completed > 0 ? "今天的复习已完成" : "今天没有到期复习"}
          description="按逾期、薄弱知识点和到期顺序领取；建议预算只是软提示，积压题可以继续做。"
          actions={
            <Link
              href="/mistakes"
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              返回错题本
            </Link>
          }
        />
        <LearnerSurface>
          <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div>
              <div className="flex items-end gap-3">
                <p className="text-[56px] font-medium leading-none tracking-[-0.05em] tabular-nums text-foreground">
                  {remaining}
                </p>
                <p className="pb-2 text-sm text-muted-foreground">道待复习</p>
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                今日进度 {completed} / {due} 道 · 预计 {overview?.estimated_minutes ?? 0} 分钟
              </p>
              <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border/60 pt-4 sm:grid-cols-4">
                <OverviewStat label="今日到期" value={overview?.today_new_due_count ?? 0} />
                <OverviewStat label="已逾期" value={overview?.today_overdue_count ?? 0} />
                <OverviewStat label="剩余批次" value={overview?.remaining_batch_count ?? 0} />
                <OverviewStat label="建议先做" value={budgetDisplay?.recommended ?? 0} />
              </dl>
              {budgetDisplay?.note ? (
                <p className="mt-4 rounded-xl border border-border/60 bg-secondary/30 px-3 py-2 text-xs leading-5 text-muted-foreground">
                  {budgetDisplay.note}
                </p>
              ) : null}
              {overview?.plan_expired ? (
                <p className="mt-3 rounded-xl border border-warning-foreground/25 bg-warning-light px-3 py-2 text-xs text-warning-foreground">
                  目标考试日期已过，复习预算已安全回退为每日 40 道软建议；请在个人计划中更新考期。
                </p>
              ) : null}
              {overview?.priority_note ? (
                <p className="mt-3 text-xs leading-5 text-muted-foreground">{overview.priority_note}</p>
              ) : null}
            </div>
            <div className="rounded-2xl border border-border/60 bg-secondary/20 p-4">
              <p className="text-xs font-medium text-foreground">
                {overview ? reviewExamPhaseLabel(overview.exam_phase) : "复习计划"}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {overview?.days_to_exam != null
                  ? `距目标考期 ${overview.days_to_exam} 天${overview.plan_target_date ? `（${overview.plan_target_date}）` : ""}`
                  : "尚未设置目标考期，按普通到期节奏复习。"}
              </p>
              <div className="mt-4">
                <p className="mb-2 text-[11px] text-muted-foreground">每组题数</p>
                <LearnerSegmented
                  ariaLabel="选择每组复习题数"
                  value={batchSize}
                  onChange={(value) => setBatchSize(normalizeReviewBatchSize(value))}
                  items={REVIEW_BATCH_OPTIONS.map((value) => ({ value, label: `${value} 道` }))}
                  fullWidth
                />
              </div>
              <Button
                type="button"
                className="mt-4 w-full"
                onClick={() => void startReview(batchSize)}
                disabled={remaining <= 0 || busy}
              >
                {busy ? "正在准备题目…" : completed > 0 ? "继续今日复习" : "开始今日复习"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              {remaining <= 0 ? (
                <Link href="/practice" className="mt-3 block text-center text-xs text-primary hover:underline">
                  去练习新题
                </Link>
              ) : null}
            </div>
          </div>
        </LearnerSurface>
        <MessageToast message={toast?.message ?? null} tone={toast?.tone} onClose={() => setToast(null)} />
      </div>
    );
  }

  if (phase === "result") {
    const result = todayResult;
    const accuracy = result ? Math.round(result.accuracy * 100) : 0;
    return (
      <div className="space-y-5">
        <LearnerPageHeader eyebrow="今日复习" title="今日复盘完成" description="结果只统计真实提交的复习记录，未作答题目不会计入正确率。" />
        <LearnerSurface>
          <div className="grid gap-5 p-5 sm:grid-cols-4 sm:p-6">
            <OverviewStat label="完成" value={`${result?.today_completed_count ?? 0} / ${result?.today_due_count ?? 0}`} />
            <OverviewStat label="正确" value={result?.correct_count ?? 0} />
            <OverviewStat label="错误" value={result?.wrong_count ?? 0} />
            <OverviewStat label="正确率" value={`${accuracy}%`} />
          </div>
          <div className="border-t border-border/60 px-5 py-4 text-xs text-muted-foreground sm:px-6">
            {result?.mastered_count ? `手动掌握 ${result.mastered_count} 道 · ` : ""}
            明日预计到期 {result?.tomorrow_due_count ?? 0} 道。
          </div>
          <div className="flex flex-wrap gap-2 border-t border-border/60 px-5 py-4 sm:px-6">
            <Link href="/mistakes" className="inline-flex h-10 items-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium hover:bg-accent">
              返回错题本
            </Link>
            <Link href="/practice" className="inline-flex h-10 items-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover">
              去练习新题
            </Link>
          </div>
        </LearnerSurface>
      </div>
    );
  }

  if (phase === "feedback" && gradeResponse && batch) {
    return (
      <div className="space-y-5">
        <LearnerPageHeader
          eyebrow="今日复习"
          title="本组复盘"
          description="答错的题会回到次日巩固；答对的题按记忆阶段延长间隔，不会用规则分冒充记忆概率。"
        />
        <LearnerSurface>
          <ReviewFeedback
            results={gradeResponse.results}
            questions={batch.questions}
            answers={gradeAnswers}
            remainingAfter={remainingAfter}
            busy={busy}
            needsRefresh={conflictRefreshRequired}
            onContinue={() => void continueAfterFeedback()}
            onRefresh={() => void refreshAfterConflict()}
          />
        </LearnerSurface>
        <MessageToast message={toast?.message ?? null} tone={toast?.tone} onClose={() => setToast(null)} />
      </div>
    );
  }

  if (!batch || !currentQuestion) {
    return (
      <LearnerEmpty
        title="本组题目已处理"
        description="请刷新今日复习查看最新任务。"
        action={<Button onClick={() => void startReview(batchSize)}>刷新任务</Button>}
      />
    );
  }

  return (
    <div className="space-y-5">
      <LearnerPageHeader
        eyebrow="今日复习"
        title="按节奏完成这一组"
        description="提交后才会写入复习记录；未作答的题保留在待复习队列。"
        actions={
          <Button type="button" variant="secondary" size="sm" onClick={() => setPhase("overview")}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            返回概览
          </Button>
        }
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <LearnerSurface>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-5 py-3 text-xs text-muted-foreground sm:px-6">
            <span>
              第 {batch.batch_no} / {batch.total_batch_count} 组 · 第 {currentIndex + 1} / {batch.questions.length} 题
            </span>
            <span>今日已完成 {batch.today_completed_count} / {batch.today_due_count} 道</span>
          </div>
          <div className="px-5 py-5 sm:px-6">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {currentQuestion.subject_name ? (
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
                  {currentQuestion.subject_name}
                </span>
              ) : null}
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
                {currentQuestion.review_stage === "maintenance" ? "低频维护" : "记忆巩固"} · 第 {currentQuestion.repetitions + 1} 阶段
              </span>
              {currentQuestion.priority_reason ? (
                <span className="text-[11px] text-muted-foreground">{currentQuestion.priority_reason}</span>
              ) : null}
            </div>
            <div className="text-sm leading-7 text-foreground">
              <QuestionContentRenderer
                content={currentQuestion.content}
                fallbackText={currentQuestion.stem}
                showTableMetadata
                preserveCodeText
              />
            </div>
            <QuestionImageList images={currentQuestion.image_url} content={currentQuestion.content} className="mt-3" />
            <div className="mt-4">
              <PracticeQuestionInput
                question={reviewQuestionAsPracticeQuestion(currentQuestion)}
                answer={answers[currentQuestion.question_id] ?? ""}
                onChange={(value) => changeAnswer(currentQuestion.question_id, value)}
                disabled={submitting || answersLocked || conflictRefreshRequired}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-5 py-4 sm:px-6">
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={currentIndex === 0 || submitting}
                onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))}
              >
                上一题
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={currentIndex >= batch.questions.length - 1 || submitting}
                onClick={() => setCurrentIndex((index) => Math.min(batch.questions.length - 1, index + 1))}
              >
                下一题
              </Button>
            </div>
            <Button
              type="button"
              onClick={() => void submitBatch()}
              disabled={submitting || conflictRefreshRequired || answeredCount === 0}
            >
              {submitting ? "正在提交…" : `提交本组（已答 ${answeredCount} 道）`}
            </Button>
          </div>
        </LearnerSurface>
        <aside className="space-y-3">
          <LearnerSurface className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>答题卡</span>
              <span>{answeredCount} / {batch.questions.length}</span>
            </div>
            <div className="mt-3 grid grid-cols-5 gap-1.5">
              {batch.questions.map((question, index) => {
                const answered = Boolean((answers[question.question_id] ?? "").trim());
                return (
                  <button
                    key={`${question.schedule_id}-${question.question_id}`}
                    type="button"
                    aria-label={`第 ${index + 1} 题${answered ? "已作答" : "未作答"}`}
                    aria-current={index === currentIndex || undefined}
                    onClick={() => setCurrentIndex(index)}
                    className={`grid h-8 place-items-center rounded-lg border text-xs tabular-nums ${
                      index === currentIndex
                        ? "border-primary bg-primary text-primary-foreground"
                        : answered
                          ? "border-success/35 bg-success-light text-success"
                          : "border-border bg-card text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {index + 1}
                  </button>
                );
              })}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-4 w-full justify-start"
              onClick={() => setMasterTarget(currentQuestion)}
              disabled={submitting || answersLocked || conflictRefreshRequired}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              标记这道题已掌握
            </Button>
          </LearnerSurface>
          {submitError ? (
            <LearnerSurface className="p-4">
              <p className="text-xs leading-5 text-destructive">{submitError}</p>
              <Button
                type="button"
                size="sm"
                className="mt-3 w-full"
                onClick={() =>
                  void (conflictRefreshRequired
                    ? refreshAfterConflict()
                    : submitBatch())
                }
                disabled={submitting}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {conflictRefreshRequired ? "刷新任务" : "重试同一份提交"}
              </Button>
            </LearnerSurface>
          ) : null}
          <LearnerSurface className="p-4 text-[11px] leading-5 text-muted-foreground">
            <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Target className="h-3.5 w-3.5" aria-hidden="true" />
              本次复习说明
            </p>
            <p className="mt-2">
              答对后按 1 / 2 / 4 天巩固，之后按实际作答间隔延长；答错次日再来。掌握度是阶段估算，不是记忆概率。
            </p>
          </LearnerSurface>
        </aside>
      </div>
      <MessageToast message={toast?.message ?? null} tone={toast?.tone} onClose={() => setToast(null)} />
      {lastMastered ? (
        <div className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-xl border border-border bg-card px-4 py-2 text-xs shadow-lg">
          已标记掌握
          <button type="button" className="ml-3 font-medium text-primary hover:underline" onClick={() => void undoMaster()}>
            撤销
          </button>
        </div>
      ) : null}
      <ConfirmDialog
        open={masterTarget != null}
        title="标记为已掌握？"
        description="保留错题记录；再次答错时会重新加入复习。"
        confirmText="确认掌握"
        loading={masterBusy}
        onConfirm={() => void confirmMaster()}
        onCancel={() => setMasterTarget(null)}
      />
    </div>
  );
}
