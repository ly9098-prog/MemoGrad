"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { learnerBlob, learnerGet, learnerPost } from "@/lib/learner/api";
import type {
  LearnerSubjectNode,
  WrongQuestionFilters,
} from "@/lib/api/learner-types";
import {
  buildMistakesExportConfig,
  buildMistakesExportTaskRequest,
  isExportTerminal,
  type MistakesExportCapabilities,
  type MistakesExportFileFormat,
  type MistakesExportPreviewResponse,
  type MistakesExportRangeType,
  type MistakesExportTaskResponse,
} from "@/lib/learner/mistakes-export";
import type { MistakesExportLayout } from "@/lib/learner/mistakes-export-options";

const POLL_INTERVAL_MS = 1_500;
const MAX_POLLS = 90;

type ExportErrorMessages = {
  capabilities: string;
  preview: string;
  create: string;
  poll: string;
  download: string;
};

const DEFAULT_ERRORS: ExportErrorMessages = {
  capabilities: "导出服务暂时不可用，请稍后重试。",
  preview: "无法预估导出题数，请稍后重试。",
  create: "创建导出任务失败，请稍后重试。",
  poll: "查询导出进度失败，请稍后重试。",
  download: "下载导出文件失败，请稍后重试。",
};

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    const abort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function exportErrorText(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "登录状态已失效，请重新登录后再导出。";
    if (error.status === 403) return "当前账号暂无导出权限。";
    if (error.status === 404) return "导出文件不存在或已被清理，请重新导出。";
    if (error.status === 429) return "导出请求过于频繁，请稍后再试。";
  }
  const message = getErrorMessage(error);
  return message === "请求失败，请稍后重试" ? fallback : message;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export type MistakesExportState =
  | "idle"
  | "creating"
  | "polling"
  | "downloading"
  | "completed"
  | "failed";

