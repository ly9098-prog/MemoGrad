"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function NotificationPagination({
  page,
  totalPages,
  total,
  disabled,
  label,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  disabled: boolean;
  label: string;
  onPageChange: (page: number) => void;
}) {
  if (total <= 0) return null;
  const safeTotalPages = Math.max(1, totalPages);
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-2 py-3 text-xs text-muted-foreground sm:px-4">
      <span>第 {page} / {safeTotalPages} 页 · 共 {total} 条</span>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          aria-label={`${label}上一页`}
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">上一页</span>
        </Button>
        <Button
          size="sm"
          variant="secondary"
          aria-label={`${label}下一页`}
          disabled={disabled || page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
        >
          <span className="hidden sm:inline">下一页</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
