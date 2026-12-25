import { channelUsesEmail } from "@/lib/notifications/compose";
import type { AdminNotification } from "@/lib/notifications/types";

const labels: Record<string, string> = {
  pending: "待发送", sending: "发送中", sent: "服务器已接收",
  failed: "发送失败", skipped: "已跳过", uncertain: "结果待核实",
};

export function NotificationEmailStatus({ notification }: { notification: AdminNotification }) {
  const channel = notification.channel ?? "station";
  if (!channelUsesEmail(channel)) return null;
  const emailOnly = channel === "email";
  const outcomes = notification.email_delivery ?? {};
  const emailRecipients = notification.email_recipients ?? [];
  const scheduled = notification.status === "scheduled";
  const hasOutcomes = Object.values(outcomes).some((count) => count > 0);
  return (
    <section className="mt-4 rounded-xl border border-border/70 p-4" aria-label="邮件发送结果">
      <h3 className="text-sm font-medium">
        {scheduled
          ? `${emailOnly ? "邮件" : "邮件副本"} · 发送后排队`
          : `${emailOnly ? "邮件" : "邮件副本"} · ${notification.email_recipient_count ?? 0} 位收件人`}
      </h3>
      {hasOutcomes ? (
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
          {Object.entries(labels).map(([status, label]) => outcomes[status] ? (
            <div key={status} className="flex gap-2"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{outcomes[status]}</dd></div>
          ) : null)}
        </dl>
      ) : null}
      {emailRecipients.length ? (
        <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border/60 bg-card/60 p-2" aria-label="邮件收件人明细">
          {emailRecipients.map((recipient) => (
            <li
              key={`${recipient.user_id}-${recipient.email}`}
              className="flex items-start gap-2 rounded-md px-1.5 py-1.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="break-all font-mono text-[11px] leading-5 text-foreground">
                  {recipient.email}
                </p>
                <p className="mt-0.5 break-all text-[11px] leading-5 text-muted-foreground">
                  {recipient.nickname?.trim() || `用户 #${recipient.user_id}`}
                  {recipient.current_identifier &&
                  recipient.current_identifier !== recipient.email
                    ? ` · 当前账号标识：${recipient.current_identifier}`
                    : ""}
                  {recipient.last_error ? ` · ${recipient.last_error}` : ""}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                {labels[recipient.status] ?? recipient.status}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-xs leading-5 text-muted-foreground">
        {scheduled
          ? emailOnly
            ? "到达计划时间后，会按当时的已验证邮箱用户排队发送。"
            : "定时通知到达计划时间后，会按当时的已验证邮箱用户排队发送。"
          : hasOutcomes
            ? emailOnly
              ? "邮件服务器接收不代表已送达或已阅读。结果不确定时不会自动重发。"
              : "邮件服务器接收不代表已送达或已阅读。结果不确定时不会自动重发；邮件状态不影响站内已读状态。"
            : "暂无邮件任务。"}
      </p>
    </section>
  );
}
