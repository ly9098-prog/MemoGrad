/**
 * Pure utility functions for import pipeline progress display.
 * Free of React dependencies — designed for direct unit testing.
 */

export function parseProgressPercent(ocrProgress: string | undefined | null): number {
  if (!ocrProgress) return 0;
  const match = ocrProgress.match(/(\d+)\/(\d+)\s*pages?/);
  if (match) {
    const current = parseInt(match[1], 10);
    const total = parseInt(match[2], 10);
    if (total > 0) return Math.min(100, Math.round((current / total) * 100));
  }
  const pctMatch = ocrProgress.match(/(\d+(?:\.\d+)?)%/);
  if (pctMatch) return Math.min(100, Math.round(parseFloat(pctMatch[1])));
  return 0;
}
