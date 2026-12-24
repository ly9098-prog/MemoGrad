import { useId, useState } from "react";
import { ChevronDown, Eye, Monitor, Smartphone } from "lucide-react";
import { NotificationText } from "@/components/learner/notifications/notification-text";
import { audienceLabel, tokenizeNotificationText } from "@/lib/notifications/text";
import type { NotificationComposePayload } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";
import styles from "./notification-preview.module.css";

const devices = [
  { value: "web", label: "Web", icon: Monitor },
  { value: "mini", label: "小程序", icon: Smartphone },
] as const;

type PreviewDevice = (typeof devices)[number]["value"];

function PreviewBody({ body, mini }: { body: string; mini: boolean }) {
  if (!body) {
    return <p className="text-sm leading-7 text-[#72879a]">通知正文将在这里显示</p>;
  }
  if (!mini) return <NotificationText text={body} />;
  return (
    <p className="text-[15px] leading-7 whitespace-pre-wrap text-[#183d32]">
      {tokenizeNotificationText(body).map((part, index) => (
        <span key={index} className={part.type === "link" ? "text-[#21785c] underline underline-offset-2" : undefined}>
          {part.value}
        </span>
      ))}
    </p>
  );
}

function PreviewCard({ payload, mini }: { payload: NotificationComposePayload; mini: boolean }) {
  const title = (
    <h3 className={cn("text-xl leading-7 font-semibold", !payload.title && "text-[#60778d]")}>
      {payload.title || "通知标题"}
    </h3>
  );
  return (
    <article
      className={cn(
        "mx-auto mt-4 min-[920px]:mt-7 max-h-[min(42dvh,420px)] min-h-48 overflow-auto border border-white bg-white p-5 shadow-[0_14px_36px_-10px_#31597a33,0_2px_5px_#40688a08] [overflow-wrap:anywhere] sm:p-6",
        mini ? "max-w-[330px] rounded-[22px] text-[#183d32]" : "rounded-2xl",
      )}
    >
      {mini ? (
        <>
          {title}
          <div className="mt-2 mb-4 flex items-center gap-3 border-b border-[#e3eeea] pb-4 text-xs text-[#547267]">
            <span>刚刚</span>
            {payload.audience === "selected" && <span>定向消息</span>}
          </div>
        </>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-full bg-secondary px-2.5 py-1 font-medium text-primary">{audienceLabel(payload.audience)}</span>
            <span>刚刚</span>
            <span className="ml-auto inline-flex items-center gap-1.5 text-primary"><span className="size-1.5 rounded-full bg-primary" />未读</span>
          </div>
          <div className="mb-3">{title}</div>
        </>
      )}
      <PreviewBody mini={mini} body={payload.body} />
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
        className="flex h-11 w-full items-center gap-2 px-4 text-sm! font-medium text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 min-[920px]:hidden"
      >
        <Eye className="size-4" aria-hidden="true" />
        {expanded ? "收起预览" : "查看双端效果"}
        <ChevronDown className={cn("ml-auto size-4 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={group} className={styles.content}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="hidden items-center gap-2 text-sm font-semibold min-[920px]:flex">
            <Eye className="size-[18px] text-primary" aria-hidden="true" />实时预览
          </h2>
          <div role="radiogroup" aria-label="预览设备" className="flex w-full rounded-[10px] bg-[#dce9f6] p-1 min-[920px]:w-auto">
            {devices.map(({ value, label, icon: Icon }) => (
              <label
                key={value}
                className="flex h-8 flex-1 cursor-pointer items-center justify-center whitespace-nowrap gap-1.5 rounded-[7px] px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-primary has-checked:bg-white has-checked:text-primary has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-ring"
              >
                <input type="radio" className="sr-only" checked={device === value} value={value} name={group} onChange={() => setDevice(value)} />
                <Icon className="size-[15px]" aria-hidden="true" />{label}
              </label>
            ))}
          </div>
        </div>
        <PreviewCard key={device} payload={payload} mini={device === "mini"} />
      </div>
    </aside>
  );
}
