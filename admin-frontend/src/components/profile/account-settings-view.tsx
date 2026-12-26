"use client";

import { AlertCircle, Check, KeyRound, Loader2, Mail, MessageCircle, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GithubMark } from "@/components/icons/github-mark";
import { Input } from "@/components/ui/input";
import { OtpInput } from "@/components/ui/otp-input";
import { StatusBadge } from "@/components/status-badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { identityDescription, providerLabel } from "@/lib/account-format";
import { UserMiniBinding } from "./user-mini-binding";
import { AccountPasswordDialog } from "./account-password-dialog";
import { MiniBindingCaptchaDialog } from "./mini-binding-captcha-dialog";
import { PersonalCenter } from "./personal-center";
import { learnerIdentity } from "./personal-center-model";
import type { AccountSettingsController } from "./use-account-settings-controller";
import styles from "./profile.module.css";

export function AccountSettingsContent(controller: AccountSettingsController) {
  const { user, busy, error, message, loginIdentities, canUnlink,
    emailIdentity, githubIdentity, passwordIdentity, wechatIdentity,
    emailInputRef, bindCodeRef, resendSeconds, emailBindOpen, setEmailBindOpen,
    targetEmail, setTargetEmail, emailChallenge, setEmailChallenge, emailCode, setEmailCode,
    passwordOpen, openPassword, startGithubLink, openEmailBind, startEmailBind,
    verifyEmailBind, unlinkIdentity, captchaOpen, onCaptchaOpenChange, verifyApproval, onCaptchaCloseAutoFocus,
    wechatToUnlink, setWechatToUnlink, confirmWechatUnlink,
  } = controller;
  const connectedIdentities = loginIdentities.filter((identity) => identity.provider !== "password");
  const identityIcon = (provider: string) => {
    if (provider === "email") return <Mail className="h-4 w-4" aria-hidden="true" />;
    if (provider === "github") return <GithubMark className="h-4 w-4" />;
    if (provider === "wechat" || provider === "wechat_web") return <MessageCircle className="h-4 w-4" aria-hidden="true" />;
    return <KeyRound className="h-4 w-4" aria-hidden="true" />;
  };

  return <div className={styles.settingsContent}>
      {((!emailBindOpen && !passwordOpen && !wechatToUnlink && error) || message) ? <p role={error ? "alert" : "status"} className={`${styles.settingsFeedback} flex items-start gap-2 text-sm ${error ? "text-destructive" : "text-success"}`}>
        {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0" />}
        <span>{error || message}</span>
      </p> : null}
      <div className={styles.settingsGrid}>
        {connectedIdentities.length > 0 ? <section className={styles.settingsSection}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-foreground">登录方式</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">所有登录方式均使用当前账号与学习记录。</p>
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">{connectedIdentities.length} 种</span>
          </div>
          <div className="mt-4 divide-y divide-border">
            {connectedIdentities.map((identity) => <article key={identity.id} className="grid grid-cols-[36px_minmax(0,1fr)] items-center gap-3 py-4 sm:flex sm:flex-wrap">
              <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-secondary text-muted-foreground">{identityIcon(identity.provider)}</span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-foreground">{providerLabel(identity.provider)}</h3>
                <p className="mt-0.5 break-all text-xs text-muted-foreground">{identityDescription(identity, user.email)}</p>
              </div>
              <div className="col-start-2 flex flex-wrap items-center gap-3 sm:ml-auto">
                {identity.provider === "email" ? <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={openEmailBind}>更换邮箱</Button> : null}
                <Button type="button" variant="ghost" size="sm" disabled={busy || !canUnlink}
                  title={!canUnlink ? "至少需要保留一种登录方式，请先连接其他方式" : undefined}
                  aria-describedby={!canUnlink ? `identity-${identity.id}-guard` : undefined}
                  onClick={() => void unlinkIdentity(identity)} className="text-muted-foreground hover:text-destructive">
                  <Unlink className="h-3.5 w-3.5" aria-hidden="true" />{identity.provider === "wechat" || identity.provider === "wechat_web" ? "解除微信登录" : "解绑"}
                </Button>
                {!canUnlink ? <span id={`identity-${identity.id}-guard`} className="text-xs leading-5 text-muted-foreground">唯一登录方式，暂不可移除</span> : null}
              </div>
            </article>)}
          </div>
        </section> : null}
        <section className={styles.settingsSection}>
          <h2 className="font-semibold text-foreground">连接新方式</h2>
          {!emailIdentity || !githubIdentity ? <div className="mt-4 flex flex-wrap gap-3">
            {!emailIdentity ? <Button type="button" variant="secondary" disabled={busy} onClick={openEmailBind}><Mail className="h-4 w-4" />绑定邮箱</Button> : null}
            {!githubIdentity ? <Button type="button" variant="secondary" disabled={busy} onClick={() => void startGithubLink()}><GithubMark className="h-4 w-4" />绑定 GitHub</Button> : null}
          </div> : null}
          {!wechatIdentity ? <UserMiniBinding /> : null}
        </section>
        <section className={styles.settingsSection}>
          <div className={styles.credentialSummary}>
            <div className={styles.securityPaneHeader}>
              <KeyRound aria-hidden="true" /><h2>登录密码</h2>
              <StatusBadge tone={passwordIdentity ? "success" : "neutral"}>{passwordIdentity ? "已设置" : "未设置"}</StatusBadge>
            </div>
            {passwordIdentity ? <p className={styles.securityNote}>登录账号：<span className="break-all text-foreground">{identityDescription(passwordIdentity, user.email)}</span></p> : null}
            <p id="login-password-hint" className={styles.securityNote}>{passwordIdentity
              ? "修改后需重新登录。新密码只需输入一次，可随时切换显示核对。"
              : "设置后可使用账号和密码登录，与已有学习记录共用一个账号。"}</p>
            <div className={styles.credentialActions}>
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={openPassword}
                aria-describedby="login-password-hint">{passwordIdentity ? "修改密码" : "设置密码"}</Button>
              {passwordIdentity ? <Button type="button" variant="ghost" size="sm" disabled={busy || !canUnlink}
                onClick={() => void unlinkIdentity(passwordIdentity)}
                title={!canUnlink ? "请先连接其他登录方式" : undefined}>删除密码</Button> : null}
            </div>
          </div>
          {passwordIdentity && !canUnlink ? <p className={styles.securityNote}>这是唯一登录方式，连接邮箱或其他方式后才可删除。</p> : null}
        </section>
      </div>
      <Dialog open={Boolean(wechatToUnlink)} onOpenChange={(open) => { if (!open && !busy) setWechatToUnlink(null); }}>
        <DialogContent showCloseButton={!busy} onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}>
          <DialogTitle>解除微信登录？</DialogTitle>
          <DialogDescription>学习记录仍保留在当前账号，请使用已连接的 Web 登录方式继续访问。解除后需重新登录。</DialogDescription>
          <div className="mt-4 space-y-3 text-sm leading-6 text-muted-foreground">
            <p>已合并的记录不会拆回两个账号，原 Web 账号不会恢复，也不能把整份历史记录换绑到其他微信。</p>
            <p>原微信再次登录时会提示创建新的空账号；新账号不会获得这里的学习记录。</p>
          </div>
          {error ? <p className="mt-4 text-sm text-destructive" role="alert">{error}</p> : null}
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setWechatToUnlink(null)}>保留微信登录</Button>
            <Button type="button" disabled={busy} onClick={() => void confirmWechatUnlink()}>确认解除</Button>
          </div>
        </DialogContent>
      </Dialog>
      {emailBindOpen ? (
        <section className={styles.settingsSection} aria-label="邮箱绑定设置">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-foreground">{emailIdentity ? "更换邮箱" : "绑定邮箱"}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {emailIdentity ? "验证新邮箱后完成更换，更换成功需重新登录。" : "验证完成后，该邮箱可用于登录网页端。"}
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

      <AccountPasswordDialog {...controller} hasPassword={Boolean(passwordIdentity)} />
      <MiniBindingCaptchaDialog open={captchaOpen} onOpenChange={onCaptchaOpenChange} scope="user" purpose="account"
        endpointBase="/auth/account-approval/captcha/slider" onVerified={(ticket) => void verifyApproval(ticket)} onCloseAutoFocus={onCaptchaCloseAutoFocus} />
    </div>;
}

export function AccountSettingsView(controller: AccountSettingsController) {
  return <PersonalCenter identity={learnerIdentity(controller.user)} active="security">
    <AccountSettingsContent {...controller} />
  </PersonalCenter>;
}
