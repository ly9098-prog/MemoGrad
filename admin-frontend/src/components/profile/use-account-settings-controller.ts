"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import type { GithubStartResponse, LearnerAuthResponse, LearnerOtpStartResponse, UserIdentity } from "@/lib/api/types";
import { useAuthStore } from "@/lib/auth/auth-store";
import { groupedLoginIdentities, isWechatIdentity } from "@/lib/auth/wechat-web";
import { accountSettingsError } from "./account-settings-feedback";
import { useAccountVerification } from "./use-account-verification";
import { useAccountPassword } from "./use-account-password";

/** Each operation owns one approval and resumes automatically after the slider. */
export function useAccountSettingsController() {
  const router = useRouter();
  const accessMode = useAuthStore((state) => state.accessMode);
  const user = useAuthStore((state) => state.learnerUser);
  const accessToken = useAuthStore((state) => state.accessToken);
  const acceptLearnerLogin = useAuthStore((state) => state.acceptLearnerLogin);
  const clear = useAuthStore((state) => state.clear);
  const [busy, setBusy] = useState(false);
  const operationLock = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const callbackFlight = useRef<Promise<LearnerAuthResponse> | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const bindCodeRef = useRef<HTMLInputElement>(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [emailBindOpen, setEmailBindOpen] = useState(false);
  const [targetEmail, setTargetEmail] = useState("");
  const [emailChallenge, setEmailChallenge] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [wechatToUnlink, setWechatToUnlink] = useState<UserIdentity | null>(null);
  const emailIdentity = user?.identities.find((identity) => identity.provider === "email");
  const passwordIdentity = user?.identities.find((identity) => identity.provider === "password");

  function resetFeedback() { setError(""); setMessage(""); }
  function reauthenticate(query: string) {
    clear();
    // Leave the protected shell in one document navigation. A client-side
    // replace races its unauthenticated guard and loses the operation result.
    window.location.replace(`/account/login?${query}`);
  }
  const verification = useAccountVerification({ userId: user?.id, accessToken, setError });
  const { approval } = verification;

  async function runOperation(operation: () => Promise<void>) {
    if (operationLock.current) return;
    operationLock.current = true;
    resetFeedback(); setBusy(true);
    try { await operation(); }
    catch (reason) { setError(accountSettingsError(reason)); }
    finally { operationLock.current = false; setBusy(false); }
  }

  const password = useAccountPassword({ hasPassword: Boolean(passwordIdentity), busy, approval,
    runOperation, resetFeedback, setError, reauthenticate });

  useEffect(() => {
    if (accessMode === "admin") router.replace("/profile");
  }, [accessMode, router]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("bind") !== "email") return;
    const timer = window.setTimeout(() => {
      setEmailBindOpen(true);
      url.searchParams.delete("bind");
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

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

  if (accessMode === "admin" || !user || !accessToken) return null;

  const githubIdentity = user.identities.find((identity) => identity.provider === "github");
  const wechatIdentity = user.identities.find(isWechatIdentity);
  const loginIdentities = groupedLoginIdentities(user.identities);
  const canUnlink = loginIdentities.length > 1;

  async function startGithubLink() {
    await runOperation(async () => {
      const token = await approval();
      if (!token) return;
      const response = await apiRequest<GithubStartResponse>("/users/me/identities/github/start", {
        method: "POST", scope: "user", skipRefresh: true, exposeErrorDetail: true,
        body: JSON.stringify({ return_to: "/account/settings?linked=github", step_up_token: token }),
      });
      window.location.assign(response.authorization_url);
    });
  }

  function openEmailBind() {
    if (operationLock.current) return;
    resetFeedback(); setEmailBindOpen(true);
  }

  async function startEmailBind(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (resendSeconds > 0 || !targetEmail.trim()) return;
    await runOperation(async () => {
      // Resends are authorized by the existing challenge, never by a reused proof.
      const token = emailChallenge ? null : await approval();
      if (!emailChallenge && !token) return;
      const response = await apiRequest<LearnerOtpStartResponse>(
        `/users/me/identities/email/${emailIdentity ? "change" : "bind"}/start`, {
          method: "POST", scope: "user", skipRefresh: true, exposeErrorDetail: true,
          body: JSON.stringify({ email: targetEmail.trim(), step_up_token: token || undefined,
            challenge_id: emailChallenge || undefined }),
        },
      );
      setEmailChallenge(response.challenge_id); setResendSeconds(response.resend_after);
      setEmailCode(""); setMessage("验证码已发送到要绑定的邮箱。");
    });
  }

  async function verifyEmailBind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (emailCode.length !== 6) return;
    await runOperation(async () => {
      const response = await apiRequest<LearnerAuthResponse>(
        `/users/me/identities/email/${emailIdentity ? "change" : "bind"}/verify`, {
          method: "POST", scope: "user", skipRefresh: true, exposeErrorDetail: true,
          body: JSON.stringify({ challenge_id: emailChallenge, code: emailCode, client: "web" }),
        },
      );
      if (emailIdentity) { reauthenticate("email_changed=1"); return; }
      acceptLearnerLogin(response);
      setEmailBindOpen(false); setEmailChallenge(""); setEmailCode(""); setTargetEmail("");
      setMessage("邮箱已绑定到当前账号。");
    });
  }

  async function unlinkIdentity(identity: UserIdentity) {
    if (!canUnlink) return;
    if (isWechatIdentity(identity)) { resetFeedback(); setWechatToUnlink(identity); return; }
    await removeIdentity(identity);
  }

  async function removeIdentity(identity: UserIdentity, acceptWechatDetach = false) {
    await runOperation(async () => {
      const token = await approval(identity.id);
      if (!token) return;
      const isPassword = identity.provider === "password";
      await apiRequest(isPassword ? "/auth/password" : `/users/me/identities/${identity.id}`, {
        method: "DELETE", scope: "user", skipRefresh: true, exposeErrorDetail: true,
        body: JSON.stringify({ step_up_token: token, ...(acceptWechatDetach ? { accept_wechat_detach: true } : {}) }),
      });
      reauthenticate("identity_unlinked=1");
    });
  }

  async function confirmWechatUnlink() {
    if (!wechatToUnlink || busy || !canUnlink) return;
    await removeIdentity(wechatToUnlink, true);
  }

  return {
    user, busy, error, message, loginIdentities, canUnlink,
    emailIdentity, githubIdentity, passwordIdentity, wechatIdentity,
    emailInputRef, bindCodeRef, resendSeconds, emailBindOpen, setEmailBindOpen,
    targetEmail, setTargetEmail, emailChallenge, setEmailChallenge, emailCode, setEmailCode,
    startGithubLink, openEmailBind, startEmailBind, verifyEmailBind, unlinkIdentity,
    wechatToUnlink, setWechatToUnlink, confirmWechatUnlink,
    ...password, ...verification,
  };
}

export type AccountSettingsController = NonNullable<ReturnType<typeof useAccountSettingsController>>;