export function useMistakesExport({
  filters,
  subjects,
  selectedIds,
  layout,
}: {
  filters: WrongQuestionFilters;
  subjects: readonly LearnerSubjectNode[];
  selectedIds: readonly number[];
  layout: MistakesExportLayout;
}) {
  const [capabilities, setCapabilities] =
    useState<MistakesExportCapabilities | null>(null);
  const [capabilitiesError, setCapabilitiesError] = useState<string | null>(
    null,
  );
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(false);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [task, setTask] = useState<MistakesExportTaskResponse | null>(null);
  const [state, setState] = useState<MistakesExportState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const capabilitiesAbortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const createAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const taskRef = useRef<MistakesExportTaskResponse | null>(null);

  const stopPolling = useCallback(() => {
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
  }, []);

  const stopDownload = useCallback(() => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
  }, []);

  const stopAllRequests = useCallback(() => {
    capabilitiesAbortRef.current?.abort();
    capabilitiesAbortRef.current = null;
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
    createAbortRef.current?.abort();
    createAbortRef.current = null;
    stopPolling();
    stopDownload();
  }, [stopDownload, stopPolling]);

  const finishFailed = useCallback((message: string) => {
    setError(message);
    setState("failed");
    setBusy(false);
  }, []);

  const finishCompleted = useCallback(() => {
    setState("completed");
    setBusy(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      capabilitiesAbortRef.current?.abort();
      previewAbortRef.current?.abort();
      createAbortRef.current?.abort();
      pollAbortRef.current?.abort();
      downloadAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    taskRef.current = task;
  }, [task]);

  const loadCapabilities = useCallback(async () => {
    capabilitiesAbortRef.current?.abort();
    const controller = new AbortController();
    capabilitiesAbortRef.current = controller;
    setCapabilitiesLoading(true);
    setCapabilitiesError(null);
    try {
      const response = await learnerGet<MistakesExportCapabilities>(
        "/exports/capabilities",
        undefined,
        { signal: controller.signal },
      );
      if (controller.signal.aborted || !mountedRef.current) return;
      setCapabilities(response);
    } catch (loadError) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setCapabilitiesError(
        exportErrorText(loadError, DEFAULT_ERRORS.capabilities),
      );
    } finally {
      if (capabilitiesAbortRef.current === controller) {
        capabilitiesAbortRef.current = null;
        if (mountedRef.current) setCapabilitiesLoading(false);
      }
    }
  }, []);

  const requestPreview = useCallback(
    async (rangeType: MistakesExportRangeType, requestSelectedIds: number[]) => {
      previewAbortRef.current?.abort();
      const controller = new AbortController();
      previewAbortRef.current = controller;
      setPreviewLoading(true);
      setPreviewCount(null);
      setPreviewError(null);
      try {
        const response = await learnerPost<MistakesExportPreviewResponse>(
          "/exports/preview-count",
          buildMistakesExportConfig({
            filters,
            subjects,
            selectedIds: requestSelectedIds,
            rangeType,
            layout,
          }),
          { signal: controller.signal },
        );
        if (controller.signal.aborted || !mountedRef.current) return;
        setPreviewCount(response.count);
      } catch (previewFailure) {
        if (controller.signal.aborted || !mountedRef.current) return;
        setPreviewCount(null);
        setPreviewError(
          exportErrorText(previewFailure, DEFAULT_ERRORS.preview),
        );
      } finally {
        if (previewAbortRef.current === controller) {
          previewAbortRef.current = null;
          if (mountedRef.current) setPreviewLoading(false);
        }
      }
    },
    [filters, subjects, layout],
  );

  const refreshPreview = useCallback(
    (rangeType: MistakesExportRangeType) => {
      void requestPreview(rangeType, [...selectedIds]);
    },
    [requestPreview, selectedIds],
  );

  const downloadTask = useCallback(async (target: MistakesExportTaskResponse) => {
    stopDownload();
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setBusy(true);
    setState("downloading");
    setError(null);
    try {
      const response = await learnerBlob(`/exports/${target.id}/file`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted || !mountedRef.current) return;
      downloadBlob(
        response.blob,
        target.file_name || response.filename || "错题本.pdf",
      );
      finishCompleted();
    } catch (downloadFailure) {
      if (controller.signal.aborted || !mountedRef.current) return;
      finishFailed(exportErrorText(downloadFailure, DEFAULT_ERRORS.download));
    } finally {
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
      }
    }
  }, [finishCompleted, finishFailed, stopDownload]);

  const pollTask = useCallback(
    async (initialTask: MistakesExportTaskResponse) => {
      stopPolling();
      const controller = new AbortController();
      pollAbortRef.current = controller;
      setState("polling");
      let current = initialTask;
      for (let attempt = 0; attempt < MAX_POLLS; attempt += 1) {
        if (controller.signal.aborted || !mountedRef.current) return;
        try {
          current = await learnerGet<MistakesExportTaskResponse>(
            `/exports/${initialTask.id}`,
            undefined,
            { signal: controller.signal },
          );
        } catch (pollFailure) {
          if (controller.signal.aborted || !mountedRef.current) return;
          finishFailed(exportErrorText(pollFailure, DEFAULT_ERRORS.poll));
          return;
        }
        if (controller.signal.aborted || !mountedRef.current) return;
        setTask(current);
        taskRef.current = current;
        if (current.status === "completed") {
          await downloadTask(current);
          return;
        }
        if (current.status === "failed" || current.status === "expired") {
          finishFailed(
            current.status === "expired"
              ? "导出文件已过期，请重新导出。"
              : current.status_message ||
                  current.error_message ||
                  "导出失败，请稍后重试。",
          );
          return;
        }
        if (attempt === MAX_POLLS - 1) {
          finishFailed("导出耗时较长，请稍后在导出记录中查看结果。");
          return;
        }
        try {
          await wait(POLL_INTERVAL_MS, controller.signal);
        } catch (waitFailure) {
          if (isAbortError(waitFailure)) return;
          throw waitFailure;
        }
      }
    },
    [downloadTask, finishFailed, stopPolling],
  );

  const startExport = useCallback(
    async ({
      rangeType,
      fileFormat,
      title,
    }: {
      rangeType: MistakesExportRangeType;
      fileFormat: MistakesExportFileFormat;
      title: string;
    }) => {
      if (busy) return;
      setBusy(true);
      stopPolling();
      setState("creating");
      setError(null);
      setTask(null);
      taskRef.current = null;
      createAbortRef.current?.abort();
      const createController = new AbortController();
      createAbortRef.current = createController;
      const payload = buildMistakesExportTaskRequest({
        filters,
        subjects,
        selectedIds: rangeType === "selected" ? [...selectedIds] : [],
        rangeType,
        title,
        fileFormat,
        layout,
      });
      try {
        const created = await learnerPost<MistakesExportTaskResponse>(
          "/exports",
          payload,
          { signal: createController.signal },
        );
        if (createController.signal.aborted || !mountedRef.current) return;
        setTask(created);
        taskRef.current = created;
        if (created.status === "completed") {
          await downloadTask(created);
        } else if (created.status === "failed" || created.status === "expired") {
          finishFailed(
            created.status_message ||
              created.error_message ||
              "导出任务创建后未能完成，请稍后重试。",
          );
        } else {
          await pollTask(created);
        }
      } catch (createFailure) {
        if (createController.signal.aborted || !mountedRef.current) return;
        finishFailed(exportErrorText(createFailure, DEFAULT_ERRORS.create));
      } finally {
        if (createAbortRef.current === createController) {
          createAbortRef.current = null;
        }
        setBusy(false);
      }
    },
    [
      busy,
      downloadTask,
      filters,
      finishFailed,
      pollTask,
      selectedIds,
      stopPolling,
      subjects,
      layout,
    ],
  );

  const redownload = useCallback(async () => {
    const current = taskRef.current;
    if (!current || current.status !== "completed") return;
    await downloadTask(current);
  }, [downloadTask]);

  const reset = useCallback(() => {
    stopAllRequests();
    setCapabilitiesError(null);
    setCapabilitiesLoading(false);
    setPreviewCount(null);
    setPreviewError(null);
    setPreviewLoading(false);
    setState("idle");
    setError(null);
    setTask(null);
    taskRef.current = null;
    setBusy(false);
  }, [stopAllRequests]);

  useEffect(() => {
    if (!isExportTerminal(task?.status)) return;
    stopPolling();
  }, [stopPolling, task?.status]);

  return {
    capabilities,
    capabilitiesError,
    capabilitiesLoading,
    previewCount,
    previewLoading,
    previewError,
    task,
    state,
    error,
    loadCapabilities,
    refreshPreview,
    startExport,
    redownload,
    reset,
    isBusy: busy,
  };
}
