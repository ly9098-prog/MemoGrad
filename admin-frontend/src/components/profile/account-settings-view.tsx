"use client";

import { AlertCircle, Check, KeyRound, Loader2, Mail, MessageCircle, ShieldCheck, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GithubMark } from "@/components/icons/github-mark";
import { Input } from "@/components/ui/input";
import { OtpInput } from "@/components/ui/otp-input";
import { identityDescription, providerLabel } from "@/lib/account-format";
import { PersonalCenter } from "./personal-center";
import { learnerIdentity } from "./personal-center-model";
import type { AccountSettingsController } from "./use-account-settings-controller";
import styles from "./profile.module.css";

export function AccountSettingsView({
    user, busy, error, message, wechatEnabled, loginIdentities, canUnlink,
    emailIdentity, githubIdentity, passwordIdentity, wechatIdentity, pendingUnlink,
    emailInputRef, bindCodeRef, resendSeconds, emailBindOpen, setEmailBindOpen,
    targetEmail, setTargetEmail, emailChallenge, setEmailChallenge, emailCode, setEmailCode,
    passwordOpen, setPasswordOpen, passwordResetMode, setPasswordResetMode,
    currentPassword, setCurrentPassword, newPassword, setNewPassword, confirmPassword, setConfirmPassword,
    resetFeedback, startGithubLink, openEmailBind, startEmailBind, startPasswordReset,
    submitPasswordChange, submitPasswordReset, verifyEmailBind, startWechatAction, unlinkIdentity,
    stepUpChallenge, setStepUpChallenge, stepUpCode, setStepUpCode,
    stepUpToken, stepUpProvider, stepUpInputRef, startEmailStepUp, verifyEmailStepUp, startGithubStepUp,
}: AccountSettingsController) {
  const identityIcon = (provider: string) => {
    if (provider === "email") return <Mail className="h-4 w-4" aria-hidden="true" />;
    if (provider === "github") return <GithubMark className="h-4 w-4" />;
    if (provider === "wechat" || provider === "wechat_web") return <MessageCircle className="h-4 w-4" aria-hidden="true" />;
    return <KeyRound className="h-4 w-4" aria-hidden="true" />;
  };

  return (
    <PersonalCenter identity={learnerIdentity(user)} active="security">
      <div className={styles.settingsContent}>
        <p className={styles.settingsStatus}>
          <ShieldCheck aria-hidden="true" />
          {stepUpToken
            ? `${stepUpProvider === "github" ? "GitHub" : stepUpProvider === "wechat" ? "微信" : "邮箱"}验证已通过`
            : "敏感操作需再次验证"}
        </p>

      {(!emailBindOpen && error) || message ? (
        <div
          role={error ? "alert" : "status"}
          className={`${styles.settingsFeedback} flex items-start gap-2 rounded-md border px-4 py-3 text-sm ${
            error
              ? "border-destructive/25 bg-destructive-light text-destructive"
              : "border-success/25 bg-success-light text-success"
          }`}
        >
          {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{error || message}</span>
        </div>
      ) : null}

      <div className={styles.settingsGrid}>
        <section className={styles.settingsSection}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-foreground">已连接身份</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                所有身份指向同一用户 ID；解绑前必须验证准备保留的另一种身份。
              </p>
            </div>
            <span className="rounded-md bg-secondary px-2 py-1 text-xs text-muted-foreground">
                {loginIdentities.length} 种
            </span>
          </div>

          <div className="mt-4 divide-y divide-border">
              {loginIdentities.map((identity) => (
              <article key={identity.id} className="grid grid-cols-[36px_minmax(0,1fr)] items-center gap-3 py-4 sm:flex sm:flex-wrap">
                <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-secondary text-muted-foreground">
                  {identityIcon(identity.provider)}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-foreground">
                    {providerLabel(identity.provider)}
                  </h3>
                  <p className="mt-0.5 break-all text-xs text-muted-foreground">
                    {identityDescription(identity, user.email)}
                  </p>
                </div>
                <div className="col-start-2 flex flex-wrap items-center gap-3 sm:ml-auto">
                {identity.provider === "email" ? (
                  <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void openEmailBind()}>更换邮箱</Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy || !canUnlink}
                  onClick={() => void unlinkIdentity(identity)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                  解绑
                </Button>
                </div>
              </article>
            ))}
          </div>

          {!canUnlink ? (
            <p className="mt-3 rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
              至少需要保留一种登录方式。
            </p>
          ) : null}
          {pendingUnlink && !stepUpToken ? (
            <p className="mt-3 rounded-lg border border-warning/25 bg-warning-light px-3 py-2 text-xs text-warning-foreground">
              正在等待安全验证；完成验证后再次点击“解绑”即可继续。
            </p>
          ) : null}
        </section>

        <aside className={styles.settingsAside}>
          <section className={styles.settingsSection}>
            <h2 className="font-semibold text-foreground">敏感操作验证</h2>
            {!stepUpChallenge ? (
              <div className="mt-4 flex flex-wrap gap-3">
                {emailIdentity ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="justify-start"
                    disabled={busy}
                    onClick={() => void startEmailStepUp()}
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    验证当前邮箱
                  </Button>
                ) : null}
                {githubIdentity ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="justify-start"
                    disabled={busy}
                    onClick={() => void startGithubStepUp()}
                  >
                    <GithubMark className="h-4 w-4" />
                    验证 GitHub
                  </Button>
                ) : null}
                  {wechatIdentity && wechatEnabled ? (
                    <Button type="button" variant="secondary" disabled={busy}
                      onClick={() => void startWechatAction("step-up")}>
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />验证微信
                    </Button>
                  ) : null}
                  {!emailIdentity && !githubIdentity && !(wechatIdentity && wechatEnabled) ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    绑定邮箱或 GitHub 后才可在网页完成敏感操作验证。
                  </p>
                ) : null}
              </div>
            ) : (
              <form className="mt-3 space-y-3" onSubmit={verifyEmailStepUp}>
                <OtpInput
                  id="step-up-code"
                  name="step-up-code"
                  value={stepUpCode}
                  onChange={setStepUpCode}
                  disabled={busy}
                  inputRef={stepUpInputRef}
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => setStepUpChallenge("")}
                  >
                    取消验证
                  </button>
                </div>
                <Button type="submit" disabled={busy || stepUpCode.length !== 6} className="w-full">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  验证并继续
                </Button>
              </form>
            )}
          </section>

          <section className={styles.settingsSection}>
            <h2 className="font-semibold text-foreground">连接新方式</h2>
            {!emailIdentity || !githubIdentity ? <div className="mt-4 flex flex-wrap gap-3">
              {!emailIdentity ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="justify-start"
                  disabled={busy}
                  onClick={() => void openEmailBind()}
                >
                  <span className="inline-flex items-center gap-2"><Mail className="h-4 w-4" />绑定邮箱</span>
                </Button>
              ) : null}
              {!githubIdentity ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="justify-start"
                  disabled={busy}
                  onClick={() => void startGithubLink()}
                >
                  <span className="inline-flex items-center gap-2"><GithubMark className="h-4 w-4" />绑定 GitHub</span>
                </Button>
              ) : null}
            </div> : null}
              {!wechatIdentity ? (
              <div className="mt-4 border-t border-border pt-4">
                <h3 className="flex items-center gap-2 text-sm font-medium"><MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />绑定微信账号</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {wechatEnabled ? "使用微信官方授权绑定。已有小程序学习记录？请先在小程序重新登录一次，再返回此处绑定；其他账号的记录不会自动合并。" : "微信网页绑定暂未开放，其他登录方式可正常使用。"}
                  </p>
                  <Button className="mt-3" type="button" variant="secondary" disabled={busy || !wechatEnabled}
                    onClick={() => void startWechatAction("link")}>绑定微信账号</Button>
              </div>
            ) : null}
          </section>

          <section className={styles.settingsSection}>
            <h2 className="flex items-center gap-2 font-semibold text-foreground">
              <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              登录密码
            </h2>
            {!passwordIdentity ? (
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                当前账号未设置登录密码，可使用邮箱验证码或已绑定的第三方身份登录。
              </p>
            ) : !passwordOpen ? (
              <div className="mt-4 flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    resetFeedback();
                    setPasswordResetMode(false);
                    setPasswordOpen(true);
                    setCurrentPassword("");
                    setNewPassword("");
                    setConfirmPassword("");
                  }}
                >
                  修改密码
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={startPasswordReset}
                >
                  忘记密码
                </Button>
              </div>
            ) : (
              <form
                className="mt-3 space-y-3"
                onSubmit={passwordResetMode ? submitPasswordReset : submitPasswordChange}
              >
                {passwordResetMode ? (
                  <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                    已通过安全验证，直接设置新密码。验证 5 分钟内有效。
                  </p>
                ) : (
                  <label className="block space-y-1.5 text-sm font-medium">
                    <span>当前密码</span>
                    <Input
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      disabled={busy}
                      required
                    />
                  </label>
                )}
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>新密码（至少 12 位，含大小写字母和数字）</span>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    disabled={busy}
                    required
                  />
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>确认新密码</span>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    disabled={busy}
                    required
                  />
                </label>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      setPasswordOpen(false);
                      setPasswordResetMode(false);
                      setCurrentPassword("");
                      setNewPassword("");
                      setConfirmPassword("");
                    }}
                  >
                    取消
                  </button>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                    {passwordResetMode ? "重置密码" : "更新密码"}
                  </Button>
                </div>
              </form>
            )}
          </section>
        </aside>
      </div>

      {emailBindOpen ? (
        <section className={styles.settingsSection} aria-label="邮箱绑定设置">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-foreground">{emailIdentity ? "更换邮箱" : "绑定邮箱"}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {emailIdentity ? "先完成敏感操作验证，再验证新邮箱；更换后需要重新登录。" : "验证完成后，该邮箱可用于登录网页端。"}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setEmailBindOpen(false);
                setEmailChallenge("");
                setEmailCode("");
              }}
            >
              关闭
            </Button>
          </div>
          {error ? <p role="alert" className="mt-4 text-sm leading-6 text-destructive">{error}</p> : null}
          {!emailChallenge ? (
            <form className="mt-4 flex max-w-xl flex-wrap items-end gap-3" onSubmit={startEmailBind}>
              <label className="min-w-0 flex-1 space-y-2 text-sm font-medium">
              <span>要绑定的邮箱</span>
              <Input
                ref={emailInputRef}
                required
                type="email"
                value={targetEmail}
                onChange={(event) => setTargetEmail(event.target.value)}
                placeholder="name@example.com"
                autoComplete="email"
                disabled={busy}
              />
              </label>
              <Button type="submit" disabled={busy || resendSeconds > 0 || !targetEmail.trim()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                {resendSeconds > 0 ? `${resendSeconds} 秒后重发` : "发送验证码"}
              </Button>
            </form>
          ) : (
            <form className="mt-4 max-w-xl space-y-3" onSubmit={verifyEmailBind}>
              <p className="break-all text-sm text-muted-foreground">验证码已发送至 {targetEmail.trim()}</p>
              <OtpInput
                inputRef={bindCodeRef}
                id="email-bind-code"
                name="email-bind-code"
                value={emailCode}
                onChange={setEmailCode}
                disabled={busy}
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setEmailChallenge("")}
                >
                  修改邮箱
                </button>
                <Button type="button" variant="ghost" size="sm" disabled={busy || resendSeconds > 0} onClick={() => void startEmailBind()}>
                  {resendSeconds > 0 ? `${resendSeconds} 秒后重发` : "重新发送验证码"}
                </Button>
              </div>
              <Button type="submit" disabled={busy || emailCode.length !== 6}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                {emailIdentity ? "验证并更换" : "验证并绑定"}
              </Button>
            </form>
          )}
        </section>
      ) : null}

      </div>
    </PersonalCenter>
  );
}
