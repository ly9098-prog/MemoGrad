"use client";

import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CredentialField } from "./credential-field";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MIN_USER_PASSWORD_LENGTH } from "@/lib/auth/user-credentials";
import type { useAccountPassword } from "./use-account-password";

type Props = ReturnType<typeof useAccountPassword> & { hasPassword: boolean; busy: boolean; error: string };

export function AccountPasswordDialog({ hasPassword, busy, error, passwordOpen, onPasswordOpenChange,
  newPassword, setNewPassword, submitPassword }: Props) {
  const title = hasPassword ? "修改密码" : "设置密码";
  return <Dialog open={passwordOpen} onOpenChange={onPasswordOpenChange}>
    <DialogContent showCloseButton={!busy} onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{hasPassword
        ? "输入一次新密码，完成滑块确认后保存。更新成功后需重新登录。"
        : "输入一次新密码，完成滑块确认后保存。设置后需重新登录，仍可使用原有登录方式。"}</DialogDescription>
      <form className="mt-5 space-y-4" onSubmit={submitPassword} aria-busy={busy}>
        <CredentialField label="新密码" id="account-new-password" autoComplete="new-password" policy="user"
          value={newPassword} onChange={(event) => setNewPassword(event.target.value)} disabled={busy}
          required minLength={MIN_USER_PASSWORD_LENGTH} showRequirements />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onPasswordOpenChange(false)}>取消</Button>
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}{title}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
