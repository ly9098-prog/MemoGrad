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
    <h3 className="flex items-center gap-2 text-sm font-medium"><MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />微信小程序账号</h3>
    <p className="mt-2 text-sm leading-6 text-muted-foreground">关联后，网页与小程序使用同一份学习记录。</p>
    {!status && !error ? <p className={styles.paneDescription} role="status">正在读取关联状态…</p> : null}
    {status && !status.enabled ? <p className={styles.paneDescription}>小程序账号关联暂未开放。</p> : null}
    {status?.blocked_reason ? <p className="mt-3 text-sm leading-6 text-muted-foreground" role="status">{status.blocked_reason}</p> : null}
    {status?.enabled && status.can_start !== false && !waiting && !complete ? <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span ref={trigger}><Button type="button" variant="secondary" disabled={busy || captchaOpen}
        aria-describedby="mini-binding-hint"
        onClick={() => { setCopied(false); setCaptchaOpen(true); }}>获取关联码</Button></span>
      <p id="mini-binding-hint" className="max-w-sm text-xs leading-5 text-muted-foreground">以小程序为主合并账号，冲突记录不覆盖；解绑不拆分记录，完成后需重新登录。</p>
    </div> : null}
    {waiting ? <div className={styles.bindingRequest}>
      <p role="status">等待小程序确认</p>
      <p className={styles.paneDescription}>小程序首页头像 →「关联 Web 账号」，输入关联码，核对账号统一说明并确认。</p>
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
