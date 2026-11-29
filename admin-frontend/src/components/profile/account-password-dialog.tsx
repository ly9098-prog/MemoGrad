"use client";

import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { useAccountPassword } from "./use-account-password";

type Props = ReturnType<typeof useAccountPassword> & { hasPassword: boolean; busy: boolean; error: string };

export function AccountPasswordDialog({ hasPassword, busy, error, passwordOpen, onPasswordOpenChange,
  username, setUsername, newPassword, setNewPassword, confirmPassword, setConfirmPassword, submitPassword }: Props) {
  const title = hasPassword ? "修改密码" : "设置密码";
  return <Dialog open={passwordOpen} onOpenChange={onPasswordOpenChange}>
    <DialogContent showCloseButton={!busy} onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>提交后完成滑块验证，成功后需重新登录。</DialogDescription>
      <form className="mt-5 space-y-4" onSubmit={submitPassword} aria-busy={busy}>
        {!hasPassword ? <div className="space-y-2 text-sm font-medium">
          <label htmlFor="account-password-username">登录账号</label>
          <Input id="account-password-username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} disabled={busy} required minLength={3} maxLength={32} aria-describedby="account-username-hint" />
          <span id="account-username-hint" className="block text-xs font-normal leading-5 text-muted-foreground">3–32 位中文、英文字母、数字或 ._-</span>
        </div> : null}
        <div className="space-y-2 text-sm font-medium">
          <label htmlFor="account-new-password">新密码</label>
          <Input id="account-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} disabled={busy} required minLength={12} aria-describedby="account-password-hint" />
          <span id="account-password-hint" className="block text-xs font-normal leading-5 text-muted-foreground">至少 12 位，包含大小写字母和数字，不超过 72 字节。</span>
        </div>
        <label className="block space-y-2 text-sm font-medium">
          <span>确认新密码</span>
          <Input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} disabled={busy} required minLength={12} />
        </label>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onPasswordOpenChange(false)}>取消</Button>
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}{title}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
