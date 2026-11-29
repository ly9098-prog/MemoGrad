"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/lib/auth/auth-store";
import { MiniBindingCaptchaDialog } from "./mini-binding-captcha-dialog";
import { activeRequest, USER_MINI_BINDING, useMiniBinding } from "./use-admin-mini-binding";
import styles from "./profile.module.css";

export function UserMiniBinding() {
  const { status, pending, busy, error, remaining, act, reload } = useMiniBinding(USER_MINI_BINDING);
  const [captchaOpen, setCaptchaOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const trigger = useRef<HTMLSpanElement>(null);
  const complete = pending?.state === "bound";
  const waiting = activeRequest(pending);
  useEffect(() => {
    if (!complete) return;
    // Only the original login methods can sign in to the unified account.
    // A short code/read-only result receipt never becomes a session credential.
    useAuthStore.getState().clear();
    window.location.replace("/account/login?linked=miniprogram");
  }, [complete]);

  async function verified(ticket: string) {
    setCaptchaOpen(false);
    await act("start", ticket, { accept_unification: true });
  }

  async function copy() {
    if (!pending?.code) return;
    try { await navigator.clipboard.writeText(pending.code); setCopied(true); }
    catch { setCopied(false); }
  }

  return <div className="mt-4 border-t border-border pt-4" aria-busy={busy}>
    <div className={styles.actionOverview}>
    <div className={styles.actionPrimary}>
    <h3 className={styles.actionTitle}><MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />微信小程序账号</h3>
    {!status && !error ? <p className={styles.paneDescription} role="status">正在读取关联状态…</p> : null}
    {status && !status.enabled ? <p className={styles.paneDescription}>小程序账号关联暂未开放。</p> : null}
    {status?.blocked_reason ? <p className="mt-3 text-sm leading-6 text-muted-foreground" role="status">{status.blocked_reason}</p> : null}
    {status?.enabled && status.can_start !== false && !waiting && !complete ? <div className={styles.actionActions}>
      <span ref={trigger}><Button type="button" variant="secondary" disabled={busy || captchaOpen}
        aria-describedby="mini-binding-hint"
        onClick={() => { setCopied(false); setCaptchaOpen(true); }}>获取关联码</Button></span>
    </div> : null}
    </div>
    <div id="mini-binding-hint" className={styles.actionAside}>
      <p>关联后，双端共用学习记录。</p>
      <p>以小程序账号为主合并；解绑不拆分记录。完成关联后需重新登录。</p>
    </div>
    </div>
    {waiting ? <div className={styles.bindingRequest}>
      <p role="status">等待小程序确认</p>
      <p className={styles.paneDescription}>打开小程序，点击首页头像 → Web 账号「关联」，输入下方关联码。</p>
      <div className={styles.bindingCodeRow}>
        <output aria-label="一次性关联码" className={styles.bindingCode}>{pending?.code}</output>
        <Button type="button" variant="secondary" onClick={() => void copy()}>{copied ? "已复制" : "复制关联码"}</Button>
      </div>
      <p className={styles.paneDescription}>{remaining > 0 ? `剩余 ${Math.floor(remaining / 60)} 分 ${String(remaining % 60).padStart(2, "0")} 秒` : "关联码已过期"}。请仅在本人的小程序输入此码。</p>
      <Button type="button" variant="secondary" disabled={busy} onClick={() => void act("cancel")}>取消本次关联</Button>
    </div> : null}
    {pending?.state === "expired" || pending?.state === "cancelled" ? <p role="status" className={styles.paneDescription}>本次关联已失效，可重新验证并获取关联码。</p> : null}
    {error ? <><p role="alert" className={styles.formError}>{error}</p><Button type="button" variant="secondary" disabled={busy || waiting} onClick={reload}>重新读取状态</Button></> : null}
    <MiniBindingCaptchaDialog open={captchaOpen} onOpenChange={setCaptchaOpen} scope="user" endpointBase="/auth/mini-binding/captcha/slider" onVerified={(ticket) => void verified(ticket)}
      onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.querySelector("button")?.focus(); }} />
  </div>;
}
