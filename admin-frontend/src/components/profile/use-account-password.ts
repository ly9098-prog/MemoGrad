"use client";

import { type FormEvent, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { passwordValidationError, usernameValidationError } from "./account-password-validation";

type PasswordOptions = {
  hasPassword: boolean; busy: boolean;
  approval: (excludeIdentityId?: number) => Promise<string | null>;
  runOperation: (operation: () => Promise<void>) => Promise<void>;
  resetFeedback: () => void; setError: (error: string) => void;
  reauthenticate: (query: string) => void;
};

export function useAccountPassword({ hasPassword, busy, approval, runOperation, resetFeedback, setError, reauthenticate }: PasswordOptions) {
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  function openPassword() {
    if (busy) return;
    resetFeedback();
    setUsername(""); setNewPassword(""); setConfirmPassword("");
    setPasswordOpen(true);
  }

  function onPasswordOpenChange(open: boolean) {
    if (busy) return;
    setPasswordOpen(open);
    if (!open) { setUsername(""); setNewPassword(""); setConfirmPassword(""); resetFeedback(); }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const error = (!hasPassword ? usernameValidationError(username.trim()) : "")
      || passwordValidationError(newPassword, confirmPassword);
    if (error) { setError(error); return; }
    await runOperation(async () => {
      const token = await approval();
      if (!token) return;
      await apiRequest(`/auth/password/${hasPassword ? "reset" : "set"}`, {
        method: "POST", scope: "user", skipRefresh: true, exposeErrorDetail: true,
        body: JSON.stringify({ step_up_token: token, new_password: newPassword,
          ...(!hasPassword ? { username: username.trim() } : {}) }),
      });
      setPasswordOpen(false);
      setUsername(""); setNewPassword(""); setConfirmPassword("");
      reauthenticate("password_changed=1");
    });
  }

  return { passwordOpen, onPasswordOpenChange, openPassword, username, setUsername,
    newPassword, setNewPassword, confirmPassword, setConfirmPassword, submitPassword };
}
