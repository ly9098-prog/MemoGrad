"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { useAuthStore } from "@/lib/auth/auth-store";
import { WECHAT_AUTH_ERRORS } from "@/lib/auth/wechat-web";

type PendingApproval = {
  resolve: (token: string | null) => void;
  excludeIdentityId?: number;
  session: string;
  controller: AbortController;
  verifying: boolean;
};

const sessionKey = () => {
  const state = useAuthStore.getState();
  return `${state.accessMode}:${state.learnerUser?.id}:${state.accessToken}`;
};

/** A single-use, cancellable approval belongs to the operation that requested it. */
export function useAccountVerification({ userId, accessToken, setError }: {
  userId?: number; accessToken: string | null; setError: (message: string) => void;
}) {
  const [captchaOpen, setCaptchaOpen] = useState(false);
  const pending = useRef<PendingApproval | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const cancelApproval = useCallback(() => {
    const current = pending.current;
    pending.current = null;
    current?.controller.abort();
    current?.resolve(null);
    setCaptchaOpen(false);
  }, []);

  useEffect(() => cancelApproval, [userId, accessToken, cancelApproval]);

  // Actual OAuth binding callbacks still report cancellation and identity conflicts.
  useEffect(() => {
    const url = new URL(window.location.href);
    const error = url.searchParams.get("binding_error") || url.searchParams.get("verification_error");
    if (!error) return;
    setError(WECHAT_AUTH_ERRORS[error] ?? (error === "github_cancelled"
      ? "已取消 GitHub 授权，可重新发起绑定"
      : error === "identity_already_exists"
        ? "GitHub 绑定冲突，请确认当前账号和 GitHub 均未绑定其他身份"
        : "身份操作未完成，请重试；若登录状态失效，请重新登录"));
    window.history.replaceState(null, "", "/account/settings");
  }, [setError]);

  function approval(excludeIdentityId?: number): Promise<string | null> {
    // Sharing the pending promise would resume multiple mutations with one proof.
    if (pending.current) return Promise.resolve(null);
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return new Promise((resolve) => {
      pending.current = { resolve, excludeIdentityId, session: sessionKey(), controller: new AbortController(), verifying: false };
      setCaptchaOpen(true);
    });
  }

  async function verifyApproval(ticket: string) {
    const current = pending.current;
    if (!current || current.verifying) return;
    current.verifying = true;
    try {
      const result = await apiRequest<{ step_up_token: string }>("/auth/account-approval", {
        method: "POST", scope: "user", skipRefresh: true, exposeErrorDetail: true,
        signal: current.controller.signal,
        body: JSON.stringify({ captcha_ticket: ticket, exclude_identity_id: current.excludeIdentityId }),
      });
      if (pending.current !== current || current.controller.signal.aborted) return;
      pending.current = null;
      setCaptchaOpen(false);
      current.resolve(current.session === sessionKey() ? result.step_up_token : null);
    } catch (cause) {
      if (pending.current !== current || current.controller.signal.aborted) return;
      // Resolve cancellation before surfacing the error to the waiting operation.
      pending.current = null;
      setCaptchaOpen(false);
      current.resolve(null);
      setError(cause instanceof Error ? cause.message : "验证未完成，请重新尝试");
    }
  }

  return {
    approval, captchaOpen, verifyApproval,
    onCaptchaOpenChange: (open: boolean) => { if (!open) cancelApproval(); },
    onCaptchaCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
    },
  };
}
