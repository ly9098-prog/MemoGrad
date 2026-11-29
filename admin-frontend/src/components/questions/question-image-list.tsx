import { resolveAssetUrl } from "@/lib/asset-url";
import { fallbackQuestionImageUrls } from "@/lib/question-images";
import { cn } from "@/lib/utils";

export function QuestionImageList({
  images,
  content,
  className,
  altPrefix = "题目图片",
}: {
  images: unknown;
  content?: unknown;
  className?: string;
  altPrefix?: string;
}) {
  const urls = fallbackQuestionImageUrls(content, images)
    .map((raw) => resolveAssetUrl(raw) || raw)
    .filter((src): src is string => Boolean(src));
  if (urls.length === 0) return null;
  return (
    <div className={cn("grid gap-2", className)}>
      {urls.map((src, index) => (
        // eslint-disable-next-line @next/next/no-img-element -- legacy question images
        <img
          key={`${src}-${index}`}
          src={src}
          alt={`${altPrefix} ${index + 1}`}
          className="max-h-80 max-w-full rounded-lg border border-border/60 object-contain"
        />
      ))}
    </div>
  );
}

