import { Fragment } from "react";
import { resolveAssetUrl } from "@/lib/asset-url";
import { tokenizeNotificationText } from "@/lib/notifications/text";
import type { NotificationContentBlock, NotificationSpan } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";
import { NotificationText } from "./notification-text";

export type NotificationContentTone = "learner" | "mini" | "compact" | "inbox";

const toneStyles: Record<
  NotificationContentTone,
  { wrapper: string; link: string; quote: string; imageBorder: string }
> = {
  learner: {
    wrapper:
      "space-y-3.5 whitespace-normal [overflow-wrap:anywhere] text-[17px] leading-[1.85] text-foreground sm:text-lg",
    link: "font-medium text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:text-primary-hover hover:decoration-primary",
    quote: "text-muted-foreground",
    imageBorder: "border-border/70",
  },
  mini: {
    wrapper: "space-y-2.5 whitespace-normal [overflow-wrap:anywhere] text-[15px] leading-7 text-[#183d32]",
    link: "font-medium text-[#21785c] underline underline-offset-2",
    quote: "text-[#547267]",
    imageBorder: "border-[#dcebe5]",
  },
  compact: {
    wrapper: "space-y-2 whitespace-normal [overflow-wrap:anywhere] text-sm leading-6 text-muted-foreground",
    link: "font-medium text-primary underline underline-offset-2",
    quote: "text-muted-foreground",
    imageBorder: "border-border/70",
  },
  inbox: {
    wrapper: "space-y-3 whitespace-normal [overflow-wrap:anywhere] text-[16px] leading-[1.75] text-foreground",
    link: "font-medium text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:text-primary-hover hover:decoration-primary",
    quote: "text-muted-foreground",
    imageBorder: "border-border/70",
  },
};

function NotificationSpans({
  spans,
  tone,
}: {
  spans: NotificationSpan[];
  tone: NotificationContentTone;
}) {
  const styles = toneStyles[tone];
  return (
    <>
      {spans.map((span, spanIndex) => {
        const marks = new Set(span.marks ?? []);
        const markClass = cn(
          marks.has("bold") && "font-semibold",
          marks.has("italic") && "italic",
          marks.has("underline") && "underline underline-offset-[3px]",
          marks.has("strike") && "line-through",
        );
        return tokenizeNotificationText(span.text).map((token, tokenIndex) => {
          const key = `${spanIndex}-${tokenIndex}`;
          if (token.type === "link") {
            return (
              <a
                key={key}
                href={token.href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(styles.link, markClass)}
              >
                {token.value}
              </a>
            );
          }
          return (
            <Fragment key={key}>
              {markClass ? <span className={markClass}>{token.value}</span> : token.value}
            </Fragment>
          );
        });
      })}
    </>
  );
}

function NotificationBlockView({
  block,
  tone,
}: {
  block: NotificationContentBlock;
  tone: NotificationContentTone;
}) {
  const styles = toneStyles[tone];
  if (block.type === "image") {
    const source = resolveAssetUrl(block.url);
    if (!source) return null;
    const imageHeight = tone === "inbox"
      ? "max-h-[min(46vh,360px)]"
      : "max-h-[min(70vh,560px)]";
    return (
      <figure className="my-1">
        {/* eslint-disable-next-line @next/next/no-img-element -- 通知图片为运行时尺寸的上传资源 */}
        <img
          src={source}
          alt={block.alt || "通知图片"}
          loading="lazy"
          decoding="async"
          className={cn(
            "block h-auto w-auto max-w-full rounded-xl border bg-secondary/30 object-contain",
            imageHeight,
            styles.imageBorder,
          )}
        />
      </figure>
    );
  }
  if (block.type === "heading") {
    const HeadingTag = block.level === 3 ? "h4" : "h3";
    return (
      <HeadingTag
        className={cn(
          "whitespace-pre-wrap font-semibold leading-snug tracking-[-0.01em]",
          block.level === 3 ? "text-[1.05em]" : "text-[1.18em]",
        )}
      >
        <NotificationSpans spans={block.spans} tone={tone} />
      </HeadingTag>
    );
  }
  if (block.type === "quote") {
    return (
      <blockquote className={cn("whitespace-pre-wrap border-l-[3px] border-border/90 pl-3.5", styles.quote)}>
        <NotificationSpans spans={block.spans} tone={tone} />
      </blockquote>
    );
  }
  if (block.type === "list") {
    const ListTag = block.ordered ? "ol" : "ul";
    return (
      <ListTag
        className={cn(
          "space-y-1.5 pl-6 marker:text-muted-foreground",
          block.ordered ? "list-decimal" : "list-disc",
        )}
      >
        {block.items.map((item, index) => (
          <li key={index} className="whitespace-pre-wrap pl-1">
            <NotificationSpans spans={item} tone={tone} />
          </li>
        ))}
      </ListTag>
    );
  }
  return (
    <p className="whitespace-pre-wrap">
      <NotificationSpans spans={block.spans} tone={tone} />
    </p>
  );
}

export function NotificationContent({
  body,
  content,
  tone = "learner",
  className,
}: {
  body: string;
  content?: NotificationContentBlock[] | null;
  tone?: NotificationContentTone;
  className?: string;
}) {
  const blocks = content?.length ? content : null;
  if (!blocks) {
    if (tone === "compact") {
      return (
        <NotificationText
          text={body}
          className={cn("text-sm leading-6 text-muted-foreground sm:text-sm", className)}
        />
      );
    }
    if (tone === "mini") {
      return (
        <NotificationText
          text={body}
          className={cn("text-[15px] leading-7 text-[#183d32] sm:text-[15px]", className)}
        />
      );
    }
    if (tone === "inbox") {
      return (
        <NotificationText
          text={body}
          className={cn("text-[16px] leading-[1.75] sm:text-[16px]", className)}
        />
      );
    }
    return <NotificationText text={body} className={className} />;
  }
  return (
    <div className={cn(toneStyles[tone].wrapper, className)}>
      {blocks.map((block, index) => (
        <NotificationBlockView key={index} block={block} tone={tone} />
      ))}
    </div>
  );
}
