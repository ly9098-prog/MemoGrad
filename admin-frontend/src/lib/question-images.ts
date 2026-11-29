import { imageUrlFromUnknown, resolveAssetUrl } from "@/lib/asset-url";

const IMAGE_SEGMENT_TYPES = new Set([
  "image",
  "math_image",
  "table_image",
  "code_image",
]);

/** Normalize an asset URL to a stable comparable form (trailing slashes removed). */
export function comparableAssetUrl(value: unknown): string {
  const raw = imageUrlFromUnknown(value);
  if (!raw) return "";
  const resolved = resolveAssetUrl(raw) || raw;
  return resolved.replace(/\/+$/, "");
}

function contentSegments(content: unknown): Array<Record<string, unknown>> {
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    return [];
  }
  const segments = (content as Record<string, unknown>).segments;
  if (!Array.isArray(segments)) return [];
  return segments.filter(
    (segment): segment is Record<string, unknown> =>
      Boolean(segment) && typeof segment === "object" && !Array.isArray(segment),
  );
}

/** Collect comparable keys for all rendered image-like segments in content. */
export function contentRenderedImageKeys(content: unknown): Set<string> {
  const keys = new Set<string>();
  for (const segment of contentSegments(content)) {
    const type = String(segment.type ?? "").trim().toLowerCase();
    if (!IMAGE_SEGMENT_TYPES.has(type)) continue;
    const key = comparableAssetUrl(segment.url);
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * Return image URLs from the legacy `image_url` field that are not already
 * rendered by the structured content, deduplicated by comparable key.
 */
export function fallbackQuestionImageUrls(
  content: unknown,
  imageUrlField: unknown,
): string[] {
  if (!Array.isArray(imageUrlField)) return [];
  const renderedKeys = contentRenderedImageKeys(content);
  const fallbackUrls = new Map<string, string>();
  imageUrlField.forEach((value: unknown) => {
    const raw = imageUrlFromUnknown(value);
    const key = comparableAssetUrl(raw);
    if (!raw || !key || renderedKeys.has(key)) return;
    fallbackUrls.set(key, raw);
  });
  return Array.from(fallbackUrls.values());
}
