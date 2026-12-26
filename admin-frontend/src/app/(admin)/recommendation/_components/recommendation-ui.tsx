"use client";

import type { ReactNode } from "react";
import { AlertCircle, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  MetricCard,
  MetricStrip,
} from "@/components/admin/management-ui";

export type RecommendationMetricItem = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "accent" | "warning" | "success" | "danger";
  icon?: ReactNode;
  progress?: number;
};

export function GuidancePopover({
  label,
  title,
  children,
  className,
}: {
  label: string;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`查看${label}`}
          className={cn(
            "h-7 gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-muted-foreground hover:bg-accent/70 hover:text-primary",
            className,
          )}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        collisionPadding={12}
        className="w-[min(20rem,calc(100vw-2rem))] p-3.5 text-xs leading-5"
      >
        <p className="font-semibold text-foreground">{title}</p>
        <div className="mt-1.5 text-muted-foreground">{children}</div>
      </PopoverContent>
    </Popover>
  );
}

export function WarningChips({ warnings }: { warnings: string[] | undefined }) {
  if (!warnings || warnings.length === 0) return null;

  return (
    <div className="flex flex-wrap items-start gap-2 border-t border-border/60 px-4 py-3 sm:px-5">
      <span className="inline-flex shrink-0 items-center gap-1.5 py-1.5 text-[11px] font-semibold text-destructive">
        <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
        {warnings.length} 项告警
      </span>
      {warnings.map((warning, index) => (
        <span
          key={`${index}-${warning}`}
          className="inline-flex max-w-full items-start gap-1.5 rounded-[10px] border border-destructive/20 bg-destructive-light/55 px-2.5 py-1.5 text-[11px] font-medium leading-5 text-destructive"
        >
          <AlertCircle
            className="mt-0.5 h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          />
          <span className="min-w-0 break-words">{warning}</span>
        </span>
      ))}
    </div>
  );
}

export function RecommendationMetricGrid({
  items,
  className,
}: {
  items: RecommendationMetricItem[];
  className?: string;
}) {
  return (
    <MetricStrip className={cn("grid-cols-2", className)}>
      {items.map((item) => (
        <MetricCard
          key={item.label}
          label={item.label}
          value={item.value}
          hint={item.hint}
          tone={item.tone}
          icon={item.icon}
          progress={item.progress}
        />
      ))}
    </MetricStrip>
  );
}
