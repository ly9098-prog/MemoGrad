import { cn } from "@/lib/utils";
import { tokenizeNotificationText } from "@/lib/notifications/text";

export function NotificationText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const segments = tokenizeNotificationText(text);
  return (
    <div className={cn("whitespace-pre-wrap [overflow-wrap:anywhere] text-[17px] leading-[1.85] text-foreground sm:text-lg", className)}>
      {segments.map((segment, index) => segment.type === "link" ? (
        <a
          key={`${index}-${segment.href}`}
          href={segment.href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:text-primary-hover hover:decoration-primary"
        >
          {segment.value}
        </a>
      ) : (
        <span key={`${index}-text`}>{segment.value}</span>
      ))}
    </div>
  );
}
