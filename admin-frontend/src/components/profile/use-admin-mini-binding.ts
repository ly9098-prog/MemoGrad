"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

export type LearningAccount = { id: number; nickname: string };
export type BindingRequest = {
  request_id: string; state: "pending" | "mini_confirmed" | "bound" | "cancelled" | "expired";
  expires_at: string; account: LearningAccount | null; code?: string;
};
type Status = { enabled: boolean; account: LearningAccount | null; request: BindingRequest | null };
const API = "/auth/wechat-binding";
const options = { scope: "admin", exposeErrorDetail: true, skipRefresh: true } as const;
const message = (error: unknown) => error instanceof Error ? error.message : "操作未完成，请重试";
export const activeRequest = (row: BindingRequest | null) => row?.state === "pending" || row?.state === "mini_confirmed";

/** Credentials/code stay in component memory; polling belongs to this domain. */
export function useAdminMiniBinding() {
  const [status, setStatus] = useState<Status | null>(null);
  const [pending, setPending] = useState<BindingRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(0);
  const mutation = useRef<AbortController | null>(null);
  const inFlight = useRef(false);

  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<Status>(API, { ...options, signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setStatus(result); setPending(result.request); setNow(Date.now());
    }).catch((cause) => { if (!controller.signal.aborted) setError(message(cause)); });
    return () => controller.abort();
  }, [attempt]);

  const id = pending?.request_id;
  const expiresAt = pending?.expires_at;
  const active = activeRequest(pending);
  useEffect(() => {
    if (!id || !active || busy) return;
    let timer: ReturnType<typeof setTimeout>;
    let current: AbortController | null = null;
    let stopped = false;
    let delay = 3000;
    async function poll() {
      if (stopped || document.hidden) return;
      const controller = new AbortController();
      current = controller;
      try {
        const row = await apiRequest<BindingRequest>(`${API}/requests/${id}`, { ...options, signal: controller.signal });
        if (stopped || controller.signal.aborted) return;
        setPending((previous) => ({ ...row, code: previous?.code }));
        if (row.state === "bound") setStatus((previous) => previous && ({ ...previous, account: row.account }));
        setError("");
        if (!activeRequest(row)) return;
      } catch (cause) {
        if (stopped || controller.signal.aborted) return;
        setError(message(cause));
        if ((cause instanceof ApiError && [401, 403, 404].includes(cause.status))
          || (expiresAt && Date.now() >= Date.parse(expiresAt))) return;
      }
      delay = Math.min(15000, Math.round(delay * 1.5));
      timer = setTimeout(poll, delay);
    }
    function visibility() {
      clearTimeout(timer); current?.abort();
      if (!document.hidden) { delay = 3000; void poll(); }
    }
    timer = setTimeout(poll, delay);
    document.addEventListener("visibilitychange", visibility);
    return () => { stopped = true; clearTimeout(timer); current?.abort(); document.removeEventListener("visibilitychange", visibility); };
  }, [id, expiresAt, active, busy]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);

  const act = useCallback(async (action: "start" | "complete" | "cancel" | "unlink", proof = "") => {
    if (inFlight.current) return false;
    inFlight.current = true;
    const controller = new AbortController(); mutation.current = controller;
    setBusy(true); setError(""); setNotice("");
    try {
      const row = await apiRequest<BindingRequest>(action === "unlink" ? API : `${API}/${action}`, {
        ...options, method: action === "unlink" ? "DELETE" : "POST", signal: controller.signal,
        body: JSON.stringify(action === "start" ? { captcha_ticket: proof }
          : action === "unlink" ? { current_password: proof } : { request_id: id }),
      });
      if (controller.signal.aborted) return false;
      if (action === "unlink") {
        setPending(null); setStatus((previous) => previous && ({ ...previous, account: null }));
        setNotice("关联已解除，原学习账号与记录已保留。");
      } else {
        setPending(row); setNow(Date.now());
        if (row.state === "bound") {
          setStatus((previous) => previous && ({ ...previous, account: row.account }));
          setNotice("关联成功，小程序将自动同步结果与角色。");
        }
      }
      return true;
    } catch (cause) {
      if (!controller.signal.aborted) setError(message(cause));
      return false;
    } finally {
      inFlight.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [id]);

  const remaining = pending ? Math.max(0, Math.ceil((Date.parse(pending.expires_at) - now) / 1000)) : 0;
  return { status, pending, busy, error, notice, remaining, act,
    reload: () => { setError(""); setAttempt((previous) => previous + 1); } };
}
