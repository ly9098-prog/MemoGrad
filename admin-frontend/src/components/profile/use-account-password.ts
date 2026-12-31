"use client";

import { type FormEvent, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import type { PasswordSetResponse } from "@/lib/api/types";
import { storePasswordChangedLoginAccount } from "@/lib/auth/password-changed-prefill";
import { passwordValidationError } from "@/lib/auth/user-credentials";

type PasswordOptions = {
  hasPassword: boolean; busy: boolean;
  approval: (excludeIdentityId?: number) => Promise<string | null>;
  runOperation: (operation: () => Promise<void>) => Promise<void>;
  resetFeedback: () => void; setError: (error: string) => void;
  reauthenticate: (query: string) => void;
};

export function useAccountPassword({ hasPassword, busy, approval, runOperation, resetFeedback, setError, reauthenticate }: PasswordOptions) {
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");

  function openPassword() {
    if (busy) return;
    resetFeedback();
    setNewPassword("");
    setPasswordOpen(true);
  }

  function onPasswordOpenChange(open: boolean) {
    if (busy) return;
    setPasswordOpen(open);
    if (!open) { setNewPassword(""); resetFeedback(); }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const error = passwordValidationError(newPassword);
    if (error) { setError(error); return; }
    await runOperation(async () => {
      const token = await approval();
      if (!token) return;
      const response = await apiRequest<PasswordSetResponse>(`/auth/password/${hasPassword ? "reset" : "set"}`, {
        method: "POST", scope: "user", skipRefresh: true, exposeErrorDetail: true,
        body: JSON.stringify({ step_up_token: token, new_password: newPassword }),
      });
      if (!hasPassword) {
        const account = response?.login_account;
        const accountType = response?.login_account_type;
        if (
          typeof account === "string"
          && ((accountType === "username") || (accountType === "email" && response?.email_verified === true))
        ) {
          storePasswordChangedLoginAccount(account);
        }
      }
      setPasswordOpen(false);
      setNewPassword("");
      reauthenticate("password_changed=1");
    });
  }

  return { passwordOpen, onPasswordOpenChange, openPassword, newPassword, setNewPassword, submitPassword };
}
