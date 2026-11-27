"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import type { GithubStartResponse, LearnerOtpStartResponse, LearnerUser } from "@/lib/api/types";
import { useAuthStore } from "@/lib/auth/auth-store";
import { WECHAT_AUTH_ERRORS } from "@/lib/auth/wechat-web";
import { accountSettingsError, type AccountOperationFeedback } from "./account-settings-feedback";

type VerificationOptions = AccountOperationFeedback & {
  user: LearnerUser | null;
  accessToken: string | null;
  wechatEnabled: boolean;
};

/** Owns proof issuance, OAuth verification callbacks, expiry and OTP state. */
export function useAccountVerification({ user, accessToken, wechatEnabled, busy, setBusy, setError, setMessage, resetFeedback }: VerificationOptions) {
  const [stepUpChallenge, setStepUpChallenge] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpToken, setStepUpToken] = useState("");
  const [stepUpProvider, setStepUpProvider] = useState<"email" | "github" | "wechat" | null>(null);
  const stepUpInputRef = useRef<HTMLInputElement>(null);
  const verificationFlight = useRef<Promise<{ step_up_token: string }> | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const callbackError = url.searchParams.get("binding_error") || url.searchParams.get("verification_error");
    if (callbackError) {
      setError(WECHAT_AUTH_ERRORS[callbackError] ?? (callbackError === "github_cancelled" ? "已取消 GitHub 授权，可重新发起绑定或验证" : callbackError === "identity_already_exists" ? "GitHub 绑定冲突，请确认当前账号和 GitHub 均未绑定其他身份" : "身份操作未完成，请重试；若登录状态失效，请重新登录"));
      window.history.replaceState(null, "", "/account/settings");
      return;
    }
    const provider = url.searchParams.get("verified");
    if ((provider !== "github" && provider !== "wechat") || !accessToken) return;
    let active = true;
    verificationFlight.current ??= apiRequest<{ step_up_token: string }>(
      provider === "wechat" ? "/users/me/identities/wechat/web/step-up/result" : "/users/me/identities/github/step-up/result",
      { method: "POST", scope: "user", skipRefresh: true, exposeErrorDetail: true },
    );
    void verificationFlight.current.then((response) => {
      if (!active) return;
      const current = useAuthStore.getState();
      if (current.accessMode !== "user" || current.learnerUser?.id !== user?.id) return;
      setStepUpToken(response.step_up_token);
      setStepUpProvider(provider);
      setMessage(`${provider === "wechat" ? "微信" : "GitHub"} 安全验证已通过。`);
      window.history.replaceState(null, "", "/account/settings");
    }).catch((reason: unknown) => {
      if (active) {
        window.history.replaceState(null, "", "/account/settings");
        setError(accountSettingsError(reason));
      }
    });
    return () => { active = false; };
  }, [accessToken, user?.id, setError, setMessage]);

  useEffect(() => {
    if (!stepUpToken) return;
    const timer = window.setTimeout(() => { setStepUpToken(""); setStepUpProvider(null); }, 5 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [stepUpToken]);

  useEffect(() => {
    if (stepUpChallenge) stepUpInputRef.current?.focus();
  }, [stepUpChallenge]);

  function clearStepUp() {
    setStepUpToken("");
    setStepUpProvider(null);
  }

  async function startEmailStepUp() {
    if (busy) return;
    resetFeedback();
    setBusy(true);
    try {
      const response = await apiRequest<LearnerOtpStartResponse>(
        "/users/me/identities/email/step-up/start",
        { method: "POST", scope: "user", exposeErrorDetail: true },
      );
      setStepUpChallenge(response.challenge_id);
      setStepUpCode("");
      setMessage("安全验证码已发送到当前邮箱。");
    } catch (reason) {
      setError(accountSettingsError(reason));
    } finally {
      setBusy(false);
    }
  }
  async function verifyEmailStepUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || stepUpCode.length !== 6) return;
    resetFeedback();
    setBusy(true);
    try {
      const response = await apiRequest<{ step_up_token: string }>(
        "/users/me/identities/email/step-up/verify",
        {
          method: "POST",
          scope: "user",
          exposeErrorDetail: true,
          body: JSON.stringify({
            challenge_id: stepUpChallenge,
            code: stepUpCode,
          }),
        },
      );
      setStepUpToken(response.step_up_token);
      setStepUpProvider("email");
      setStepUpChallenge("");
      setStepUpCode("");
      setMessage("安全验证已通过，可以继续更换邮箱或解绑身份。");
    } catch (reason) {
      setError(accountSettingsError(reason));
    } finally {
      setBusy(false);
    }
  }
  async function startGithubStepUp(returnTo = "/account/settings") {
    if (busy) return;
    resetFeedback();
    setBusy(true);
    try {
      const target = encodeURIComponent(returnTo);
      const response = await apiRequest<GithubStartResponse>(
        `/users/me/identities/github/step-up/start?return_to=${target}`,
        { method: "POST", scope: "user", exposeErrorDetail: true },
      );
      window.location.assign(response.authorization_url);
    } catch (reason) {
      setError(accountSettingsError(reason));
      setBusy(false);
    }
  }

  async function startWechatStepUp() {
    if (busy || !wechatEnabled) return;
    resetFeedback();
    setBusy(true);
    try {
      const response = await apiRequest<GithubStartResponse>("/users/me/identities/wechat/web/step-up/start", {
        method: "POST", scope: "user", exposeErrorDetail: true,
      });
      window.location.assign(response.authorization_url);
    } catch (reason) {
      setError(accountSettingsError(reason));
      setBusy(false);
    }
  }

  return {
    stepUpChallenge, setStepUpChallenge, stepUpCode, setStepUpCode,
    stepUpToken, stepUpProvider, stepUpInputRef, clearStepUp,
    startEmailStepUp, verifyEmailStepUp, startGithubStepUp, startWechatStepUp,
  };
}
