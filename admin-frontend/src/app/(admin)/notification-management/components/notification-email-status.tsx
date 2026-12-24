import type { AdminNotification } from "@/lib/notifications/types";

const labels: Record<string, string> = {
  pending: "待发送", sending: "发送中", sent: "服务器已接收",
  failed: "发送失败", skipped: "已跳过", uncertain: "结果待核实",
};

export function NotificationEmailStatus({ notification }: { notification: AdminNotification }) {
  if (!notification.send_email) return null;
  const outcomes = notification.email_delivery ?? {};
  return (
    <section className="mt-4 rounded-xl border border-border/70 p-4" aria-label="邮件发送结果">
      <h3 className="text-sm font-medium">邮件副本 · {notification.email_recipient_count ?? 0} 位收件人</h3>
      <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
        {Object.entries(labels).map(([status, label]) => outcomes[status] ? (
          <div key={status} className="flex gap-2"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{outcomes[status]}</dd></div>
        ) : null)}
      </dl>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">邮件服务器接收不代表已送达或已阅读。结果不确定时不会自动重发；邮件状态不影响站内已读状态。</p>
    </section>
  );
}
