"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
} from "lucide-react";
import type {
  LearnerSubjectNode,
  WrongQuestionFilters,
} from "@/lib/api/learner-types";
import {
  buildDefaultExportTitle,
  exportFileFormatLabel,
  exportStatusLabel,
  exportTaskResultMessage,
  MISTAKES_EXPORT_MAX_SELECTED,
  type MistakesExportFileFormat,
  type MistakesExportRangeType,
} from "@/lib/learner/mistakes-export";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useMistakesExport } from "./use-mistakes-export";

export type MistakesExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: WrongQuestionFilters;
  subjects: readonly LearnerSubjectNode[];
  selectedIds: readonly number[];
  onError?: (message: string) => void;
};

const FORMAT_OPTIONS: Array<{
  value: MistakesExportFileFormat;
  label: string;
  hint: string;
}> = [
  { value: "pdf", label: "PDF", hint: "适合打印与平板阅读" },
  { value: "docx", label: "Word", hint: "可继续编辑排版" },
];

export function MistakesExportDialog({
  open,
  onOpenChange,
  filters,
  subjects,
  selectedIds,
  onError,
}: MistakesExportDialogProps) {
  const exportState = useMistakesExport({ filters, subjects, selectedIds });
  const { loadCapabilities, refreshPreview, reset } = exportState;
  const [rangeType, setRangeType] =
    useState<MistakesExportRangeType>("filtered");
  const [fileFormat, setFileFormat] =
    useState<MistakesExportFileFormat>("pdf");
  const [title, setTitle] = useState(() => buildDefaultExportTitle());
  const wasOpenRef = useRef(false);

  const capabilities = exportState.capabilities;
  const hasSelection = selectedIds.length > 0;
  const pdfEnabled = capabilities?.pdf_enabled !== false;
  const docxEnabled = capabilities?.docx_enabled === true;
  const exportEnabled =
    capabilities?.export_enabled === true &&
    !exportState.capabilitiesError &&
    !exportState.capabilitiesLoading;
  const maxQuestions = capabilities?.max_question_count ?? 100;
  const effectiveFormat =
    fileFormat === "docx" && docxEnabled ? "docx" : "pdf";
  const formatAvailable =
    effectiveFormat === "pdf" ? pdfEnabled : docxEnabled;
  const busy = exportState.isBusy;
  const completed = exportState.state === "completed";
  const failed = exportState.state === "failed";
  const count = exportState.previewCount;
  const overLimit = count != null && count > maxQuestions;
  const canExport =
    exportEnabled &&
    formatAvailable &&
    !busy &&
    !completed &&
    count != null &&
    count > 0 &&
    !overLimit &&
    (rangeType === "filtered" || hasSelection);

  useEffect(() => {
    if (!open) return;
    loadCapabilities();
  }, [loadCapabilities, open]);

  useEffect(() => {
    if (!open) return;
    refreshPreview(rangeType);
  }, [refreshPreview, open, rangeType, filters, selectedIds.length]);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setRangeType(selectedIds.length > 0 ? "selected" : "filtered");
      setFileFormat("pdf");
      setTitle(buildDefaultExportTitle());
    }
    wasOpenRef.current = open;
  }, [open, selectedIds.length]);

  const visibleError =
    exportState.error ||
    exportState.capabilitiesError ||
    exportState.previewError;

  useEffect(() => {
    if (!visibleError || !onError) return;
    if (exportState.state === "failed" || exportState.capabilitiesError) {
      onError(visibleError);
    }
  }, [exportState.capabilitiesError, exportState.state, onError, visibleError]);

  const previewText = useMemo(() => {
    if (exportState.previewLoading) return "正在预估题数…";
    if (count == null) return "题数待确认";
    return `${count} 道题`;
  }, [count, exportState.previewLoading]);

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-lg"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogTitle>导出错题</DialogTitle>
        <DialogDescription>
          生成 PDF 或 Word 文件，可包含题目、答案与解析。文件生成后可再次下载。
        </DialogDescription>

        <div className="mt-5 space-y-4">
          <fieldset className="min-w-0">
            <legend className="text-[11px] font-medium text-muted-foreground">
              导出范围
            </legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={rangeType === "filtered"}
                disabled={busy || completed}
                onClick={() => setRangeType("filtered")}
                className={`rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${
                  rangeType === "filtered"
                    ? "border-primary/45 bg-accent/40"
                    : "border-border/70 bg-card hover:border-primary/30"
                }`}
              >
                <span className="block text-[13px] font-medium text-foreground">
                  当前筛选
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  按科目、错因、知识点和日期导出
                </span>
              </button>
              <button
                type="button"
                aria-pressed={rangeType === "selected"}
                disabled={busy || completed || !hasSelection}
                onClick={() => setRangeType("selected")}
                className={`rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${
                  rangeType === "selected"
                    ? "border-primary/45 bg-accent/40"
                    : "border-border/70 bg-card hover:border-primary/30"
                }`}
              >
                <span className="block text-[13px] font-medium text-foreground">
                  已选 {selectedIds.length} 题
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  {hasSelection
                    ? `最多可导出 ${MISTAKES_EXPORT_MAX_SELECTED} 题`
                    : "先在列表中勾选错题"}
                </span>
              </button>
            </div>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="text-[11px] font-medium text-muted-foreground">
              文件格式
            </legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {FORMAT_OPTIONS.map((option) => {
                const enabled =
                  option.value === "pdf" ? pdfEnabled : docxEnabled;
                const active = fileFormat === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    disabled={!enabled || busy || completed}
                    onClick={() => setFileFormat(option.value)}
                    className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55 ${
                      active
                        ? "border-primary/45 bg-accent/40"
                        : "border-border/70 bg-card hover:border-primary/30"
                    }`}
                  >
                    <FileText
                      className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-foreground">
                        {option.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                        {enabled ? option.hint : "当前暂未开放"}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="mistakes-export-title"
              className="block text-[11px] font-medium text-muted-foreground"
            >
              文件标题
            </label>
            <Input
              id="mistakes-export-title"
              value={title}
              maxLength={120}
              disabled={busy || completed}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="错题本-YYYY-MM-DD"
              className="mt-1.5 h-10"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-secondary/25 px-3.5 py-3 text-[11px] leading-5">
            <span className="text-muted-foreground">
              预计导出
              <span className="ms-1 font-medium tabular-nums text-foreground">
                {previewText}
              </span>
            </span>
            <span className="tabular-nums text-muted-foreground">
              单次上限 {maxQuestions} 题
              {capabilities?.retention_days
                ? ` · 保留 ${capabilities.retention_days} 天`
                : ""}
            </span>
          </div>

          {exportEnabled && !formatAvailable ? (
            <p role="alert" className="text-xs leading-5 text-destructive">
              当前选择的格式暂未开放，请切换其他格式。
            </p>
          ) : null}

          {overLimit ? (
            <p role="alert" className="text-xs leading-5 text-destructive">
              当前范围共 {count} 道，超过单次上限 {maxQuestions} 道，请缩小筛选范围或减少选择。
            </p>
          ) : null}

          {visibleError ? (
            <p role="alert" className="text-xs leading-5 text-destructive">
              {visibleError}
            </p>
          ) : null}

          {exportState.task ? (
            <div className="rounded-xl border border-border/60 bg-card px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  {completed ? (
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-success"
                      aria-hidden="true"
                    />
                  ) : failed ? (
                    <AlertCircle
                      className="h-3.5 w-3.5 text-destructive"
                      aria-hidden="true"
                    />
                  ) : (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin text-primary motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  )}
                  {exportStatusLabel(exportState.task.status)}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {exportFileFormatLabel(exportState.task.file_format)} ·{" "}
                  {exportState.task.total_count} 题
                </span>
              </div>
              <p
                role={failed ? "alert" : "status"}
                className={`mt-1.5 text-[11px] leading-5 ${
                  failed ? "text-destructive" : "text-muted-foreground"
                }`}
              >
                {exportTaskResultMessage(exportState.task)}
              </p>
              {completed ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-2.5"
                  disabled={busy}
                  onClick={() => void exportState.redownload()}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  重新下载
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border/60 pt-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => handleOpenChange(false)}
            >
              {completed ? "完成" : "取消"}
            </Button>
            <Button
              type="button"
              disabled={!canExport}
              onClick={() =>
                void exportState.startExport({
                  rangeType,
                  fileFormat: effectiveFormat,
                  title,
                })
              }
            >
              {busy ? (
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              {exportState.state === "creating"
                ? "正在创建…"
                : exportState.state === "polling"
                  ? "正在生成…"
                  : exportState.state === "downloading"
                    ? "正在下载…"
                    : completed
                      ? "已导出"
                      : "导出"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
