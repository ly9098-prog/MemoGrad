import { useId, useState } from "react";
import { ChevronDown, Eye, Monitor, Smartphone } from "lucide-react";
import { NotificationContent } from "@/components/learner/notifications/notification-content";
import { audienceLabel } from "@/lib/notifications/text";
import { formatChinaDateTime } from "@/lib/time";
import type { NotificationComposePayload, NotificationContentBlock } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";
import styles from "./notification-preview.module.css";

const devices = [
  { value: "web", label: "Web", icon: Monitor },
  { value: "mini", label: "小程序", icon: Smartphone },
] as const;

type PreviewDevice = (typeof devices)[number]["value"];

function PreviewBody({
  body,
  content,
  mini,
}: {
  body: string;
  content?: NotificationContentBlock[];
  mini: boolean;
}) {
  if (!body && !content?.length) {
    return <p className="text-[13px] leading-6 text-muted-foreground">通知正文将在这里显示</p>;
  }
  return <NotificationContent body={body} content={content} tone={mini ? "mini" : "learner"} />;
}

function PreviewCard({ payload, mini }: { payload: NotificationComposePayload; mini: boolean }) {
  const timeLabel = payload.scheduled_at ? formatChinaDateTime(payload.scheduled_at) : "刚刚";
  const title = (
    <h3 className={cn("text-xl leading-7 font-semibold", !payload.title && "text-muted-foreground")}>
      {payload.title || "通知标题"}
    </h3>
  );
  return (
    <article
      className={cn(
        "mx-auto mt-5 max-h-[min(44dvh,430px)] min-h-48 overflow-auto border border-white bg-white p-5 shadow-[0_14px_32px_-18px_rgba(31,72,100,0.32)] [overflow-wrap:anywhere] sm:p-6",
        mini ? "max-w-[330px] rounded-[22px] text-[#183d32]" : "rounded-2xl",
      )}
    >
      {mini ? (
        <>
          {title}
          <div className="mt-2 mb-4 flex items-center gap-3 border-b border-[#e3eeea] pb-4 text-xs text-[#547267]">
            <span>{timeLabel}</span>
            {payload.audience === "selected" && <span>定向消息</span>}
          </div>
        </>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-md bg-secondary px-2 py-1 font-medium text-primary">
              {audienceLabel(payload.audience)}
            </span>
            <span>{timeLabel}</span>
            <span className="ml-auto inline-flex items-center gap-1.5 text-primary">
              <span className="size-1.5 rounded-full bg-primary" />未读
            </span>
          </div>
          <div>{title}</div>
        </>
      )}
      <PreviewBody mini={mini} body={payload.body} content={payload.content} />
    </article>
  );
}

export function NotificationPreview({ payload }: { payload: NotificationComposePayload }) {
  const [device, setDevice] = useState<PreviewDevice>("web");
  const [expanded, setExpanded] = useState(false);
  const group = useId();
  return (
    <aside aria-label="实时预览" className={styles.preview} data-expanded={expanded}>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-controls={group}
        className={styles.trigger}
      >
        <Eye className="size-4" aria-hidden="true" />
        {expanded ? "收起预览" : "查看双端效果"}
        <ChevronDown className={styles.triggerChevron} aria-hidden="true" />
      </button>
      <div id={group} className={styles.content}>
        <div className={styles.header}>
          <h2 className={styles.heading}>
            <Eye className="size-4" aria-hidden="true" />实时预览
          </h2>
          <div role="radiogroup" aria-label="预览设备" className={styles.devices}>
            {devices.map(({ value, label, icon: Icon }) => (
              <label key={value} className={styles.device}>
                <input
                  type="radio"
                  className="sr-only"
                  checked={device === value}
                  value={value}
                  name={group}
                  onChange={() => setDevice(value)}
                />
                <Icon className="size-4" aria-hidden="true" />{label}
              </label>
            ))}
          </div>
        </div>
        {payload.channel === "email" ? (
          <p className="mt-2.5 rounded-lg bg-white/70 px-3 py-2 text-[12px] leading-5 text-muted-foreground">
            仅邮件发送：Web 与小程序不会出现站内消息，这里预览邮件复用的通知内容。
          </p>
        ) : null}
        <PreviewCard key={device} payload={payload} mini={device === "mini"} />
      </div>
    </aside>
  );
}
