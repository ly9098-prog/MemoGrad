"use client";

import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, BellRing, Mail } from "lucide-react";
import { getNotificationEmailCapability } from "@/lib/notifications/api";
import { channelUsesEmail } from "@/lib/notifications/compose";
import type { NotificationChannel } from "@/lib/notifications/types";
import type { NotificationComposeDraft } from "./notification-compose-draft";

const channels: ReadonlyArray<{
  value: NotificationChannel;
  label: string;
  icon: typeof Bell;
}> = [
  { value: "station", label: "仅站内通知", icon: Bell },
  { value: "email", label: "仅邮件", icon: Mail },
  { value: "both", label: "站内通知 + 邮件", icon: BellRing },
];

export function NotificationChannelOption({
  draft,
  disabled,
}: {
  draft: NotificationComposeDraft;
  disabled: boolean;
}) {
  const group = useId();
  const capability = useQuery({
    queryKey: ["admin-notification-email-capability"],
    queryFn: getNotificationEmailCapability,
    staleTime: 30_000,
    retry: false,
  });
  const emailAvailable = capability.data?.enabled === true;
  const hint = capability.isPending
    ? "正在检查邮件通道…"
    : capability.isError
      ? "邮件通道检查失败，可刷新页面重试；仍可发送站内通知。"
      : !emailAvailable
        ? (capability.data?.reason
            ? `${capability.data.reason}，当前仅可使用站内通知。`
            : "邮件通道不可用，当前仅可使用站内通知。")
        : draft.channel === "email"
          ? "仅发送给发布时已绑定并验证邮箱的收件人；不会生成站内通知。"
          : draft.channel === "both"
            ? "站内通知发送给全部目标用户；邮件仅发送给其中已绑定并验证邮箱的收件人。"
            : "仅在 Web 与小程序的消息中心展示，不发送邮件。";
  return (
    <fieldset disabled={disabled} className="min-w-0 border-t border-border/70 pt-4">
      <legend className="mb-2 text-[13px] font-semibold leading-5 text-foreground">发送方式</legend>
      <div className="space-y-2">
        {channels.map(({ value, label, icon: Icon }) => {
          const locked = !emailAvailable && channelUsesEmail(value);
          return (
            <label
              key={value}
              title={locked ? "邮件通道不可用，请选择仅站内通知" : undefined}
              className={
                "flex min-h-11 items-center gap-2.5 rounded-[10px] border border-border px-3 text-[13px] font-medium " +
                (locked
                  ? "cursor-not-allowed border-border/70 bg-secondary/30 text-muted-foreground opacity-60"
                  : "cursor-pointer bg-card transition-[border-color,background-color,color] duration-200 ease-out hover:border-primary/45 has-checked:border-primary has-checked:bg-accent/60 has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-wait has-disabled:opacity-60")
              }
            >
              <Icon className="size-4 shrink-0 max-[360px]:hidden" aria-hidden="true" />
              {label}
              <input
                type="radio"
                name={group}
                checked={draft.channel === value}
                disabled={disabled || locked}
                onChange={() => {
                  if (!locked) draft.setChannel(value);
                }}
                value={value}
                className="ml-auto size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-[#9cb1c4] bg-white checked:border-[5px] checked:border-primary disabled:cursor-not-allowed"
              />
            </label>
          );
        })}
      </div>
      <p className="mt-2 text-[12px] leading-5 text-muted-foreground">{hint}</p>
    </fieldset>
  );
}
