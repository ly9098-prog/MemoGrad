import { Ban, CheckCircle2, Clock3 } from "lucide-react";
import type { NotificationStatus } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";

const statusStyles: Record<NotificationStatus, { label: string; className: string; icon: typeof Clock3 }> = {
  scheduled: {
    label: "定时发送",
    className: "bg-[#eaf3fe] text-primary",
    icon: Clock3,
  },
  sent: {
    label: "已发送",
    className: "bg-success-light text-success",
    icon: CheckCircle2,
  },
  revoked: {
    label: "已撤回",
    className: "bg-secondary text-muted-foreground",
    icon: Ban,
  },
};

export function NotificationStatusBadge({ status }: { status: NotificationStatus }) {
  const config = statusStyles[status] ?? statusStyles.sent;
  const Icon = config.icon;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium whitespace-nowrap",
        config.className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {config.label}
    </span>
  );
}
