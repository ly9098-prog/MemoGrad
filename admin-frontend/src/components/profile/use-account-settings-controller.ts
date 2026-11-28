"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import type { GithubStartResponse, LearnerAuthResponse, LearnerOtpStartResponse, UserIdentity } from "@/lib/api/types";
import { providerLabel } from "@/lib/account-format";
import { useAuthStore } from "@/lib/auth/auth-store";
import { groupedLoginIdentities, isWechatIdentity, useWechatWebEnabled } from "@/lib/auth/wechat-web";
import { accountSettingsError } from "./account-settings-feedback";
import { useAccountVerification } from "./use-account-verification";

/** Coordinates identity mutations and their single shared busy/feedback boundary. */
export function useAccountSettingsController() {
  const router = useRouter();
  const accessMode = useAuthStore((state) => state.accessMode);
  const user = useAuthStore((state) => state.learnerUser);
  const accessToken = useAuthStore((state) => state.accessToken);
  const acceptLearnerLogin = useAuthStore((state) => state.acceptLearnerLogin);
  const clear = useAuthStore((state) => state.clear);
  const wechatEnabled = useWechatWebEnabled(accessMode !== "admin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pendingUnlink, setPendingUnlink] = useState<UserIdentity | null>(null);
  const callbackFlight = useRef<Promise<LearnerAuthResponse> | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const bindCodeRef = useRef<HTMLInputElement>(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [emailBindOpen, setEmailBindOpen] = useState(false);
  const [targetEmail, setTargetEmail] = useState("");
  const [emailChallenge, setEmailChallenge] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordResetMode, setPasswordResetMode] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    if (accessMode === "admin") router.replace("/profile");
  }, [accessMode, router]);

  // Consume the requested email panel before verification callbacks clean the URL.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("bind") !== "email") return;
    setEmailBindOpen(true);
    url.searchParams.delete("bind");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, []);

  function resetFeedback() { setError(""); setMessage(""); }

  const verification = useAccountVerification({
    user, accessToken, wechatEnabled, busy, setBusy, setError, setMessage, resetFeedback,
  });
  const { stepUpToken, stepUpProvider, clearStepUp, startEmailStepUp, startGithubStepUp, startWechatStepUp } = verification;

  useEffect(() => {
    const provider = new URL(window.location.href).searchParams.get("linked");
    if (!accessToken || (provider !== "github" && provider !== "wechat")) return;
    callbackFlight.current ??= apiRequest<LearnerAuthResponse>("/auth/web/refresh", {
      method: "POST", scope: "user", skipRefresh: true,
    });
    let active = true;
    void callbackFlight.current.then((response) => {
      if (!active) return;
      const current = useAuthStore.getState();
      if (current.accessMode !== "user" || current.learnerUser?.id !== user?.id) return;
      window.history.replaceState(null, "", "/account/settings");
      acceptLearnerLogin(response);
      setMessage(`${provider === "wechat" ? "微信" : "GitHub"} 已绑定到当前账号。`);
    }).catch((reason: unknown) => {
      if (active) {
        window.history.replaceState(null, "", "/account/settings");
        setError(accountSettingsError(reason));
      }
    });
    return () => { active = false; };
  }, [accessToken, acceptLearnerLogin, user?.id]);

  useEffect(() => {
    if (!emailBindOpen) return;
    if (emailChallenge) bindCodeRef.current?.focus();
    else emailInputRef.current?.focus();
  }, [emailBindOpen, emailChallenge]);

  useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  if (accessMode === "admin") return null;
  if (!user || !accessToken) return null;

  const emailIdentity = user.identities.find((identity) => identity.provider === "email");
  const githubIdentity = user.identities.find((identity) => identity.provider === "github");
  const passwordIdentity = user.identities.find((identity) => identity.provider === "password");
  const wechatIdentity = user.identities.find(isWechatIdentity);
  const loginIdentities = groupedLoginIdentities(user.identities);
  const canUnlink = loginIdentities.length > 1;

  function passwordReady(value: string) {
    return (
      value.length >= 12
      && /[A-Z]/.test(value)
      && /[a-z]/.test(value)
      && /\d/.test(value)
      && new TextEncoder().encode(value).length <= 72
    );
  }

  async function startGithubLink() {
    if (busy) return;
    if (!stepUpToken) {
      if (emailIdentity) {
        await startEmailStepUp();
        setMessage("请先完成邮箱安全验证，再点击“绑定 GitHub”。");
      } else if (wechatIdentity && wechatEnabled) {
        await startWechatAction("step-up");
      } else {
        setError("绑定 GitHub 前需要先完成邮箱或 GitHub 安全验证");
      }
      return;
    }
    resetFeedback();
    setBusy(true);
    const proof = stepUpToken;
    clearStepUp();
    try {
      const response = await apiRequest<GithubStartResponse>(
        "/users/me/identities/github/start",
        {
          method: "POST",
          scope: "user",
          exposeErrorDetail: true,
          body: JSON.stringify({
            return_to: "/account/settings?linked=github",
            step_up_token: proof,
          }),
        },
      );
      window.location.assign(response.authorization_url);
    } catch (reason) {
      setError(accountSettingsError(reason));
      setBusy(false);
    }
  }

  async function openEmailBind() {
    if (busy) return;
    resetFeedback();
    if (!emailIdentity && !stepUpToken) {
      if (githubIdentity) {
        await startGithubStepUp("/account/settings?bind=email");
      } else if (wechatIdentity && wechatEnabled) {
        await startWechatAction("step-up");
      } else {
        setError("绑定邮箱前需要先完成 GitHub 安全验证；当前账号暂无可用验证方式");
      }
      return;
    }
    setEmailBindOpen(true);
  }

  async function startEmailBind(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || resendSeconds > 0 || !targetEmail.trim()) return;
    if (!stepUpToken && !emailChallenge) {
      if (emailIdentity) {
        setError("更换邮箱前，请先完成“敏感操作验证”");
      } else if (githubIdentity) {
        await startGithubStepUp("/account/settings?bind=email");
      } else if (wechatIdentity && wechatEnabled) {
        await startWechatAction("step-up");
      } else {
        setError("绑定邮箱前，请先完成“敏感操作验证”");
      }
      return;
    }
    resetFeedback();
    setBusy(true);
    const proof = stepUpToken;
    try {
      const response = await apiRequest<LearnerOtpStartResponse>(
        `/users/me/identities/email/${emailIdentity ? "change" : "bind"}/start`,
        {
          method: "POST",
          scope: "user",
          // A consumed step-up proof must not be retried as a session failure.
          skipRefresh: Boolean(proof),
          exposeErrorDetail: true,
          body: JSON.stringify({
            email: targetEmail.trim(),
            step_up_token: proof || undefined,
            challenge_id: emailChallenge || undefined,
          }),
        },
      );
      setEmailChallenge(response.challenge_id);
      setResendSeconds(response.resend_after);
      if (proof) {
        clearStepUp();
      }
      setEmailCode("");
      setMessage("验证码已发送到要绑定的邮箱。");
    } catch (reason) {
      setError(accountSettingsError(reason));
    } finally {
      setBusy(false);
    }
  }

  function startPasswordReset() {
    if (busy) return;
    resetFeedback();
    if (!stepUpToken) {
      setError("请先在“敏感操作验证”中验证一种已绑定的登录方式");
      return;
    }
    setPasswordResetMode(true);
    setPasswordOpen(true);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  }

  async function submitPasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!passwordReady(newPassword)) {
      setError("新密码需至少 12 位，并同时包含大写字母、小写字母和数字");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    resetFeedback();
    setBusy(true);
    try {
      await apiRequest("/auth/password/change", {
        method: "POST",
        scope: "user",
        skipRefresh: true,
        exposeErrorDetail: true,
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      clear();
      router.replace("/account/login?password_changed=1");
    } catch (reason) {
      setError(accountSettingsError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function submitPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!stepUpToken) {
      setError("安全验证已失效，请重新完成验证");
      return;
    }
    if (!passwordReady(newPassword)) {
      setError("新密码需至少 12 位，并同时包含大写字母、小写字母和数字");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    resetFeedback();
    setBusy(true);
    const proof = stepUpToken;
    try {
      await apiRequest("/auth/password/reset", {
        method: "POST",
        scope: "user",
        skipRefresh: true,
        exposeErrorDetail: true,
        body: JSON.stringify({
          step_up_token: proof,
          new_password: newPassword,
        }),
      });
      clearStepUp();
      clear();
      router.replace("/account/login?password_changed=1");
    } catch (reason) {
      setError(accountSettingsError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function verifyEmailBind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || emailCode.length !== 6) return;
    resetFeedback();
    setBusy(true);
    try {
      const response = await apiRequest<LearnerAuthResponse>(
        `/users/me/identities/email/${emailIdentity ? "change" : "bind"}/verify`,
        {
          method: "POST",
          scope: "user",
          exposeErrorDetail: true,
          body: JSON.stringify({
            challenge_id: emailChallenge,
            code: emailCode,
            client: "web",
          }),
        },
      );
      if (emailIdentity) {
        clear();
        router.replace("/account/login?email_changed=1");
        return;
      }
      acceptLearnerLogin(response);
      setEmailBindOpen(false);
      setEmailChallenge("");
      setEmailCode("");
      setTargetEmail("");
      setMessage("邮箱已绑定到当前账号。");
    } catch (reason) {
      setError(accountSettingsError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function startWechatAction(mode: "link" | "step-up") {
    if (mode === "step-up") return startWechatStepUp();
    if (busy || !wechatEnabled) return;
    if (!stepUpToken) {
      if (emailIdentity) await startEmailStepUp();
      else if (githubIdentity) await startGithubStepUp();
      else { setError("请先完成当前登录身份的安全验证。"); return; }
      setMessage("安全验证通过后，再点击“绑定微信账号”。");
      return;
    }
    resetFeedback();
    setBusy(true);
    const proof = stepUpToken;
    clearStepUp();
    try {
      const response = await apiRequest<GithubStartResponse>(
        "/users/me/identities/wechat/start",
        {
          method: "POST", scope: "user", exposeErrorDetail: true, skipRefresh: true,
          body: JSON.stringify({ step_up_token: proof }),
        },
      );
      window.location.assign(response.authorization_url);
    } catch (reason) {
      setError(accountSettingsError(reason));
      setBusy(false);
    }
  }

  async function unlinkIdentity(identity: UserIdentity) {
    if (!canUnlink || busy) return;
    if (!stepUpToken) {
      setPendingUnlink(identity);
      if (identity.provider === "email") {
        if (githubIdentity) await startGithubStepUp();
        else if (wechatIdentity && wechatEnabled) await startWechatAction("step-up");
        else setError("解绑邮箱前需要用准备保留的 GitHub 完成安全验证");
      } else if (emailIdentity) {
        await startEmailStepUp();
      } else if (githubIdentity && identity.provider !== "github") {
        await startGithubStepUp();
      } else if (wechatIdentity && !isWechatIdentity(identity) && wechatEnabled) {
        await startWechatAction("step-up");
      } else {
        setError("暂无可用于安全验证的保留身份，请先在网页绑定邮箱或 GitHub");
      }
      return;
    }
    if (
      (stepUpProvider === "github" && identity.provider === "github")
      || (stepUpProvider === "email" && identity.provider === "email")
      || (stepUpProvider === "wechat" && isWechatIdentity(identity))
    ) {
      setError("请使用准备保留的另一种身份完成安全验证");
      return;
    }
    if (!window.confirm(`确认解绑${providerLabel(identity.provider)}？${isWechatIdentity(identity) ? "微信网页与小程序登录会一并解绑，学习记录仍保留在当前账号。" : ""}`)) return;
    resetFeedback();
    setBusy(true);
    const proof = stepUpToken;
    clearStepUp();
    try {
      await apiRequest(`/users/me/identities/${identity.id}`, {
        method: "DELETE",
        scope: "user",
        skipRefresh: true,
        exposeErrorDetail: true,
        body: JSON.stringify({ step_up_token: proof }),
      });
      clear();
      router.replace("/account/login?identity_unlinked=1");
    } catch (reason) {
      setError(accountSettingsError(reason));
    } finally {
      setBusy(false);
    }
  }

  return {
    user, busy, error, message, wechatEnabled, loginIdentities, canUnlink,
    emailIdentity, githubIdentity, passwordIdentity, wechatIdentity, pendingUnlink,
    emailInputRef, bindCodeRef, resendSeconds, emailBindOpen, setEmailBindOpen,
    targetEmail, setTargetEmail, emailChallenge, setEmailChallenge, emailCode, setEmailCode,
    passwordOpen, setPasswordOpen, passwordResetMode, setPasswordResetMode,
    currentPassword, setCurrentPassword, newPassword, setNewPassword, confirmPassword, setConfirmPassword,
    resetFeedback, startGithubLink, openEmailBind, startEmailBind, startPasswordReset,
    submitPasswordChange, submitPasswordReset, verifyEmailBind, startWechatAction, unlinkIdentity,
    ...verification,
  };
}

export type AccountSettingsController = NonNullable<ReturnType<typeof useAccountSettingsController>>;
