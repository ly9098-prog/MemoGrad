"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SliderCaptcha } from "@/components/security/slider-captcha";
import { ProfileRow, ProfileRows, ProfileSection } from "./personal-center";
import { activeRequest, useAdminMiniBinding } from "./use-admin-mini-binding";
import styles from "./profile.module.css";

export function AdminWechatBinding() {
  const { status, pending, busy, error, notice, remaining, act, reload } = useAdminMiniBinding();
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const [copied, setCopied] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const waiting = activeRequest(pending);
  const confirmed = pending?.state === "mini_confirmed";
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const done = await act("unlink", password);
    setPassword("");
    if (done) setEditing(false);
  }

  async function verified(ticket: string) {
    setEditing(false);
    await act("start", ticket);
  }

  async function copyCode() {
    if (!pending?.code) return;
    try {
      await navigator.clipboard.writeText(pending.code);
      setCopied(true);
    } catch { setCopied(false); }
  }

  return <ProfileSection id="wechat" title="微信小程序账号" description="关联已有学习账号，在小程序使用对应的管理员身份。">
    <div aria-busy={busy}>
      {!status ? <p className={styles.paneDescription} role="status">正在读取关联状态…</p> : <>
        <ProfileRows><ProfileRow label="关联状态"><div className={styles.valueWithAction}>
          <span>{status.account ? `${status.account.nickname} · 学习账号 #${status.account.id}` : "尚未关联微信小程序账号"}</span>
          <span ref={triggerRef}>{!waiting && (!editing || !status.account) ? <Button type="button" variant="secondary" disabled={busy || (!status.account && !status.enabled)}
            onClick={() => { setEditing(true); setCopied(false); }}>{status.account ? "解除关联" : "绑定微信"}</Button> : null}</span>
        </div></ProfileRow></ProfileRows>
        {!status.enabled ? <p className={styles.paneDescription}>小程序关联确认暂未开放，支持此功能的版本发布后即可使用。已有的关联仍可解除。</p> : null}
        <p className={styles.paneDescription}>关联本人的学习账号，即可在小程序使用当前管理员权限，学习记录保留。</p>
        {waiting ? <div className={styles.bindingRequest}>
          <p role="status">{confirmed ? "小程序已同意，请核对学习账号" : "等待小程序确认"}</p>
          {!confirmed && pending?.code ? <>
            <p className={styles.paneDescription}>打开小程序，点击首页头像 →「关联 Web 管理账号」，输入关联码并确认，即可完成绑定：</p>
            <div className={styles.bindingCodeRow}>
              <output aria-label="一次性关联码" className={styles.bindingCode}>{pending.code.replace(/-/g, "")}</output>
              <Button type="button" variant="secondary" onClick={() => void copyCode()}>{copied ? "已复制" : "复制关联码"}</Button>
            </div>
          </> : null}
          {!confirmed && !pending?.code ? <p className={styles.paneDescription}>已恢复当前请求。如未保存关联码，请取消后重新生成。</p> : null}
          {confirmed && pending?.account ? <p className={styles.bindingTarget}>
            <strong>{pending.account.nickname}</strong><span>学习账号 #{pending.account.id}</span>
          </p> : null}
          <p className={styles.paneDescription}>{remaining > 0
            ? `剩余 ${Math.floor(remaining / 60)} 分 ${String(remaining % 60).padStart(2, "0")} 秒`
            : "请求已到期，请取消后重新生成"}。请仅在本人的小程序中输入此码，确认后立即关联。</p>
          <div className={styles.formActions}>
            {confirmed ? <Button type="button" disabled={busy || remaining === 0} onClick={() => void act("complete")}>确认关联此账号</Button> : null}
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void act("cancel")}>取消本次请求</Button>
          </div>
        </div> : null}
        {pending?.state === "cancelled" || pending?.state === "expired" ? <p className={styles.formStatus} role="status">
          {pending.state === "expired" ? "请求已过期" : "本次请求已取消"}，可重新滑块验证生成关联码。
        </p> : null}
        <Dialog open={editing && !waiting && !status.account} onOpenChange={setEditing}>
          <DialogContent className={styles.bindingCaptchaDialog} overlayClassName={styles.bindingCaptchaOverlay} showCloseButton={false}
            onCloseAutoFocus={(event) => { event.preventDefault(); triggerRef.current?.querySelector("button")?.focus(); }}>
            <DialogTitle className="sr-only">完成安全验证</DialogTitle>
            <DialogDescription className="sr-only">拖动滑块完成验证，即可生成 5 分钟内有效的关联码。</DialogDescription>
            <SliderCaptcha purpose="bindmini" email="" scope="admin" endpointBase="/auth/wechat-binding/captcha/slider"
              onVerified={(ticket) => void verified(ticket)} onCancel={() => setEditing(false)} />
          </DialogContent>
        </Dialog>
        {editing && !waiting && status.account ? <form onSubmit={submit} className={styles.securityForm}>
          <p className={styles.paneDescription}>解除后，小程序不再通过此关联获得管理员身份。微信登录、账号和学习记录会保留。</p>
          <label htmlFor="admin-mini-password">当前管理端密码
            <Input id="admin-mini-password" type="password" autoComplete="current-password" required maxLength={128}
              disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} className={styles.textInput} />
          </label>
          <div className={styles.formActions}>
            <Button type="submit" disabled={busy} className={styles.actionButton}>{busy ? "正在处理…" : "验证并解除关联"}</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setEditing(false); setPassword(""); }}>取消</Button>
          </div>
        </form> : null}
      </>}
      {error ? <p ref={errorRef} role="alert" tabIndex={-1} className={styles.formError}>{error}</p> : null}
      {error ? <Button type="button" variant="secondary" disabled={busy} onClick={reload}>重新读取状态</Button> : null}
      {notice ? <p className={styles.formStatus} role="status">{notice}</p> : null}
    </div>
  </ProfileSection>;
}
