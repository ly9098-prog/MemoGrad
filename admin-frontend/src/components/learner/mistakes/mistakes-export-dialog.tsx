"use client";

import { useEffect, useMemo, useState } from "react";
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
  buildMistakesExportConfig,
  buildMistakesExportFilters,
  exportFileFormatLabel,
  exportStatusLabel,
  exportTaskResultMessage,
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
import { MISTAKES_EXPORT_DEFAULT_LAYOUT } from "@/lib/learner/mistakes-export-options";
import { MistakesExportSettings } from "./mistakes-export-settings";
import styles from "./mistakes-export.module.css";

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
  { value: "pdf", label: "PDF", hint: "适合阅读与打印" },
  { value: "docx", label: "Word", hint: "便于修改排版" },
];

export function MistakesExportDialog(props: MistakesExportDialogProps) {
  if (!props.open) return null;
  return <MistakesExportForm {...props} />;
}

function MistakesExportForm({
  open,
  onOpenChange,
  filters,
  subjects,
  selectedIds,
  onError,
}: MistakesExportDialogProps) {
  const [layout, setLayout] = useState(MISTAKES_EXPORT_DEFAULT_LAYOUT);
  const exportState = useMistakesExport({ filters, subjects, selectedIds, layout });
  const { loadCapabilities, refreshPreview, reset } = exportState;
  const [rangeType, setRangeType] = useState<MistakesExportRangeType>(
    () => buildMistakesExportConfig({ filters, subjects, selectedIds }).range_type,
  );
  const [fileFormat, setFileFormat] =
    useState<MistakesExportFileFormat>("pdf");
  const [title, setTitle] = useState(() => buildDefaultExportTitle());
  const hasActiveFilters = Object.keys(buildMistakesExportFilters(filters, subjects)).length > 0;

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
    !exportState.previewLoading &&
    !exportState.previewError &&
    count > 0 &&
    !overLimit &&
    (rangeType !== "selected" || hasSelection) &&
    (rangeType !== "filtered" || hasActiveFilters);

  useEffect(() => {
    if (!open) return;
    loadCapabilities();
  }, [loadCapabilities, open]);

  useEffect(() => {
    if (!open) return;
    refreshPreview(rangeType);
  }, [refreshPreview, open, rangeType, filters, selectedIds.length]);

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
    if (busy) return;
    if (!next) reset();
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={"admin-content-theme " + styles.dialog}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <header className={styles.header}>
          <DialogTitle className={styles.heading}>导出错题</DialogTitle>
          <DialogDescription className={styles.description}>
            选择题目范围与版式，生成适合复习的练习文件。
          </DialogDescription>
        </header>

        <div className={styles.body}>
          <div className={styles.basics}>
            <div>
              <label htmlFor="mistakes-export-title" className={styles.sectionTitle}>文件标题</label>
              <Input
                id="mistakes-export-title"
                value={title}
                maxLength={120}
                disabled={busy || completed}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="错题巩固练习"
                className={styles.titleInput}
              />
            </div>

            <fieldset className={styles.fieldset}>
              <legend className={styles.sectionTitle}>导出范围</legend>
              <div className={styles.rangeOptions}>
                <button
                  type="button"
                  aria-pressed={rangeType === "all"}
                  disabled={busy || completed}
                  onClick={() => setRangeType("all")}
                  className={styles.rangeOption}
                >
                  <span className={styles.choiceIndicator} aria-hidden="true" />
                  <span>
                    <span className={styles.choiceTitle}>全部错题</span>
                    <span className={styles.choiceDescription}>导出错题本中的全部题目</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={rangeType === "filtered"}
                  disabled={busy || completed || !hasActiveFilters}
                  onClick={() => setRangeType("filtered")}
                  className={styles.rangeOption}
                >
                  <span className={styles.choiceIndicator} aria-hidden="true" />
                  <span>
                    <span className={styles.choiceTitle}>当前筛选结果</span>
                    <span className={styles.choiceDescription}>
                      {hasActiveFilters ? "沿用搜索关键词、科目、错因等筛选" : "当前没有筛选条件"}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={rangeType === "selected"}
                  disabled={busy || completed || !hasSelection}
                  onClick={() => setRangeType("selected")}
                  className={styles.rangeOption}
                >
                  <span className={styles.choiceIndicator} aria-hidden="true" />
                  <span>
                    <span className={styles.choiceTitle}>已选 {selectedIds.length} 题</span>
                    <span className={styles.choiceDescription}>
                      {hasSelection ? "仅导出列表中勾选的题目" : "先在列表中勾选错题"}
                    </span>
                  </span>
                </button>
              </div>
            </fieldset>

            <fieldset className={styles.fieldset}>
              <legend className={styles.sectionTitle}>文件格式</legend>
              <div className={styles.formatOptions}>
                {FORMAT_OPTIONS.map((option) => {
                  const enabled = option.value === "pdf" ? pdfEnabled : docxEnabled;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={fileFormat === option.value}
                      disabled={!enabled || busy || completed}
                      onClick={() => setFileFormat(option.value)}
                      className={styles.formatOption}
                    >
                      <span className={styles.formatLabel}>
                        <FileText className="h-4 w-4" aria-hidden="true" />
                        {option.label}
                      </span>
                      <span className={styles.choiceDescription}>
                        {enabled ? option.hint : "当前暂未开放"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <MistakesExportSettings layout={layout} onChange={setLayout} disabled={busy || completed} />

          {exportEnabled && !formatAvailable && (
            <p role="alert" className={styles.alert}>当前选择的格式暂未开放，请切换其他格式。</p>
          )}
          {overLimit && (
            <p role="alert" className={styles.alert}>
              当前范围共 {count} 道，超过单次上限 {maxQuestions} 道，请缩小筛选范围或减少选择。
            </p>
          )}
          {visibleError && <p role="alert" className={styles.alert}>{visibleError}</p>}

          {exportState.task && (
            <div className={styles.task}>
              <div className={styles.taskHeading}>
                <span className={styles.taskStatus}>
                  {completed ? (
                    <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                  ) : failed ? (
                    <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                  )}
                  {exportStatusLabel(exportState.task.status)}
                </span>
                <span className="text-muted-foreground">
                  {exportFileFormatLabel(exportState.task.file_format)} · {exportState.task.total_count} 题
                </span>
              </div>
              <p role={failed ? "alert" : "status"} className={failed ? "mt-2 text-destructive" : "mt-2 text-muted-foreground"}>
                {exportTaskResultMessage(exportState.task)}
              </p>
              {completed && (
                <Button type="button" variant="secondary" size="sm" className="mt-3" disabled={busy} onClick={() => void exportState.redownload()}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  重新下载
                </Button>
              )}
            </div>
          )}
        </div>

        <footer className={styles.footer}>
          <div className={styles.exportSummary} aria-live="polite" aria-atomic="true">
            <p className={styles.summaryCount}>
              <span>预计导出</span>
              <strong>{previewText}</strong>
            </p>
            <p className={styles.summaryLimit}>
              单次上限 {maxQuestions} 题
              {capabilities?.retention_days ? " · 保留 " + capabilities.retention_days + " 天" : ""}
            </p>
          </div>
          <div className={styles.actions}>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => handleOpenChange(false)}>
              {completed ? "完成" : "取消"}
            </Button>
            <Button
              type="button"
              className={styles.exportButton}
              disabled={!canExport}
              onClick={() => void exportState.startExport({ rangeType, fileFormat: effectiveFormat, title })}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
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
        </footer>
      </DialogContent>
    </Dialog>
  );
}
