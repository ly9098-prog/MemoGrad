"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, RotateCcw, Trash2 } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MathFormula } from "@/components/ui/math-formula";
import { QuestionContentRenderer } from "@/components/question-content-renderer";
import {
  MultiBlankQuestionOptions,
  QuestionOptions,
} from "@/components/question-options";
import { QuestionAnswerDisplay } from "@/app/(admin)/questions/components/question-answer-display";
import { QuestionAnalysis } from "@/components/questions/question-analysis";
import { StatusBadge } from "@/components/status-badge";
import { learnerGet } from "@/lib/learner/api";
import { resolveAssetUrl } from "@/lib/asset-url";
import { useAuthStore } from "@/lib/auth/auth-store";
import type {
  WrongQuestionBatchAction,
  WrongQuestionItem,
} from "@/lib/api/learner-types";
import {
  normalizeQuestionOptions,
  resolveQuestionBlankOptionGroups,
  resolveQuestionOptions,
} from "@/lib/question-options";
import {
  errorTypeLabel,
  formatMasteryPercent,
  formatReviewDue,
  masteryStatus,
  masteryStatusLabel,
  masteryTone,
  wrongQuestionText,
} from "@/lib/learner/mistakes";

export function MistakeDetailDrawer({
  wrongId,
  open,
  onClose,
  onAction,
  onRedo,
  actionLoading,
}: {
  wrongId: number | null;
  open: boolean;
  onClose: () => void;
  onAction: (action: WrongQuestionBatchAction, ids: number[]) => Promise<boolean>;
  onRedo: (item: WrongQuestionItem) => void;
  actionLoading: boolean;
}) {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const detail = useQuery({
    queryKey: ["learner", userId, "wrong-question", wrongId],
    queryFn: () =>
      learnerGet<WrongQuestionItem>(`/wrong-questions/${wrongId}`),
    enabled: open && wrongId != null && userId != null,
    staleTime: 15_000,
  });

  const item = detail.data ?? null;
  const status = item ? masteryStatus(item) : "unmastered";

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title="错题详情"
        ariaLabel="错题详情"
        className="sm:max-w-2xl"
      >
        {detail.isLoading ? (
          <div className="space-y-3">
            <div className="h-6 w-40 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            <div className="h-32 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
            <div className="h-24 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
          </div>
        ) : detail.isError || !item ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">
            错题详情加载失败，请关闭后重试。
          </div>
        ) : (
          <div className="space-y-4">
            <section className="rounded-xl border border-border bg-secondary/30 p-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <StatusBadge tone={masteryTone(status)} variant="compact">
                  {masteryStatusLabel(status)}
                </StatusBadge>
                <span>{errorTypeLabel(item.error_type)}</span>
                {item.subject_name ? <span>{item.subject_name}</span> : null}
                <span>错 {item.wrong_count} 次</span>
                <span>复习 {item.review_record_count ?? item.review_count} 次</span>
                <span>{formatReviewDue(item.next_review_at)}</span>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-card px-3 py-2">
                  <p className="text-[10px] text-muted-foreground">我的答案</p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {item.wrong_answer ? (
                      <MathFormula text={item.wrong_answer} />
                    ) : (
                      "—"
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-card px-3 py-2">
                  <p className="text-[10px] text-muted-foreground">掌握度</p>
                  <p className="mt-1 text-sm font-medium tabular-nums text-foreground">
                    {formatMasteryPercent(item.mastery_percent)}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onRedo(item)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-primary/25 bg-accent px-3 text-xs font-medium text-accent-foreground transition-colors hover:bg-accent/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  重练这道题
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() =>
                    void onAction(
                      item.is_mastered ? "unmark_mastered" : "mark_mastered",
                      [item.id],
                    )
                  }
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  {item.is_mastered ? "取消掌握" : "标记已掌握"}
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => setConfirmRemove(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-destructive/30 bg-card px-3 text-xs font-medium text-destructive transition-colors hover:bg-destructive-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  移出错题本
                </button>
              </div>
            </section>

            <div className="space-y-4 rounded-xl border border-border bg-card px-4 py-4">
              <section>
                <h3 className="text-xs font-semibold text-muted-foreground">
                  题干
                </h3>
                <div className="mt-2 whitespace-pre-wrap text-sm leading-7 text-foreground">
                  <QuestionContentRenderer
                    content={item.content ?? {}}
                    fallbackText={wrongQuestionText(item.content)}
                    showTableMetadata
                    preserveCodeText
                  />
                </div>
                {item.image_url?.length ? (
                  <div className="mt-3 grid gap-2">
                    {item.image_url.map((raw, index) => {
                      const rawUrl =
                        typeof raw === "string"
                          ? raw
                          : raw && typeof raw === "object"
                            ? String(
                                (raw as Record<string, unknown>).url ??
                                  (raw as Record<string, unknown>).src ??
                                  "",
                              )
                            : "";
                      const src = resolveAssetUrl(rawUrl);
                      if (!src) return null;
                      return (
                        // eslint-disable-next-line @next/next/no-img-element -- legacy question images
                        <img
                          key={`${src}-${index}`}
                          src={src}
                          alt={`题目图片 ${index + 1}`}
                          className="max-h-80 max-w-full rounded-lg border border-border/60 object-contain"
                        />
                      );
                    })}
                  </div>
                ) : null}
              </section>

              <section className="border-t border-border pt-3">
                <h3 className="text-xs font-semibold text-muted-foreground">
                  选项
                </h3>
                <div className="mt-2">
                  {item.question_type === "multi_blank_choice" ||
                  item.question_type === "multi_blank_multiple_choice" ? (
                    <MultiBlankQuestionOptions
                      groups={resolveQuestionBlankOptionGroups(item as unknown as Record<string, unknown>)}
                    />
                  ) : (
                    <QuestionOptions
                      options={normalizeQuestionOptions(
                        resolveQuestionOptions(
                          item as unknown as Record<string, unknown>,
                        ),
                      )}
                    />
                  )}
                </div>
              </section>

              <section className="border-t border-border pt-3">
                <h3 className="text-xs font-semibold text-muted-foreground">
                  正确答案
                </h3>
                <div className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-border bg-secondary/40 px-3 py-2 text-sm font-semibold text-foreground">
                  <QuestionAnswerDisplay
                    questionType={item.question_type ?? "single_choice"}
                    answer={item.answer}
                  />
                </div>
              </section>

              <section className="border-t border-border pt-3">
                <h3 className="text-xs font-semibold text-muted-foreground">
                  解析
                </h3>
                <div className="mt-2 text-sm leading-7 text-foreground">
                  <QuestionAnalysis value={item.analysis} />
                </div>
              </section>

              {item.knowledge_points?.length ? (
                <section className="border-t border-border pt-3">
                  <h3 className="text-xs font-semibold text-muted-foreground">
                    知识点
                  </h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.knowledge_points.map((point, index) => {
                      const label =
                        typeof point === "string"
                          ? point
                          : point && typeof point === "object"
                            ? String(
                                (point as Record<string, unknown>).name ??
                                  (point as Record<string, unknown>).knowledge_point ??
                                  "",
                              )
                            : "";
                      if (!label) return null;
                      return (
                        <span
                          key={`${label}-${index}`}
                          className="rounded-full border border-border bg-secondary/40 px-2 py-1 text-[11px] text-muted-foreground"
                        >
                          {label}
                        </span>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={confirmRemove}
        title="移出错题本？"
        description="移出后这道题不再出现在错题本中，历史练习记录仍会保留。"
        confirmText="移出"
        danger
        loading={actionLoading}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => {
          if (!item) return;
          setConfirmRemove(false);
          void onAction("remove_from_book", [item.id]).then((ok) => {
            if (ok) onClose();
          });
        }}
      />
    </>
  );
}