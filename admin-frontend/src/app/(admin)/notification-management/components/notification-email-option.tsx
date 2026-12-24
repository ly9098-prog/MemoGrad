"use client";

import { useQuery } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { getNotificationEmailCapability } from "@/lib/notifications/api";
import type { NotificationComposeDraft } from "./notification-compose-draft";

export function NotificationEmailOption({ draft, disabled }: { draft: NotificationComposeDraft; disabled: boolean }) {
  const capability = useQuery({
    queryKey: ["admin-notification-email-capability"],
    queryFn: getNotificationEmailCapability,
    staleTime: 30_000,
    retry: false,
  });
  const available = capability.data?.enabled === true;
  return (
    <div className="mt-6 border-t border-border/70 pt-5">
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium has-disabled:cursor-not-allowed has-disabled:opacity-60">
        <input type="checkbox" className="size-4 accent-primary" checked={draft.sendEmail}
          disabled={disabled || (!available && !draft.sendEmail)}
          onChange={(event) => draft.setSendEmail(event.target.checked)} />
        <Mail className="size-4" aria-hidden="true" />同时发送邮件
      </label>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {capability.isPending ? "正在检查邮件通道…" : capability.isError ? "邮件通道检查失败，可刷新页面重试；仍可发送站内通知。"
          : !available ? capability.data?.reason : "仅发送给发布时已绑定并验证邮箱的收件人；后台分批发送，不影响站内通知。"}
      </p>
    </div>
  );
}
